const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

function isPathLike(value) {
  return /[\\/]/.test(value) || path.isAbsolute(value);
}

function getPathEntries(env) {
  const raw = env?.PATH ?? env?.Path ?? process.env.PATH ?? '';
  return String(raw)
    .split(path.delimiter)
    .map((entry) => entry.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);
}

function extensionRank(filePath, isShim) {
  if (!isShim) {
    return 0;
  }
  return 1;
}

function resolveCommand(command, options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const raw = String(command || '').trim();
  if (!raw) {
    return { found: false, path: '', isShim: false, command: raw };
  }

  if (isPathLike(raw)) {
    const resolved = path.resolve(raw);
    if (!fs.existsSync(resolved)) {
      return { found: false, path: resolved, isShim: false, command: raw };
    }
    const ext = path.extname(resolved).toLowerCase();
    return {
      found: true,
      path: resolved,
      isShim: platform === 'win32' && (ext === '.cmd' || ext === '.bat'),
      command: raw
    };
  }

  const pathEntries = getPathEntries(env);
  if (platform === 'win32') {
    const pathExt = String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
      .split(';')
      .map((ext) => ext.trim().toLowerCase())
      .filter(Boolean);
    const candidates = [];
    let order = 0;
    for (const dir of pathEntries) {
      for (const ext of pathExt) {
        const candidate = path.join(dir, raw.toLowerCase().endsWith(ext) ? raw : `${raw}${ext}`);
        if (fs.existsSync(candidate)) {
          const resolvedExt = path.extname(candidate).toLowerCase();
          const isShim = resolvedExt === '.cmd' || resolvedExt === '.bat';
          candidates.push({
            path: candidate,
            isShim,
            rank: extensionRank(candidate, isShim),
            order: order++
          });
        }
      }
    }
    candidates.sort((a, b) => a.rank - b.rank || a.order - b.order);
    if (candidates.length > 0) {
      const best = candidates[0];
      return { found: true, path: best.path, isShim: best.isShim, command: raw };
    }
    return { found: false, path: '', isShim: false, command: raw };
  }

  for (const dir of pathEntries) {
    const candidate = path.join(dir, raw);
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) {
        fs.accessSync(candidate, fs.constants.X_OK);
        return { found: true, path: candidate, isShim: false, command: raw };
      }
    } catch {
      // keep searching
    }
  }
  return { found: false, path: '', isShim: false, command: raw };
}

function quoteCmdArg(arg) {
  const value = String(arg ?? '');
  if (!value) {
    return '""';
  }
  if (!/[\s"&|<>^()%!]/.test(value)) {
    return value;
  }
  return `"${value.replace(/"/g, "'")}"`;
}

function spawnResolved(resolved, args = [], options = {}) {
  if (!resolved?.found) {
    throw new Error(`Command not found: ${resolved?.command || 'unknown'}`);
  }
  const spawnOptions = {
    cwd: options.cwd,
    env: options.env || process.env,
    stdio: options.stdio || ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    ...(options.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {})
  };

  if (resolved.isShim) {
    const comspec = (options.env || process.env).ComSpec || process.env.ComSpec || 'cmd.exe';
    const commandLine = [quoteCmdArg(resolved.path), ...args.map(quoteCmdArg)].join(' ');
    return spawn(comspec, ['/d', '/s', '/c', `"${commandLine}"`], {
      ...spawnOptions,
      windowsVerbatimArguments: true
    });
  }

  return spawn(resolved.path, args, spawnOptions);
}

function killProcessTree(child) {
  if (!child || !child.pid) {
    return;
  }
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      });
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    try {
      child.kill();
    } catch {
      // process already gone
    }
  }
}

function captureCommand(command, args = [], options = {}) {
  const timeoutMs = Number(options.timeoutMs) || 15000;
  const maxBytes = Number(options.maxBytes) || 1024 * 1024;
  const env = options.env || process.env;
  const resolved =
    typeof command === 'string'
      ? options.resolved || resolveCommand(command, { env, platform: options.platform })
      : command;

  return new Promise((resolve) => {
    if (!resolved?.found) {
      resolve({
        ok: false,
        exitCode: null,
        stdout: '',
        stderr: '',
        error: `Command not found: ${resolved?.command || command}`
      });
      return;
    }

    let child;
    try {
      child = spawnResolved(resolved, args, {
        cwd: options.cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        platform: options.platform
      });
    } catch (error) {
      resolve({ ok: false, exitCode: null, stdout: '', stderr: '', error: error.message });
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      killProcessTree(child);
      finish({
        ok: false,
        exitCode: null,
        stdout,
        stderr,
        error: `Command timed out after ${timeoutMs}ms`
      });
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      if (stdout.length < maxBytes) {
        stdout += chunk.toString();
      }
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < maxBytes) {
        stderr += chunk.toString();
      }
    });
    child.on('error', (error) => {
      finish({ ok: false, exitCode: null, stdout, stderr, error: error.message });
    });
    child.on('exit', (exitCode) => {
      finish({
        ok: exitCode === 0,
        exitCode,
        stdout,
        stderr,
        error: exitCode === 0 ? '' : `Exited with code ${exitCode}`
      });
    });
  });
}

function findBashOnWindows(env = process.env) {
  const candidates = [];
  for (const dir of getPathEntries(env)) {
    candidates.push(path.join(dir, 'bash.exe'));
  }
  candidates.push(
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe'
  );
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // keep looking
    }
  }
  return '';
}

module.exports = {
  resolveCommand,
  quoteCmdArg,
  spawnResolved,
  killProcessTree,
  captureCommand,
  findBashOnWindows
};