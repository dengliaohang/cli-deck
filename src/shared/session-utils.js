const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function resolveWindowsStructuredCommand(command) {
  const raw = String(command || '').trim();
  if (!raw) return { file: raw, shim: false };
  const shimExt = /\.(cmd|bat)$/i.test(raw);
  if (/[\\/]/.test(raw) || path.isAbsolute(raw)) {
    return { file: raw, shim: shimExt };
  }
  const env = process.env;
  const entries = String(env.PATH || env.Path || '')
    .split(path.delimiter)
    .map((entry) => entry.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);
  const pathExt = String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
    .split(';')
    .map((ext) => ext.trim())
    .filter(Boolean);
  const candidates = [];
  let order = 0;
  const hasExt = pathExt.some((ext) => raw.toLowerCase().endsWith(ext.toLowerCase()));
  for (const dir of entries) {
    const names = hasExt ? [raw] : pathExt.map((ext) => (raw.toLowerCase().endsWith(ext.toLowerCase()) ? raw : `${raw}${ext}`));
    for (const name of names) {
      const candidate = path.join(dir, name);
      try {
        if (!fs.statSync(candidate).isFile()) continue;
      } catch {
        continue;
      }
      const ext = path.extname(candidate).toLowerCase();
      const isShim = ext === '.cmd' || ext === '.bat';
      candidates.push({ file: candidate, shim: isShim, rank: isShim ? 1 : 0, order: order++ });
    }
  }
  if (!candidates.length) return { file: raw, shim: false };
  candidates.sort((a, b) => a.rank - b.rank || a.order - b.order);
  const best = candidates[0];
  return { file: best.file, shim: best.shim };
}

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

function buildPowerShellLaunch(command, args, options = {}) {
  let resolvedCommand = String(command || '').trim();
  let resolvedArgs = Array.isArray(args) ? args.map((arg) => String(arg)) : [];
  const structured = options.structured === true;

  // Legacy command-line mode splits a whole command string when no argument
  // array was provided. Structured launches keep the executable string intact
  // so paths containing spaces and explicit empty arguments survive.
  if (!structured && resolvedArgs.length === 0 && /\s/.test(resolvedCommand)) {
    const parts = splitCommandLine(resolvedCommand);
    resolvedCommand = parts.shift() || resolvedCommand;
    resolvedArgs = parts;
  }

  const quoted = [quotePowerShellString(resolvedCommand), ...resolvedArgs.map(quotePowerShellString)];
  return `& ${quoted.join(' ')}; if ($null -ne $global:LASTEXITCODE) { exit $global:LASTEXITCODE }`;
}

// Quote one argument using the Windows C runtime / CommandLineToArgvW rules
// so CreateProcess receives the exact argv, including empty strings, embedded
// quotes, trailing backslashes and non-ASCII text.
function quoteWindowsArgument(value) {
  const text = String(value);
  if (text.length > 0 && !/[\s"]/.test(text)) {
    return text;
  }
  let result = '"';
  let backslashes = 0;
  for (const char of text) {
    if (char === '\\') {
      backslashes += 1;
    } else if (char === '"') {
      result += '\\'.repeat(backslashes * 2 + 1) + '"';
      backslashes = 0;
    } else {
      if (backslashes > 0) {
        result += '\\'.repeat(backslashes);
        backslashes = 0;
      }
      result += char;
    }
  }
  if (backslashes > 0) {
    result += '\\'.repeat(backslashes * 2);
  }
  result += '"';
  return result;
}

function buildWindowsCommandLine(args) {
  return (Array.isArray(args) ? args : []).map((arg) => quoteWindowsArgument(arg)).join(' ');
}

function quotePowerShellLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

// Windows PowerShell 5.1's `&` call operator drops empty arguments and strips
// embedded quotes before invoking native executables. Structured sessions use
// ProcessStartInfo.Arguments with a pre-quoted command line so the child sees
// the exact argument vector.
function buildStructuredPowerShellScript(command, args, options = {}) {
  const shim = options.shim === true;
  const file = quotePowerShellLiteral(String(options.file || command || '').trim());
  const argumentLine = quotePowerShellLiteral(shim ? `/d /s /c "${buildWindowsCommandLine([String(options.file || command || '').trim(), ...(Array.isArray(args) ? args : [])])}"` : buildWindowsCommandLine(args));
  const executable = shim ? quotePowerShellLiteral('cmd.exe') : file;
  return [
    `$ErrorActionPreference = 'Stop'`,
    `try {`,
    `  $psi = New-Object System.Diagnostics.ProcessStartInfo`,
    `  $psi.FileName = ${executable}`,
    `  $psi.Arguments = ${argumentLine}`,
    `  $psi.UseShellExecute = $false`,
    `  $proc = [System.Diagnostics.Process]::Start($psi)`,
    `  $proc.WaitForExit()`,
    `  exit $proc.ExitCode`,
    `} catch {`,
    `  [Console]::Error.WriteLine($_.Exception.Message)`,
    `  exit 1`,
    `}`
  ].join('\n');
}

function buildStructuredPowerShellLaunch(command, args, options = {}) {
  const script = buildStructuredPowerShellScript(command, args, options);
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return {
    file: 'powershell.exe',
    args: ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded]
  };
}

function buildPosixShellLaunch(command, args, options = {}) {
  let resolvedCommand = String(command || '').trim();
  let resolvedArgs = Array.isArray(args) ? args.map((arg) => String(arg)) : [];
  const structured = options.structured === true;

  if (!structured && resolvedArgs.length === 0 && /\s/.test(resolvedCommand)) {
    const parts = splitCommandLine(resolvedCommand);
    resolvedCommand = parts.shift() || resolvedCommand;
    resolvedArgs = parts;
  }

  return [resolvedCommand, ...resolvedArgs].map(quotePosixShellString).join(' ');
}

function getPtyLaunch(command, args, options = {}) {
  const structured = options.structured === true;
  if (process.platform === 'win32') {
    if (structured) {
      const resolved = resolveWindowsStructuredCommand(command);
      return buildStructuredPowerShellLaunch(command, args, resolved);
    }
    return {
      file: 'powershell.exe',
      args: [
        '-NoLogo',
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        buildPowerShellLaunch(command, args, { structured })
      ]
    };
  }

  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
  return {
    file: shell,
    args: ['-lc', buildPosixShellLaunch(command, args, { structured })]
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
  const rawCommand = String(config?.command || '');
  const commandLabel = /[\\/]/.test(rawCommand) ? path.basename(rawCommand) || rawCommand : rawCommand;
  const baseTitle = stripCwdSuffix(config?.name || commandLabel || 'Terminal') || 'Terminal';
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
  quoteWindowsArgument,
  buildWindowsCommandLine,
  buildStructuredPowerShellScript,
  buildStructuredPowerShellLaunch,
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