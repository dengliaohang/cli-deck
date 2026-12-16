const { resolveCommand, captureCommand } = require('./process');
const { AcpClient } = require('./acp-client');
const { ClaudeSession } = require('./claude-session');
const { CodexSession } = require('./codex-session');

const AGENTS = [
  {
    id: 'claude',
    label: 'Claude Code',
    command: 'claude',
    protocol: 'stream-json',
    description: 'Headless stream-json session with resume and tool events.'
  },
  {
    id: 'codex',
    label: 'Codex',
    command: 'codex',
    protocol: 'exec-json',
    description: 'codex exec JSONL sessions with resume.'
  },
  {
    id: 'kimi',
    label: 'Kimi Code',
    command: 'kimi',
    protocol: 'acp',
    description: 'Kimi Code ACP server over stdio.'
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    command: 'opencode',
    protocol: 'acp',
    description: 'OpenCode ACP server over stdio.'
  }
];

function createGateway(options = {}) {
  const commands = options.commands || {};
  const baseEnv = options.env || process.env;
  const platform = options.platform || process.platform;
  const sessions = new Set();

  function resolveFor(agent, env = baseEnv) {
    const override = commands[agent.id];
    const command = override || agent.command;
    return resolveCommand(command, { env, platform });
  }

  async function probeAgents() {
    const probeTimeoutMs = Number(options.probeTimeoutMs) > 0 ? Number(options.probeTimeoutMs) : 8000;
    const results = await Promise.all(
      AGENTS.map(async (agent) => {
        const resolved = resolveFor(agent);
        if (!resolved.found) {
          return {
            id: agent.id,
            label: agent.label,
            protocol: agent.protocol,
            description: agent.description,
            command: commands[agent.id] || agent.command,
            available: false,
            version: '',
            path: '',
            error: `Command not found: ${agent.command}`
          };
        }
        const result = await captureCommand(resolved, ['--version'], {
          env: baseEnv,
          platform,
          timeoutMs: probeTimeoutMs
        });
        const output = `${result.stdout || ''}\n${result.stderr || ''}`
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)[0];
        return {
          id: agent.id,
          label: agent.label,
          protocol: agent.protocol,
          description: agent.description,
          command: commands[agent.id] || agent.command,
          available: result.exitCode === 0,
          version: output || '',
          path: resolved.path,
          error: result.exitCode === 0 ? '' : result.error || (output || 'Unavailable')
        };
      })
    );
    return results;
  }

  async function createSession({
    agentId,
    cwd,
    onEvent,
    permissionMode = 'auto',
    model = '',
    env: envOverride
  }) {
    const agent = AGENTS.find((entry) => entry.id === agentId);
    if (!agent) {
      throw new Error(`Unknown agent: ${agentId}`);
    }
    if (!cwd || typeof cwd !== 'string') {
      throw new Error('A working directory is required for an agent session.');
    }
    const env = envOverride || baseEnv;
    const resolved = resolveFor(agent, env);
    if (!resolved.found) {
      throw new Error(`${agent.label} is not installed or not found in PATH (${agent.command}).`);
    }

    let session;
    if (agent.id === 'claude') {
      session = new ClaudeSession({
        agentId: agent.id,
        resolved,
        cwd,
        env,
        onEvent,
        permissionMode,
        model
      });
      await session.start();
    } else if (agent.id === 'codex') {
      session = new CodexSession({
        agentId: agent.id,
        resolved,
        cwd,
        env,
        onEvent,
        permissionMode,
        model
      });
      await session.start();
    } else {
      session = new AcpClient({
        agentId: agent.id,
        resolved,
        cwd,
        env,
        onEvent,
        permissionPolicy: permissionMode === 'deny' ? 'deny' : 'allow'
      });
      try {
        await session.start();
      } catch (error) {
        await session.close().catch(() => {});
        throw error;
      }
    }

    const originalClose = session.close.bind(session);
    session.close = async () => {
      try {
        await originalClose();
      } finally {
        sessions.delete(session);
      }
    };
    sessions.add(session);
    return session;
  }

  async function shutdown() {
    const open = Array.from(sessions);
    sessions.clear();
    await Promise.allSettled(open.map((session) => session.close()));
  }

  return {
    agents: AGENTS.map((agent) => ({ ...agent })),
    probeAgents,
    createSession,
    shutdown
  };
}

module.exports = { createGateway, AGENTS };