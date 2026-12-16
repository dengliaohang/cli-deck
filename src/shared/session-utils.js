const os = require('node:os');
const path = require('node:path');

function splitCommandLine(value) {
  const result = [];
  const pattern = /"([^"]*)"|'([^']*)'|[^\s]+/g;
  let match;
  while ((match = pattern.exec(String(value || '').trim())) !== null) {
    result.push(match[1] ?? match[2] ?? match[0]);
  }
  return result;
}

function quotePowerShellString(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function quotePosixShellString(value) {
  return `'${String(value).replaceAll("'", "'\"'\"'")}'`;
}

function buildPowerShellLaunch(command, args) {
  let resolvedCommand = String(command || '').trim();
  let resolvedArgs = Array.isArray(args) ? [...args] : [];

  if (resolvedArgs.length === 0 && /\s/.test(resolvedCommand)) {
    const parts = splitCommandLine(resolvedCommand);
    resolvedCommand = parts.shift() || resolvedCommand;
    resolvedArgs = parts;
  }

  const quoted = [quotePowerShellString(resolvedCommand), ...resolvedArgs.map(quotePowerShellString)];
  return `& ${quoted.join(' ')}; if ($null -ne $global:LASTEXITCODE) { exit $global:LASTEXITCODE }`;
}

function buildPosixShellLaunch(command, args) {
  let resolvedCommand = String(command || '').trim();
  let resolvedArgs = Array.isArray(args) ? [...args] : [];

  if (resolvedArgs.length === 0 && /\s/.test(resolvedCommand)) {
    const parts = splitCommandLine(resolvedCommand);
    resolvedCommand = parts.shift() || resolvedCommand;
    resolvedArgs = parts;
  }

  return [resolvedCommand, ...resolvedArgs].map(quotePosixShellString).join(' ');
}

function getPtyLaunch(command, args) {
  if (process.platform === 'win32') {
    return {
      file: 'powershell.exe',
      args: [
        '-NoLogo',
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        buildPowerShellLaunch(command, args)
      ]
    };
  }

  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
  return {
    file: shell,
    args: ['-lc', buildPosixShellLaunch(command, args)]
  };
}

function normalizeCwd(cwd) {
  const value = String(cwd || os.homedir()).trim() || os.homedir();
  return path.resolve(value);
}

function summarizeCwd(cwd) {
  const parts = String(cwd || '')
    .replace(/[\\/]+$/, '')
    .split(/[\\/]+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return String(cwd || '').trim() || 'cwd';
  }
  if (parts.length <= 2) {
    return parts.join('/');
  }
  return `${parts.at(-2)}/${parts.at(-1)}`;
}

function stripCwdSuffix(title) {
  return String(title || '').replace(/\s+[—-]\s+[^\\/—-]+[\\/][^\\/—-]+$/, '').trim();
}

function buildSessionTitle(config, cwd) {
  const resolvedCwd = cwd || config?.cwd || '';
  const baseTitle = stripCwdSuffix(config?.name || config?.command || 'Terminal') || 'Terminal';
  return `${baseTitle} — ${summarizeCwd(resolvedCwd)}`;
}

function stripAnsi(value) {
  return String(value || '')
    .replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1B\\))/g, '')
    .replace(/\r/g, '\n');
}

function normalizeRecordedInput(value) {
  return stripAnsi(value)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/gi, '')
    .replace(/\x1b/g, '')
    .replace(/\[[0-?]*[hl]/gi, '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isMemoryCommandCandidate(value) {
  const command = normalizeRecordedInput(value);
  if (!command || command.length > 240) {
    return false;
  }
  const lower = command.toLowerCase();
  return !(
    lower.includes('you are the selected cli deck swarm brain') ||
    lower.includes('you are the cli deck swarm brain') ||
    lower.includes('cli deck swarm task') ||
    lower.includes('cli_deck_command_actual') ||
    lower.includes('cli_deck_plan_actual') ||
    lower.includes('cli_deck_result_actual') ||
    lower.startsWith('objective:') ||
    lower.startsWith('user objective:')
  );
}

function classifyTool(command) {
  const value = String(command || '').toLowerCase();
  if (value.includes('opencode')) {
    return 'opencode';
  }
  if (value.includes('claude')) {
    return 'claude';
  }
  if (value.includes('codex')) {
    return 'codex';
  }
  if (value.includes('kimi')) {
    return 'kimi';
  }
  return 'custom';
}

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${seconds}s`;
  }
  return `${minutes}m ${seconds}s`;
}

function detectFailureHints(lines) {
  const pattern =
    /\b(error|failed|failure|exception|traceback|denied|timeout|timed out|not recognized|cannot find|could not|unable to|fatal)\b/i;
  const hints = [];
  for (const line of (Array.isArray(lines) ? lines : []).slice().reverse()) {
    if (pattern.test(line)) {
      hints.unshift(line);
    }
    if (hints.length >= 5) {
      break;
    }
  }
  return hints;
}

function classifyFailureCategory(hints) {
  const text = (Array.isArray(hints) ? hints : []).join('\n').toLowerCase();
  if (!text) {
    return '';
  }
  if (/\b(timeout|timed out)\b/.test(text)) {
    return 'timeout';
  }
  if (/\b(denied|permission|eacces|unauthorized|forbidden)\b/.test(text)) {
    return 'permission';
  }
  if (/\b(not recognized|command not found|cannot find|not found)\b/.test(text)) {
    return 'command';
  }
  if (/\b(exception|traceback|stack trace)\b/.test(text)) {
    return 'exception';
  }
  if (/\b(build failed|compilation failure|compile failed|test failed|tests failed)\b/.test(text)) {
    return 'build';
  }
  if (/\b(network|econn|dns|proxy|certificate|ssl|tls)\b/.test(text)) {
    return 'network';
  }
  return 'general';
}

module.exports = {
  splitCommandLine,
  quotePowerShellString,
  quotePosixShellString,
  buildPowerShellLaunch,
  buildPosixShellLaunch,
  getPtyLaunch,
  normalizeCwd,
  summarizeCwd,
  stripCwdSuffix,
  buildSessionTitle,
  stripAnsi,
  normalizeRecordedInput,
  isMemoryCommandCandidate,
  classifyTool,
  formatDuration,
  detectFailureHints,
  classifyFailureCategory
};