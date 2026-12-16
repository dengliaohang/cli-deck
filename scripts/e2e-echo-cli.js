'use strict';

// Test-only local echo/argv CLI used by scripts/e2e-tests.js with a real PTY.
// No account, network or external AI service is involved.

const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const mode = args[0] || 'echo';

// Optional test-only argv report: appends one JSON line per spawned process so
// tests can assert the exact argv boundary the child received.
(function reportArgv() {
  const reportPath = process.env.FAKE_CLI_ARGV_REPORT || '';
  if (!reportPath) return;
  try {
    fs.appendFileSync(
      reportPath,
      JSON.stringify({
        pid: process.pid,
        execPath: process.execPath,
        argv: process.argv.slice(2),
        cwd: process.cwd()
      }) + '\n',
      'utf8'
    );
  } catch {
    // ignore
  }
})();

function markerFromEnv(tag) {
  const stateDir = process.env.FAKE_CLI_STATE || '';
  if (!stateDir || !tag) return;
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, `echo-${tag}.pid`), String(process.pid), 'utf8');
  } catch {
    // ignore
  }
}

if (mode === 'oneshot') {
  const prefix = args[1] || 'ONE';
  process.stdout.write(`READY ${prefix} PID=${process.pid} ARGV=${JSON.stringify(args.slice(2))}\r\n`);
  setTimeout(() => process.exit(0), 15);
} else if (mode === 'fail') {
  const prefix = args[1] || 'FAIL';
  process.stdout.write(`FAILING ${prefix} PID=${process.pid}\r\n`);
  setTimeout(() => process.exit(3), 15);
} else {
  const prefix = mode === 'argv' ? 'ARGV' : args[1] || 'ECHO';
  const payload = mode === 'argv' ? args.slice(1) : args.slice(2);
  const pidTag = /^pid=(.+)$/.exec(prefix) || /^pid=(.+)$/.exec(args[1] || '');
  if (pidTag) markerFromEnv(pidTag[1]);
  process.stdout.write(`READY ${mode} PID=${process.pid} CWD=${process.cwd()} ARGV=${JSON.stringify(payload)}\r\n`);
  const tickArg = payload.find((item) => /^tick=(\d+)$/.test(String(item)));
  if (tickArg) {
    const intervalMs = Math.max(50, Number(/^tick=(\d+)$/.exec(String(tickArg))[1]));
    let count = 0;
    setInterval(() => {
      count += 1;
      process.stdout.write(`TICK ${prefix} ${count}\r\n`);
    }, intervalMs);
  }
  process.stdin.setEncoding('utf8');
  let buffer = '';
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    process.stdout.write(`ECHO ${prefix} ${JSON.stringify(chunk)}\r\n`);
    if (/quit/i.test(buffer) && !/do-not-quit/i.test(buffer)) {
      process.stdout.write('BYE\r\n');
      buffer = '';
      setTimeout(() => process.exit(0), 30);
    }
  });
  process.on('SIGTERM', () => process.exit(143));
}