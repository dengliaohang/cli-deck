const { spawnResolved, killProcessTree, findBashOnWindows } = require('./process');

function truncate(value, max = 400) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function summarizeInput(input) {
  if (input == null) {
    return '';
  }
  try {
    return truncate(typeof input === 'string' ? input : JSON.stringify(input), 300);
  } catch {
    return '';
  }
}

function summarizeToolResult(content) {
  if (typeof content === 'string') {
    return truncate(content, 600);
  }
  if (Array.isArray(content)) {
    const text = content
      .map((block) => (typeof block === 'string' ? block : block?.text || ''))
      .join('');
    return truncate(text, 600);
  }
  if (content && typeof content === 'object' && typeof content.text === 'string') {
    return truncate(content.text, 600);
  }
  return '';
}

function inferToolKind(name) {
  const value = String(name || '').toLowerCase();
  if (value === 'bash' || value === 'powershell' || value === 'terminal') {
    return 'execute';
  }
  if (value === 'edit' || value === 'write' || value === 'multiedit' || value.includes('notebook')) {
    return 'edit';
  }
  if (value === 'read' || value === 'glob' || value === 'grep') {
    return 'read';
  }
  if (value.includes('web') || value.includes('fetch')) {
    return 'fetch';
  }
  return 'other';
}

function buildClaudeEnv(baseEnv) {
  const env = { ...(baseEnv || process.env) };
  delete env.CLAUDECODE;
  if (process.platform === 'win32' && !env.CLAUDE_CODE_GIT_BASH_PATH) {
    const bash = findBashOnWindows(env);
    if (bash) {
      env.CLAUDE_CODE_GIT_BASH_PATH = bash;
    }
  }
  return env;
}

class ClaudeSession {
  constructor({ agentId = 'claude', resolved, cwd, env, onEvent, permissionMode, model }) {
    this.agentId = agentId;
    this.resolved = resolved;
    this.cwd = cwd;
    this.env = buildClaudeEnv(env);
    this.onEvent = typeof onEvent === 'function' ? onEvent : () => {};
    this.permissionMode = permissionMode === 'plan' ? 'plan' : 'bypassPermissions';
    this.model = model || '';

    this.child = null;
    this.sessionId = '';
    this.modelName = '';
    this.buffer = '';
    this.stderrTail = '';
    this.activeTurn = null;
    this.closed = false;
    this.closing = false;
  }

  emit(event) {
    try {
      this.onEvent({ agent: this.agentId, sessionId: this.sessionId, ...event });
    } catch {
      // ignore consumer errors
    }
  }

  buildArgs() {
    const args = [
      '-p',
      '--output-format',
      'stream-json',
      '--input-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      this.permissionMode
    ];
    if (this.model) {
      args.push('--model', this.model);
    }
    return args;
  }

  start() {
    return new Promise((resolve, reject) => {
      try {
        this.child = spawnResolved(this.resolved, this.buildArgs(), {
          cwd: this.cwd,
          env: this.env,
          stdio: ['pipe', 'pipe', 'pipe']
        });
      } catch (error) {
        reject(error);
        return;
      }

      let settled = false;
      const settleStart = (error) => {
        if (settled) {
          return;
        }
        settled = true;
        if (error) {
          reject(error);
        } else {
          resolve(this);
        }
      };
      this._settleStart = settleStart;

      this.child.stdout.setEncoding('utf8');
      this.child.stderr.setEncoding('utf8');
      this.child.stdout.on('data', (chunk) => this.handleStdout(chunk));
      this.child.stderr.on('data', (chunk) => {
        this.stderrTail = `${this.stderrTail}${chunk}`.slice(-4000);
      });
      this.child.once('spawn', () => {
        this._spawned = true;
        settleStart();
      });
      this.child.on('error', (error) => {
        this.closed = true;
        this.stderrTail += `\n${error.message}`;
        this.failStart(new Error(`${this.agentId} failed to start: ${error.message}`));
        this.failTurn(new Error(error.message));
      });
      this.child.on('exit', (code, signal) => {
        this.closed = true;
        const detail = this.stderrTail.trim();
        const message =
          detail || `${this.agentId} exited (${signal ? `signal ${signal}` : `code ${code}`})`;
        if (!this._spawned) {
          this.failStart(new Error(message));
        }
        if (this.activeTurn) {
          if (this.activeTurn.cancelled) {
            this.resolveTurnCancelled();
          } else {
            this.emit({ type: 'error', message });
            this.failTurn(new Error(message));
          }
        }
      });
    });
  }

  failStart(error) {
    if (typeof this._settleStart === 'function') {
      this._settleStart(error);
      this._settleStart = null;
    }
  }

  failTurn(error) {
    const turn = this.activeTurn;
    if (!turn) {
      return;
    }
    this.activeTurn = null;
    turn.reject(error);
  }

  resolveTurnCancelled() {
    const turn = this.activeTurn;
    if (!turn) {
      return;
    }
    this.activeTurn = null;
    const result = {
      text: turn.text,
      stopReason: 'cancelled',
      usage: null,
      cancelled: true,
      sessionId: this.sessionId
    };
    this.emit({ type: 'turn_completed', text: turn.text, stopReason: 'cancelled', cancelled: true });
    turn.resolve(result);
  }

  writeJson(payload) {
    if (!this.child || !this.child.stdin || this.child.stdin.destroyed) {
      throw new Error(`${this.agentId} session is closed.`);
    }
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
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

    if (message.type === 'system' && message.subtype === 'init') {
      this.sessionId = message.session_id || this.sessionId;
      this.modelName = message.model || '';
      this.emit({
        type: 'session_started',
        protocol: 'stream-json',
        cwd: this.cwd,
        model: this.modelName
      });
      return;
    }

    if (message.type === 'assistant') {
      this.handleAssistantMessage(message.message);
      return;
    }

    if (message.type === 'user') {
      this.handleUserMessage(message.message);
      return;
    }

    if (message.type === 'result') {
      this.handleResult(message);
    }
  }

  handleAssistantMessage(message) {
    const turn = this.activeTurn;
    const blocks = Array.isArray(message?.content) ? message.content : [];
    for (const block of blocks) {
      if (!block || typeof block !== 'object') {
        continue;
      }
      if (block.type === 'text' && typeof block.text === 'string' && block.text) {
        if (turn) {
          turn.text += block.text;
        }
        this.emit({ type: 'message_delta', channel: 'assistant', text: block.text });
      } else if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking) {
        this.emit({ type: 'thought_delta', text: block.thinking });
      } else if (block.type === 'tool_use') {
        this.emit({
          type: 'tool_call',
          toolCallId: block.id || '',
          title: block.name || 'Tool call',
          kind: inferToolKind(block.name),
          status: 'pending',
          locations: [],
          rawInputPreview: summarizeInput(block.input)
        });
      }
    }
  }

  handleUserMessage(message) {
    const blocks = Array.isArray(message?.content) ? message.content : [];
    for (const block of blocks) {
      if (block && typeof block === 'object' && block.type === 'tool_result') {
        this.emit({
          type: 'tool_call_update',
          toolCallId: block.tool_use_id || '',
          status: block.is_error ? 'failed' : 'completed',
          contentText: summarizeToolResult(block.content)
        });
      }
    }
  }

  handleResult(message) {
    const turn = this.activeTurn;
    if (!turn) {
      return;
    }
    this.activeTurn = null;
    if (turn.cancelled) {
      const result = {
        text: turn.text,
        stopReason: 'cancelled',
        usage: message.usage || null,
        cancelled: true,
        sessionId: this.sessionId
      };
      this.emit({ type: 'turn_completed', text: turn.text, stopReason: 'cancelled', cancelled: true });
      turn.resolve(result);
      return;
    }
    if (message.is_error) {
      const detail =
        typeof message.result === 'string' && message.result
          ? message.result
          : message.subtype || 'Claude returned an error.';
      this.emit({ type: 'error', message: detail });
      turn.reject(new Error(detail));
      return;
    }
    const text =
      typeof message.result === 'string' && message.result ? message.result : turn.text;
    const stopReason = message.subtype || 'end_turn';
    const result = {
      text,
      stopReason,
      usage: message.usage || null,
      cancelled: false,
      sessionId: this.sessionId
    };
    this.emit({
      type: 'turn_completed',
      text,
      stopReason,
      usage: result.usage,
      cancelled: false
    });
    turn.resolve(result);
  }

  prompt(text) {
    if (this.closed) {
      return Promise.reject(new Error(`${this.agentId} session is closed.`));
    }
    if (this.activeTurn) {
      return Promise.reject(new Error('A prompt is already running for this session.'));
    }
    return new Promise((resolve, reject) => {
      const turn = { text: '', cancelled: false, resolve, reject };
      this.activeTurn = turn;
      try {
        this.writeJson({
          type: 'user',
          message: {
            role: 'user',
            content: [{ type: 'text', text: String(text) }]
          }
        });
      } catch (error) {
        this.activeTurn = null;
        reject(error);
      }
    });
  }

  async cancel() {
    if (!this.activeTurn) {
      return;
    }
    this.activeTurn.cancelled = true;
    killProcessTree(this.child);
  }

  async close() {
    if (this.closed) {
      return;
    }
    this.closing = true;
    if (this.activeTurn) {
      this.activeTurn.cancelled = true;
      this.resolveTurnCancelled();
    }
    const child = this.child;
    try {
      if (child?.stdin && !child.stdin.destroyed) {
        child.stdin.end();
      }
    } catch {
      // ignore
    }
    await new Promise((resolve) => {
      if (!child || child.exitCode !== null) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        killProcessTree(child);
        resolve();
      }, 800);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    this.closed = true;
    this.emit({ type: 'session_closed' });
  }
}

module.exports = { ClaudeSession, buildClaudeEnv, inferToolKind };