const { spawnResolved, killProcessTree } = require('./process');

function truncate(value, max = 400) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function extractTextContent(content) {
  if (!content) {
    return '';
  }
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content.map((item) => extractTextContent(item)).join('');
  }
  if (typeof content === 'object') {
    if (content.type === 'text' && typeof content.text === 'string') {
      return content.text;
    }
    if (content.content) {
      return extractTextContent(content.content);
    }
  }
  return '';
}

function summarizeLocations(locations) {
  if (!Array.isArray(locations)) {
    return [];
  }
  return locations
    .map((item) => (typeof item === 'string' ? item : item?.path || ''))
    .filter(Boolean)
    .slice(0, 6);
}

function summarizeRawInput(rawInput) {
  if (rawInput == null) {
    return '';
  }
  try {
    const text = typeof rawInput === 'string' ? rawInput : JSON.stringify(rawInput);
    return truncate(text, 300);
  } catch {
    return '';
  }
}

function pickPermissionOption(options, policy) {
  const list = Array.isArray(options) ? options : [];
  if (list.length === 0) {
    return null;
  }
  const allow = policy !== 'deny';
  const primaryKind = allow ? 'allow_once' : 'reject_once';
  const prefix = allow ? 'allow' : 'reject';
  return (
    list.find((option) => option?.kind === primaryKind) ||
    list.find((option) => String(option?.kind || '').startsWith(prefix)) ||
    list[0]
  );
}

class AcpClient {
  constructor({ agentId, resolved, cwd, env, onEvent, permissionPolicy = 'allow' }) {
    this.agentId = agentId;
    this.resolved = resolved;
    this.cwd = cwd;
    this.env = env || process.env;
    this.onEvent = typeof onEvent === 'function' ? onEvent : () => {};
    this.permissionPolicy = permissionPolicy;

    this.child = null;
    this.sessionId = '';
    this.model = '';
    this.capabilities = {};
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.stderrTail = '';
    this.activeTurn = null;
    this.cancelTimer = null;
    this.closed = false;
    this.closing = false;
  }

  emit(event) {
    try {
      this.onEvent({ agent: this.agentId, sessionId: this.sessionId, ...event });
    } catch {
      // renderer/consumer errors must not break the protocol loop
    }
  }

  async start() {
    this.child = spawnResolved(this.resolved, ['acp'], {
      cwd: this.cwd,
      env: this.env,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this.handleStdout(chunk));
    this.child.stderr.on('data', (chunk) => {
      this.stderrTail = `${this.stderrTail}${chunk}`.slice(-4000);
    });
    this.child.on('error', (error) => {
      this.closed = true;
      this.failPending(new Error(`Failed to start ${this.agentId}: ${error.message}`));
    });
    this.child.on('exit', (code, signal) => {
      this.closed = true;
      clearTimeout(this.cancelTimer);
      const detail = this.stderrTail.trim();
      const message =
        detail ||
        `${this.agentId} ACP process exited (${signal ? `signal ${signal}` : `code ${code}`})`;
      this.failPending(new Error(message));
      if (!this.closing && this.activeTurn && !this.activeTurn.cancelled) {
        this.emit({ type: 'error', message });
      }
    });

    const initializeResult = await this.request(
      'initialize',
      {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: { name: 'CLI Deck', version: '0.1.0' }
      },
      15000
    );
    this.capabilities = initializeResult?.agentCapabilities || {};
    this.protocolVersion = initializeResult?.protocolVersion || 1;

    const sessionResult = await this.request(
      'session/new',
      { cwd: this.cwd, mcpServers: [] },
      20000
    );
    if (!sessionResult?.sessionId) {
      throw new Error(`${this.agentId} did not return an ACP session id.`);
    }
    this.sessionId = sessionResult.sessionId;
    const modelOption = (sessionResult.configOptions || []).find(
      (option) => option?.id === 'model' || option?.category === 'model'
    );
    this.model = modelOption?.currentValue ? String(modelOption.currentValue) : '';
    this.emit({ type: 'session_started', protocol: 'acp', cwd: this.cwd, model: this.model });
    return this;
  }

  writeJson(payload) {
    if (!this.child || this.closed || !this.child.stdin || this.child.stdin.destroyed) {
      throw new Error(`${this.agentId} session is closed.`);
    }
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  request(method, params, timeoutMs = 0) {
    if (!this.child || this.closed) {
      return Promise.reject(new Error(`${this.agentId} session is closed.`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, timer: null };
      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`${this.agentId} ${method} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }
      this.pending.set(id, entry);
      try {
        this.writeJson({ jsonrpc: '2.0', id, method, params });
      } catch (error) {
        clearTimeout(entry.timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  notify(method, params) {
    if (!this.child || this.closed) {
      return;
    }
    try {
      this.writeJson({ jsonrpc: '2.0', method, params });
    } catch {
      // session already gone
    }
  }

  respond(id, result) {
    if (!this.child || this.closed) {
      return;
    }
    try {
      this.writeJson({ jsonrpc: '2.0', id, result });
    } catch {
      // session already gone
    }
  }

  respondError(id, code, message) {
    if (!this.child || this.closed) {
      return;
    }
    try {
      this.writeJson({ jsonrpc: '2.0', id, error: { code, message } });
    } catch {
      // session already gone
    }
  }

  failPending(error) {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(error);
    }
  }

  handleStdout(chunk) {
    this.buffer += chunk;
    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex >= 0) {
      const line = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (line) {
        this.handleLine(line);
      }
      newlineIndex = this.buffer.indexOf('\n');
    }
  }

  handleLine(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') {
      return;
    }

    if (message.id !== undefined && message.id !== null && !message.method) {
      const entry = this.pending.get(message.id);
      if (!entry) {
        return;
      }
      clearTimeout(entry.timer);
      this.pending.delete(message.id);
      if (message.error) {
        const error = new Error(message.error.message || `ACP error ${message.error.code || ''}`.trim());
        error.code = message.error.code;
        entry.reject(error);
      } else {
        entry.resolve(message.result);
      }
      return;
    }

    if (message.method === 'session/update') {
      this.handleUpdate(message.params?.update || {});
      return;
    }

    if (message.method === 'session/request_permission') {
      this.handlePermissionRequest(message);
      return;
    }

    if (message.id !== undefined && message.id !== null && message.method) {
      if (message.method.startsWith('fs/') || message.method.startsWith('terminal/')) {
        this.respondError(message.id, -32601, `CLI Deck did not negotiate ${message.method}.`);
      } else {
        this.respondError(message.id, -32601, `Unsupported client method: ${message.method}`);
      }
    }
  }

  handleUpdate(update) {
    const type = update?.sessionUpdate;
    if (!type) {
      return;
    }
    switch (type) {
      case 'agent_message_chunk': {
        const text = extractTextContent(update.content);
        if (!text) {
          return;
        }
        if (this.activeTurn) {
          this.activeTurn.text += text;
        }
        this.emit({ type: 'message_delta', channel: 'assistant', text });
        return;
      }
      case 'agent_thought_chunk': {
        const text = extractTextContent(update.content);
        if (text) {
          this.emit({ type: 'thought_delta', text });
        }
        return;
      }
      case 'tool_call': {
        this.emit({
          type: 'tool_call',
          toolCallId: update.toolCallId || '',
          title: update.title || update.kind || 'Tool call',
          kind: update.kind || '',
          status: update.status || 'pending',
          locations: summarizeLocations(update.locations),
          rawInputPreview: summarizeRawInput(update.rawInput)
        });
        return;
      }
      case 'tool_call_update': {
        const contentText = truncate(extractTextContent(update.content), 600);
        this.emit({
          type: 'tool_call_update',
          toolCallId: update.toolCallId || '',
          title: update.title || '',
          kind: update.kind || '',
          status: update.status || '',
          locations: summarizeLocations(update.locations),
          contentText,
          rawInputPreview: summarizeRawInput(update.rawInput)
        });
        return;
      }
      case 'plan': {
        this.emit({
          type: 'plan',
          entries: Array.isArray(update.entries)
            ? update.entries.map((entry) => ({
                content: entry?.content || '',
                status: entry?.status || '',
                priority: entry?.priority || ''
              }))
            : []
        });
        return;
      }
      case 'usage_update': {
        this.emit({
          type: 'usage',
          used: update.used ?? null,
          size: update.size ?? null,
          cost: update.cost || null
        });
        return;
      }
      case 'session_info_update': {
        this.emit({ type: 'session_info', title: update.title || '' });
        return;
      }
      case 'available_commands_update':
        return;
      default:
        this.emit({ type: 'update', updateType: type });
    }
  }

  handlePermissionRequest(message) {
    const params = message.params || {};
    const options = params.options || [];
    const selected = pickPermissionOption(options, this.permissionPolicy);
    const decision = this.permissionPolicy === 'deny' ? 'deny' : 'allow';
    if (selected) {
      this.respond(message.id, {
        outcome: { outcome: 'selected', optionId: selected.optionId }
      });
    } else {
      this.respond(message.id, { outcome: { outcome: 'cancelled' } });
    }
    this.emit({
      type: 'permission',
      toolCallId: params.toolCall?.toolCallId || '',
      title: params.toolCall?.title || '',
      decision,
      optionKind: selected?.kind || ''
    });
  }

  async prompt(text) {
    if (this.closed) {
      throw new Error(`${this.agentId} session is closed.`);
    }
    if (this.activeTurn) {
      throw new Error('A prompt is already running for this session.');
    }
    const turn = { text: '', cancelled: false };
    this.activeTurn = turn;
    try {
      const response = await this.request('session/prompt', {
        sessionId: this.sessionId,
        prompt: [{ type: 'text', text: String(text) }]
      });
      if (this.activeTurn === turn) {
        this.activeTurn = null;
      }
      clearTimeout(this.cancelTimer);
      this.cancelTimer = null;
      const stopReason = response?.stopReason || (turn.cancelled ? 'cancelled' : 'end_turn');
      const cancelled = turn.cancelled || stopReason === 'cancelled';
      const result = {
        text: turn.text,
        stopReason,
        usage: response?.usage || null,
        cancelled,
        sessionId: this.sessionId
      };
      this.emit({
        type: 'turn_completed',
        text: result.text,
        stopReason,
        usage: result.usage,
        cancelled
      });
      return result;
    } catch (error) {
      if (this.activeTurn === turn) {
        this.activeTurn = null;
      }
      clearTimeout(this.cancelTimer);
      this.cancelTimer = null;
      if (turn.cancelled) {
        const result = {
          text: turn.text,
          stopReason: 'cancelled',
          usage: null,
          cancelled: true,
          sessionId: this.sessionId
        };
        this.emit({ type: 'turn_completed', text: turn.text, stopReason: 'cancelled', cancelled: true });
        return result;
      }
      const message = error?.message || String(error);
      this.emit({ type: 'error', message });
      throw new Error(message);
    }
  }

  async cancel() {
    if (!this.activeTurn) {
      return;
    }
    this.activeTurn.cancelled = true;
    this.notify('session/cancel', { sessionId: this.sessionId });
    if (this.cancelTimer) {
      clearTimeout(this.cancelTimer);
    }
    this.cancelTimer = setTimeout(() => {
      if (this.activeTurn) {
        this.killChild();
      }
    }, 4000);
  }

  killChild() {
    if (this.child) {
      killProcessTree(this.child);
    }
    if (this.closed) {
      const active = this.activeTurn;
      if (active) {
        this.failPending(new Error('Cancelled'));
      }
    }
  }

  async close() {
    if (this.closed) {
      return;
    }
    this.closing = true;
    clearTimeout(this.cancelTimer);
    this.cancelTimer = null;
    const wasActive = this.activeTurn;
    if (wasActive) {
      wasActive.cancelled = true;
    }
    this.failPending(new Error('Session closed.'));
    try {
      if (this.child?.stdin && !this.child.stdin.destroyed) {
        this.child.stdin.end();
      }
    } catch {
      // ignore
    }
    if (this.child) {
      killProcessTree(this.child);
    }
    this.closed = true;
    this.emit({ type: 'session_closed' });
  }
}

module.exports = { AcpClient, extractTextContent, pickPermissionOption };