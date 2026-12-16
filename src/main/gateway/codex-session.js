const { spawnResolved, killProcessTree } = require('./process');

function truncate(value, max = 600) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

class CodexSession {
  constructor({ agentId = 'codex', resolved, cwd, env, onEvent, permissionMode, model }) {
    this.agentId = agentId;
    this.resolved = resolved;
    this.cwd = cwd;
    this.env = env || process.env;
    this.onEvent = typeof onEvent === 'function' ? onEvent : () => {};
    this.permissionMode = permissionMode === 'read-only' ? 'read-only' : 'workspace-write';
    this.model = model || '';

    this.sessionId = '';
    this.activeTurn = null;
    this.closed = false;
    this.stderrTail = '';
    this.buffer = '';
  }

  emit(event) {
    try {
      this.onEvent({ agent: this.agentId, sessionId: this.sessionId, ...event });
    } catch {
      // ignore consumer errors
    }
  }

  buildArgs() {
    if (this.sessionId) {
      return [
        'exec',
        'resume',
        this.sessionId,
        '--json',
        '--skip-git-repo-check',
        '-c',
        'approval_policy=never',
        '-'
      ];
    }
    const args = [
      'exec',
      '--json',
      '--cd',
      this.cwd,
      '--sandbox',
      this.permissionMode,
      '--skip-git-repo-check',
      '--color',
      'never',
      '-c',
      'approval_policy=never'
    ];
    if (this.model) {
      args.push('--model', this.model);
    }
    args.push('-');
    return args;
  }

  async start() {
    return this;
  }

  prompt(text) {
    if (this.closed) {
      return Promise.reject(new Error(`${this.agentId} session is closed.`));
    }
    if (this.activeTurn) {
      return Promise.reject(new Error('A prompt is already running for this session.'));
    }
    return new Promise((resolve, reject) => {
      const turn = {
        child: null,
        text: '',
        cancelled: false,
        finished: false,
        resolve,
        reject
      };
      this.activeTurn = turn;
      this.stderrTail = '';
      this.buffer = '';

      let child;
      try {
        child = spawnResolved(this.resolved, this.buildArgs(), {
          cwd: this.cwd,
          env: this.env,
          stdio: ['pipe', 'pipe', 'pipe']
        });
      } catch (error) {
        this.activeTurn = null;
        reject(error);
        return;
      }
      turn.child = child;

      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk) => this.handleStdout(turn, chunk));
      child.stderr.on('data', (chunk) => {
        this.stderrTail = `${this.stderrTail}${chunk}`.slice(-4000);
      });
      child.on('error', (error) => {
        this.failTurn(turn, new Error(`Failed to start ${this.agentId}: ${error.message}`));
      });
      child.on('exit', (code, signal) => {
        if (turn.finished || this.activeTurn !== turn) {
          return;
        }
        if (turn.cancelled) {
          const result = {
            text: turn.text,
            stopReason: 'cancelled',
            usage: null,
            cancelled: true,
            sessionId: this.sessionId
          };
          this.activeTurn = null;
          this.emit({ type: 'turn_completed', text: turn.text, stopReason: 'cancelled', cancelled: true });
          turn.resolve(result);
          return;
        }
        const detail = this.stderrTail.trim();
        const message =
          detail ||
          `${this.agentId} exited (${signal ? `signal ${signal}` : `code ${code}`}) before completing the turn.`;
        const error = new Error(truncate(message, 1200));
        this.emit({ type: 'error', message: error.message });
        this.failTurn(turn, error);
      });

      try {
        child.stdin.write(String(text));
        child.stdin.end();
      } catch (error) {
        this.failTurn(turn, error);
      }
    });
  }

  failTurn(turn, error) {
    if (turn.finished) {
      return;
    }
    turn.finished = true;
    if (this.activeTurn === turn) {
      this.activeTurn = null;
    }
    turn.reject(error);
  }

  finishTurn(turn, result) {
    if (turn.finished) {
      return;
    }
    turn.finished = true;
    if (this.activeTurn === turn) {
      this.activeTurn = null;
    }
    turn.resolve(result);
  }

  handleStdout(turn, chunk) {
    this.buffer += chunk;
    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex >= 0) {
      const line = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (line) {
        this.handleLine(turn, line);
      }
      newlineIndex = this.buffer.indexOf('\n');
    }
  }

  handleLine(turn, line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') {
      return;
    }
    const type = message.type;
    if (type === 'thread.started') {
      if (!this.sessionId) {
        this.sessionId = message.thread_id || '';
        this.emit({
          type: 'session_started',
          protocol: 'exec-json',
          cwd: this.cwd,
          model: this.model
        });
      } else if (message.thread_id) {
        this.sessionId = message.thread_id;
      }
      return;
    }

    if (type === 'item.started' || type === 'item.updated' || type === 'item.completed') {
      this.handleItem(turn, type, message.item || {});
      return;
    }

    if (type === 'turn.completed') {
      const result = {
        text: turn.text,
        stopReason: 'end_turn',
        usage: message.usage || null,
        cancelled: false,
        sessionId: this.sessionId
      };
      this.emit({
        type: 'turn_completed',
        text: turn.text,
        stopReason: 'end_turn',
        usage: result.usage,
        cancelled: false
      });
      this.finishTurn(turn, result);
      return;
    }

    if (type === 'turn.failed') {
      const errorMessage = message.error?.message || 'Codex turn failed.';
      this.emit({ type: 'error', message: errorMessage });
      this.failTurn(turn, new Error(errorMessage));
      return;
    }

    if (type === 'error') {
      const errorMessage = message.message || 'Codex reported an error.';
      this.emit({ type: 'error', message: errorMessage });
    }
  }

  handleItem(turn, phase, item) {
    const itemType = item.type || '';
    const itemId = item.id || '';
    if (itemType === 'agent_message') {
      if (phase !== 'item.completed') {
        return;
      }
      const text = typeof item.text === 'string' ? item.text : '';
      if (!text) {
        return;
      }
      turn.text = turn.text ? `${turn.text}\n${text}` : text;
      this.emit({ type: 'message_delta', channel: 'assistant', text });
      return;
    }

    if (itemType === 'reasoning') {
      if (phase !== 'item.completed') {
        return;
      }
      const summary = Array.isArray(item.summary) ? item.summary.join('\n') : '';
      const text = typeof item.text === 'string' && item.text ? item.text : summary;
      if (text) {
        this.emit({ type: 'thought_delta', text });
      }
      return;
    }

    if (itemType === 'command_execution') {
      const title = item.command || 'Command';
      if (phase === 'item.started') {
        this.emit({
          type: 'tool_call',
          toolCallId: itemId,
          title,
          kind: 'execute',
          status: item.status || 'pending',
          locations: [],
          rawInputPreview: truncate(title, 300)
        });
        return;
      }
      this.emit({
        type: 'tool_call_update',
        toolCallId: itemId,
        title,
        kind: 'execute',
        status: item.status || (phase === 'item.completed' ? 'completed' : 'in_progress'),
        locations: [],
        contentText: truncate(item.aggregated_output || '', 600),
        rawInputPreview: truncate(title, 300)
      });
      return;
    }

    if (itemType === 'file_change') {
      const changes = Array.isArray(item.changes) ? item.changes : [];
      const locations = changes.map((change) => change?.path).filter(Boolean);
      if (phase === 'item.started') {
        this.emit({
          type: 'tool_call',
          toolCallId: itemId,
          title: 'File changes',
          kind: 'edit',
          status: item.status || 'pending',
          locations,
          rawInputPreview: ''
        });
        return;
      }
      this.emit({
        type: 'tool_call_update',
        toolCallId: itemId,
        title: 'File changes',
        kind: 'edit',
        status: item.status || (phase === 'item.completed' ? 'completed' : 'in_progress'),
        locations,
        contentText: locations.join(', ').slice(0, 600)
      });
      return;
    }

    if (itemType === 'mcp_tool_call') {
      const title = item.tool || item.name || 'MCP tool';
      if (phase === 'item.started') {
        this.emit({
          type: 'tool_call',
          toolCallId: itemId,
          title,
          kind: 'other',
          status: item.status || 'pending',
          locations: [],
          rawInputPreview: ''
        });
      } else {
        this.emit({
          type: 'tool_call_update',
          toolCallId: itemId,
          title,
          kind: 'other',
          status: item.status || (phase === 'item.completed' ? 'completed' : 'in_progress'),
          contentText: truncate(item.result || item.error || '', 600)
        });
      }
      return;
    }

    if (phase === 'item.completed' && itemType) {
      this.emit({
        type: 'tool_call_update',
        toolCallId: itemId,
        title: itemType,
        status: item.status || 'completed',
        contentText: ''
      });
    }
  }

  async cancel() {
    const turn = this.activeTurn;
    if (!turn) {
      return;
    }
    turn.cancelled = true;
    if (turn.child) {
      killProcessTree(turn.child);
    }
  }

  async close() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    const turn = this.activeTurn;
    if (turn) {
      turn.cancelled = true;
      if (turn.child) {
        killProcessTree(turn.child);
      }
    }
    this.emit({ type: 'session_closed' });
  }
}

module.exports = { CodexSession };