const crypto = require('node:crypto');
const fs = require('node:fs');
const pty = require('@lydell/node-pty');
const { getPtyLaunch, normalizeCwd, buildSessionTitle } = require('../shared/session-utils');

function isValidDirectory(targetPath) {
  try {
    return fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

function createPtySessionManager({ memory, sendToRenderer }) {
  const sessions = new Map();

  function spawnSession(config) {
    const id = crypto.randomUUID();
    const cols = Number(config.cols) || 100;
    const rows = Number(config.rows) || 30;
    const structured = config.structured === true;
    const args = Array.isArray(config.args) ? config.args.map((arg) => String(arg)) : [];
    const command = String(config.command || '').trim();
    if (!command) {
      throw new Error('command_required');
    }
    if (!String(config.cwd || '').trim()) {
      throw new Error('cwd_required');
    }
    const cwd = normalizeCwd(config.cwd || '');
    if (!isValidDirectory(cwd)) {
      // Validate before spawning: node-pty reports a bad working directory
      // asynchronously from its worker thread, where it cannot be caught and
      // would otherwise crash the main process.
      throw new Error(`cwd_not_found:${cwd}`);
    }
    const title = buildSessionTitle({ ...config, command }, cwd);
    const launch = getPtyLaunch(command, args, { structured });
    const memoryEnabled = config.memoryEnabled !== false;
    const recorder = memoryEnabled
      ? memory.createSessionRecorder({ id, title, command, args, cwd, structured })
      : null;

    let proc;
    try {
      proc = pty.spawn(launch.file, launch.args, {
        name: 'xterm-256color',
        cols,
        rows,
        cwd,
        env: {
          ...process.env,
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor'
        }
      });
    } catch (error) {
      if (recorder) {
        memory.recordOutput(recorder, `\n\n[start failed]\n${error.message}\n`);
        recorder.writeStream.end();
      }
      throw error;
    }

    sessions.set(id, {
      id,
      title,
      command,
      args,
      structured,
      cwd,
      title,
      memoryEnabled,
      proc,
      recorder
    });

    proc.onData((data) => {
      memory.recordOutput(recorder, data);
      sendToRenderer('terminal:data', { id, data });
    });

    proc.onExit(({ exitCode, signal }) => {
      sessions.delete(id);
      const projectMemory = memory.finalizeSessionRecorder(recorder, exitCode, signal);
      if (projectMemory) {
        sendToRenderer('memory:updated', { cwd, memory: projectMemory });
      }
      sendToRenderer('terminal:exit', { id, exitCode, signal });
    });

    return { id, title, command, args, cwd, memoryEnabled, structured };
  }

  function writeInput(id, data) {
    const session = sessions.get(id);
    if (session && typeof data === 'string') {
      memory.recordInput(session.recorder, data);
      session.proc.write(data);
    }
  }

  function resize(id, cols, rows) {
    const session = sessions.get(id);
    if (!session) {
      return;
    }
    session.proc.resize(Math.max(2, Number(cols) || 2), Math.max(2, Number(rows) || 2));
  }

  function close(id) {
    const session = sessions.get(id);
    if (session) {
      session.proc.kill();
      sessions.delete(id);
    }
  }

  function closeAll() {
    for (const session of sessions.values()) {
      try {
        session.proc.kill();
      } catch {
        // ignore
      }
    }
    sessions.clear();
  }

  function getSession(id) {
    return sessions.get(id) || null;
  }

  return {
    spawnSession,
    writeInput,
    resize,
    close,
    closeAll,
    getSession
  };
}

module.exports = {
  createPtySessionManager
};