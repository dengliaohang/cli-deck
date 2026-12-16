'use strict';

// Backend acceptance tests for terminal memory and PTY sessions (D01–D06).
// All files live in temporary directories; local Node echo processes stand in
// for real CLIs and no network or personal accounts are used.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createMemoryService } = require('../src/main/memory');
const { createPtySessionManager } = require('../src/main/pty-sessions');
const sessionUtils = require('../src/shared/session-utils');

const tempRoots = [];
let passed = 0;

function makeTempDir(prefix = 'cli-deck mem-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

const FILTER = process.env.MEMORY_TEST_FILTER || '';

async function test(name, fn) {
  if (FILTER && !FILTER.split(',').some((part) => part && name.includes(part))) {
    return;
  }
  try {
    await fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

async function waitFor(check, timeoutMs = 15000, intervalMs = 25) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) {
        return value;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw lastError || new Error(`waitFor timed out after ${timeoutMs}ms`);
}

function createFixture(config = {}, rootDir) {
  const root = rootDir || makeTempDir();
  const memoryRoot = path.join(root, 'memory');
  const memoryConfig = {
    rawLogsEnabled: true,
    maxLogBytes: 1024 * 1024,
    rawLogRetentionDays: 30,
    failedRawLogRetentionDays: 60,
    ...config
  };
  const memory = createMemoryService({
    getMemoryRoot: () => memoryRoot,
    getMemoryConfig: () => memoryConfig
  });
  return { root, memoryRoot, memoryConfig, memory };
}

async function finalizeAndClose(memory, recorder, exitCode = 0, signal = null) {
  const stream = recorder.writeStream;
  const closed = stream.closed
    ? Promise.resolve()
    : new Promise((resolve) => {
        stream.once('close', resolve);
        stream.once('error', resolve);
      });
  const projectMemory = memory.finalizeSessionRecorder(recorder, exitCode, signal);
  await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 3000))]);
  return projectMemory;
}

function readSessionFiles(memoryRoot, id) {
  const sessionsRoot = path.join(memoryRoot, 'sessions');
  if (!fs.existsSync(sessionsRoot)) {
    return { logPath: null, metaPath: null };
  }
  for (const day of fs.readdirSync(sessionsRoot)) {
    const dir = path.join(sessionsRoot, day);
    if (!fs.statSync(dir).isDirectory()) {
      continue;
    }
    const logPath = path.join(dir, `${id}.log`);
    const metaPath = path.join(dir, `${id}.json`);
    if (fs.existsSync(logPath) || fs.existsSync(metaPath)) {
      return { logPath: fs.existsSync(logPath) ? logPath : null, metaPath: fs.existsSync(metaPath) ? metaPath : null };
    }
  }
  return { logPath: null, metaPath: null };
}

function writeEchoPrograms(root) {
  const echoScript = path.join(root, 'echo-args.js');
  fs.writeFileSync(
    echoScript,
    [
      "'use strict';",
      "const value = { argv: process.argv.slice(2), cwd: process.cwd() };",
      "process.stdout.write('READY ' + JSON.stringify(value) + '\\n');",
      "let buffer = '';",
      "process.stdin.setEncoding('utf8');",
      "process.stdin.on('data', (chunk) => {",
      "  buffer += chunk;",
      "  process.stdout.write('ECHO ' + JSON.stringify(chunk) + '\\n');",
      "  if (/quit/i.test(buffer)) { process.stdout.write('BYE\\n'); process.exit(0); }",
      "});"
    ].join('\n'),
    'utf8'
  );
  return echoScript;
}

function extractJsonAfter(text, marker) {
  const index = text.indexOf(marker);
  if (index < 0) {
    return null;
  }
  const start = index + marker.length;
  const lineEnd = text.indexOf('\r', start) >= 0 ? text.indexOf('\r', start) : text.indexOf('\n', start);
  const slice = lineEnd >= 0 ? text.slice(start, lineEnd) : text.slice(start);
  try {
    return JSON.parse(slice);
  } catch {
    return null;
  }
}

function waitForOutput(accumulator, predicate, timeoutMs = 12000) {
  return waitFor(() => {
    const clean = sessionUtils.stripAnsi(accumulator.data);
    return predicate(clean) ? clean : null;
  }, timeoutMs, 30);
}

async function runTests() {
  // -------------------------------------------------------------------------
  // Session utils and Windows/Posix launch construction
  // -------------------------------------------------------------------------
  await test('session utils: structured launch preserves exact argument vectors', () => {
    assert.deepEqual(sessionUtils.splitCommandLine('claude --effort "x high" --flag'), [
      'claude',
      '--effort',
      'x high',
      '--flag'
    ]);
    assert.equal(sessionUtils.quotePowerShellString("it's"), "'it''s'");
    assert.equal(sessionUtils.quotePosixShellString("it's"), "'it'\"'\"'s'");
    assert.equal(
      sessionUtils.buildPowerShellLaunch('claude', ['-p', "it's ok"]),
      "& 'claude' '-p' 'it''s ok'; if ($null -ne $global:LASTEXITCODE) { exit $global:LASTEXITCODE }"
    );

    assert.equal(sessionUtils.quoteWindowsArgument('plain'), 'plain');
    assert.equal(sessionUtils.quoteWindowsArgument('two words'), '"two words"');
    assert.equal(sessionUtils.quoteWindowsArgument(''), '""');
    assert.equal(sessionUtils.quoteWindowsArgument('中文 空格'), '"中文 空格"');
    assert.equal(sessionUtils.quoteWindowsArgument('"nested quotes"'), '"\\"nested quotes\\""');
    assert.equal(sessionUtils.quoteWindowsArgument("it's"), "it's");
    assert.equal(sessionUtils.quoteWindowsArgument('trail\\'), 'trail\\');
    assert.equal(sessionUtils.quoteWindowsArgument('trail space\\'), '"trail space\\\\"');
    assert.equal(sessionUtils.quoteWindowsArgument('a\\"b'), '"a\\\\\\"b"');
    assert.equal(
      sessionUtils.buildWindowsCommandLine(['a b', '', '中文', '"nested quotes"', "it's", 'trail\\']),
      '"a b" "" 中文 "\\"nested quotes\\"" it\'s trail\\'
    );

    const script = sessionUtils.buildStructuredPowerShellScript("C:\\dir with space\\cli.exe", [
      '',
      'a b',
      '中文',
      '"nested quotes"',
      "it's"
    ]);
    assert.match(script, /ProcessStartInfo/);
    assert.match(script, /UseShellExecute = \$false/);
    assert.ok(script.includes("'C:\\dir with space\\cli.exe'"));
    assert.ok(script.includes("'\"\" \"a b\" 中文 \"\\\"nested quotes\\\"\" it''s'"));

    if (process.platform === 'win32') {
      const structured = sessionUtils.getPtyLaunch('C:\\Program Files\\Echo Tool\\echo.exe', ['a b', ''], {
        structured: true
      });
      assert.equal(structured.file, 'powershell.exe');
      assert.ok(structured.args.includes('-EncodedCommand'));
      const blob = structured.args[structured.args.length - 1];
      const decoded = Buffer.from(blob, 'base64').toString('utf16le');
      assert.ok(decoded.includes("'C:\\Program Files\\Echo Tool\\echo.exe'"));
      assert.ok(decoded.includes('"a b" ""'));

      const legacy = sessionUtils.getPtyLaunch('claude', ['-p', "it's ok"], { structured: false });
      assert.equal(legacy.file, 'powershell.exe');
      assert.ok(legacy.args.at(-1).includes("'claude'"));
      assert.ok(legacy.args.at(-1).includes("'it''s ok'"));
    } else {
      const structured = sessionUtils.getPtyLaunch('echo', ['a b', '', '中文', '"nested"'], { structured: true });
      assert.match(structured.args.at(-1), /'a b' '' '中文' '"nested"'/);
    }

    assert.equal(sessionUtils.classifyTool('C:/bin/codex.cmd'), 'codex');
    assert.equal(sessionUtils.classifyTool('claude'), 'claude');
    assert.equal(sessionUtils.classifyTool('opencode'), 'opencode');
    assert.equal(sessionUtils.classifyTool('bash'), 'custom');
    assert.equal(sessionUtils.classifyFailureCategory(['Error: timed out']), 'timeout');
    assert.equal(sessionUtils.classifyFailureCategory(['Permission denied']), 'permission');
    assert.equal(sessionUtils.classifyFailureCategory(['command not found']), 'command');
  });

  // -------------------------------------------------------------------------
  // Recorder: raw logs enabled, summaries, project memory, filters
  // -------------------------------------------------------------------------
  await test('recorder: raw output and input are logged and summarized into project memory', async () => {
    const { memory, memoryRoot, root } = createFixture();
    const cwd = path.join(root, 'project-a');
    fs.mkdirSync(cwd, { recursive: true });
    const recorder = memory.createSessionRecorder({
      id: 'sess-raw-1',
      title: 'Echo',
      command: 'node',
      args: ['echo.js', 'a b'],
      cwd
    });
    memory.recordOutput(recorder, '\u001b[32mhello\u001b[0m\nline two\n');
    memory.recordInput(recorder, 'npm test\r');
    memory.recordInput(recorder, 'git status\r');
    memory.recordInput(recorder, 'CLI_DECK_PLAN_ACTUAL <<EOF\r');
    memory.recordOutput(recorder, 'Error: timed out waiting for server\n');
    const projectMemory = await finalizeAndClose(memory, recorder, 0, null);
    assert.ok(projectMemory);
    assert.equal(projectMemory.sessionCount, 1);
    assert.equal(projectMemory.toolUsage.custom, 1);

    const { logPath, metaPath } = readSessionFiles(memoryRoot, 'sess-raw-1');
    assert.ok(logPath && metaPath);
    const log = fs.readFileSync(logPath, 'utf8');
    assert.match(log, /# CLI Deck session sess-raw-1/);
    assert.match(log, /rawLogsEnabled: true/);
    assert.match(log, /\[output\]/);
    assert.match(log, /hello/);
    assert.match(log, /\[input /);
    assert.match(log, /npm test/);
    assert.match(log, /\[exit\]/);
    assert.match(log, /code: 0/);

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    assert.equal(meta.id, 'sess-raw-1');
    assert.equal(meta.command, 'node');
    assert.deepEqual(meta.args, ['echo.js', 'a b']);
    assert.equal(meta.status, 'succeeded');
    assert.equal(meta.exitCode, 0);
    assert.equal(meta.signal, null);
    assert.equal(meta.tool, 'custom');
    assert.equal(meta.inputChunks, 3);
    assert.deepEqual(meta.userCommands, ['git status', 'npm test']);
    assert.ok(meta.userCommands.every((command) => !/CLI_DECK_PLAN_ACTUAL/.test(command)));
    assert.ok(meta.recentOutputLines.some((line) => /hello/.test(line)));
    assert.equal(meta.failureCategory, 'timeout');
    assert.ok(meta.failureHints.length > 0);
    assert.match(meta.text, /Recent input:/);
    assert.match(meta.text, /Failure hint:/);

    const loaded = memory.loadProjectMemory(cwd);
    assert.equal(loaded.sessionCount, 1);
    assert.equal(loaded.recentSessions.length, 1);
    assert.equal(loaded.recentSessions[0].logExists, true);
    assert.equal(loaded.recentSessions[0].logSize > 0, true);
    assert.ok(loaded.recentSummaries[0].userCommands.includes('git status'));
    assert.ok(loaded.frequentCommands.some((item) => item.command === 'npm test'));
    assert.ok(loaded.knownFailures.some((item) => item.category === 'timeout'));
  });

  await test('recorder: global raw log setting off keeps summaries but writes no raw I/O', async () => {
    const { memory, memoryRoot, root } = createFixture({ rawLogsEnabled: false });
    const cwd = path.join(root, 'project-off');
    fs.mkdirSync(cwd, { recursive: true });
    const recorder = memory.createSessionRecorder({
      id: 'sess-raw-off',
      title: 'Echo',
      command: 'codex',
      args: [],
      cwd
    });
    memory.recordOutput(recorder, 'TOP-SECRET-RAW-OUTPUT\n');
    memory.recordInput(recorder, 'secret-input-command\r');
    memory.recordOutput(recorder, 'visible in summary line\n');
    const projectMemory = await finalizeAndClose(memory, recorder, 0, null);
    assert.equal(projectMemory.sessionCount, 1);

    const { logPath, metaPath } = readSessionFiles(memoryRoot, 'sess-raw-off');
    const log = fs.readFileSync(logPath, 'utf8');
    assert.match(log, /rawLogsEnabled: false/);
    assert.match(log, /\[raw logging disabled\]/);
    assert.match(log, /\[exit\]/);
    assert.doesNotMatch(log, /TOP-SECRET-RAW-OUTPUT/);
    assert.doesNotMatch(log, /secret-input-command/);
    assert.doesNotMatch(log, /visible in summary line/);

    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    assert.equal(meta.rawLogsEnabled, false);
    assert.equal(meta.rawLogTruncated, false);
    assert.equal(meta.status, 'succeeded');
    assert.ok(meta.userCommands.includes('secret-input-command'));
    assert.ok(meta.recentOutputLines.includes('visible in summary line'));
    assert.ok(meta.recentOutputLines.includes('TOP-SECRET-RAW-OUTPUT'));
    assert.ok(meta.logBytes < log.length + 1);

    const loaded = memory.loadProjectMemory(cwd);
    assert.equal(loaded.sessionCount, 1);
    assert.equal(loaded.recentSessions[0].id, 'sess-raw-off');
    assert.equal(loaded.recentSessions[0].rawLogTruncated, false);
  });

  await test('recorder: max log size truncates raw logs while keeping summary and exit marker', async () => {
    const { memory, memoryRoot, root } = createFixture({ maxLogBytes: 240 });
    const cwd = path.join(root, 'project-limit');
    fs.mkdirSync(cwd, { recursive: true });
    const recorder = memory.createSessionRecorder({
      id: 'sess-limit',
      title: 'Limit',
      command: 'node',
      args: [],
      cwd
    });
    memory.recordOutput(recorder, 'x'.repeat(500) + '\n');
    memory.recordOutput(recorder, 'after-limit-line\n');
    memory.recordInput(recorder, 'still-tracked\r');
    const projectMemory = await finalizeAndClose(memory, recorder, 1, null);
    assert.equal(projectMemory.sessionCount, 1);

    const { logPath, metaPath } = readSessionFiles(memoryRoot, 'sess-limit');
    const log = fs.readFileSync(logPath, 'utf8');
    assert.match(log, /\[raw log limit reached\]/);
    assert.match(log, /\[exit\]/);
    assert.doesNotMatch(log, /after-limit-line/);
    assert.doesNotMatch(log, /x{300}/);
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    assert.equal(meta.rawLogTruncated, true);
    assert.equal(meta.status, 'failed');
    assert.equal(meta.exitCode, 1);
    assert.ok(meta.recentOutputLines.includes('after-limit-line'));
    assert.ok(meta.userCommands.includes('still-tracked'));
  });

  await test('recorder: signal exit is stopped, 22 sessions cap lists at 20 and isolate projects', async () => {
    const { memory, memoryRoot, root } = createFixture();
    const cwdA = path.join(root, 'project-cap');
    const cwdB = path.join(root, 'project other 中文');
    fs.mkdirSync(cwdA, { recursive: true });
    fs.mkdirSync(cwdB, { recursive: true });

    for (let index = 0; index < 22; index += 1) {
      const recorder = memory.createSessionRecorder({
        id: `cap-${String(index).padStart(2, '0')}`,
        title: `Cap ${index}`,
        command: index % 2 === 0 ? 'codex' : 'claude',
        args: [],
        cwd: cwdA
      });
      memory.recordInput(recorder, index < 3 ? `frequent-${index % 2}\r` : `other-${index}\r`);
      memory.recordOutput(recorder, index === 21 ? 'FATAL: build failed during compile\n' : `output ${index}\n`);
      await finalizeAndClose(memory, recorder, index === 21 ? 0 : 0, index === 21 ? 'SIGTERM' : null);
    }
    const projectA = memory.loadProjectMemory(cwdA);
    assert.equal(projectA.sessionCount, 22);
    assert.equal(projectA.recentSessions.length, 20);
    assert.equal(projectA.recentSummaries.length, 20);
    assert.equal(projectA.recentSessions[0].id, 'cap-21');
    assert.equal(projectA.recentSessions[0].status, 'stopped');
    assert.equal(projectA.recentSummaries[0].status, 'stopped');
    assert.equal(projectA.recentSummaries[0].failureCategory, 'build');
    assert.equal(projectA.toolUsage.codex, 11);
    assert.equal(projectA.toolUsage.claude, 11);
    assert.ok(projectA.recentSessions.some((item) => item.id === 'cap-20'));
    assert.equal(projectA.recentSessions.some((item) => item.id === 'cap-00'), false);

    const recorderB = memory.createSessionRecorder({
      id: 'proj-b-session',
      title: 'Project B',
      command: 'opencode',
      args: [],
      cwd: cwdB
    });
    memory.recordOutput(recorderB, 'Error: permission denied writing file\n');
    await finalizeAndClose(memory, recorderB, 2, null);
    const projectB = memory.loadProjectMemory(cwdB);
    assert.equal(projectB.sessionCount, 1);
    assert.equal(projectB.recentSessions[0].id, 'proj-b-session');
    assert.equal(projectB.recentSummaries[0].failureCategory, 'permission');
    assert.equal(projectB.toolUsage.opencode, 1);
    assert.equal(projectB.toolUsage.codex, undefined);
    assert.notEqual(memory.getProjectKey(cwdA), memory.getProjectKey(cwdB));

    const listed = memory.listProjectMemories(30);
    assert.equal(listed.length, 2);
    assert.ok(listed.every((item) => item.recentSessions.length <= 5));
    assert.equal(memory.listProjectMemories(1).length, 1);
    assert.equal(memory.listProjectMemories(0).length <= 2, true);

    // 22 sessions on disk times two files, plus project B.
    let files = 0;
    const sessionsRoot = path.join(memoryRoot, 'sessions');
    for (const day of fs.readdirSync(sessionsRoot)) {
      files += fs.readdirSync(path.join(sessionsRoot, day)).length;
    }
    assert.equal(files, 46);
  });

  await test('search filters by query, tool, status and failure category across projects', async () => {
    const { memory, root } = createFixture();
    const cwdA = path.join(root, 'alpha-project');
    const cwdB = path.join(root, 'beta-project');
    fs.mkdirSync(cwdA, { recursive: true });
    fs.mkdirSync(cwdB, { recursive: true });

    const recA1 = memory.createSessionRecorder({
      id: 'search-a1',
      title: 'Alpha build',
      command: 'codex',
      args: ['build'],
      cwd: cwdA
    });
    memory.recordInput(recA1, 'npm run build\r');
    memory.recordOutput(recA1, 'Error: timeout while contacting registry\n');
    await finalizeAndClose(memory, recA1, 1, null);

    const recA2 = memory.createSessionRecorder({
      id: 'search-a2',
      title: 'Alpha stop',
      command: 'claude',
      args: [],
      cwd: cwdA
    });
    await finalizeAndClose(memory, recA2, 0, 'SIGTERM');

    const recB = memory.createSessionRecorder({
      id: 'search-b1',
      title: 'Beta',
      command: 'opencode',
      args: [],
      cwd: cwdB
    });
    memory.recordOutput(recB, 'all good\n');
    await finalizeAndClose(memory, recB, 0, null);

    assert.equal(memory.searchProjectMemories({ query: 'alpha', limit: 10 }).length, 1);
    assert.equal(memory.searchProjectMemories({ query: 'npm run build' }).length, 1);
    assert.equal(memory.searchProjectMemories({ query: 'alpha', tool: 'codex' }).length, 1);
    assert.equal(memory.searchProjectMemories({ query: 'alpha', tool: 'claude' }).length, 1);
    assert.equal(memory.searchProjectMemories({ query: 'alpha', tool: 'opencode' }).length, 0);
    assert.equal(memory.searchProjectMemories({ status: 'stopped' }).length, 1);
    assert.equal(memory.searchProjectMemories({ status: 'failed' }).length, 1);
    assert.equal(memory.searchProjectMemories({ status: 'succeeded' }).length, 1);
    assert.equal(memory.searchProjectMemories({ failureCategory: 'timeout' }).length, 1);
    assert.equal(memory.searchProjectMemories({ tool: 'opencode', status: 'succeeded' }).length, 1);
    assert.equal(memory.searchProjectMemories({ tool: 'opencode', status: 'failed' }).length, 0);
    assert.equal(memory.searchProjectMemories({ limit: 1 }).length, 1);
    assert.equal(memory.searchProjectMemories({ limit: -5 }).length, 1);
    assert.equal(memory.searchProjectMemories({ query: 'no-such-project' }).length, 0);
  });

  // -------------------------------------------------------------------------
  // Launch config (D05/D06)
  // -------------------------------------------------------------------------
  await test('launch config: structured argv is exact, legacy falls back with review, bad combinations fail', async () => {
    const { memory, memoryRoot, root } = createFixture();
    const cwd = path.join(root, 'launch cwd 中文');
    fs.mkdirSync(cwd, { recursive: true });
    const command = path.join(root, 'bin dir', 'echo tool.exe');
    const args = ['script with space.js', '', '中文 参数', '"nested quotes"', "it's", 'trail\\'];
    const recorder = memory.createSessionRecorder({
      id: 'launch-structured',
      title: 'Launch',
      command,
      args,
      cwd
    });
    memory.recordOutput(recorder, 'ok\n');
    await finalizeAndClose(memory, recorder, 0, null);
    const projectKey = memory.getProjectKey(cwd);
    const config = memory.getMemoryLaunchConfig({ projectKey, sessionId: 'launch-structured' });
    assert.equal(config.source, 'structured');
    assert.equal(config.command, command);
    assert.deepEqual(config.args, args);
    assert.equal(config.cwd, path.resolve(cwd));
    assert.equal(config.requiresReview, false);
    assert.equal(config.cwdExists, true);
    assert.equal(config.logExists, true);
    assert.equal(config.projectKey, projectKey);
    assert.equal(config.sessionId, 'launch-structured');

    const legacyRecorder = memory.createSessionRecorder({
      id: 'launch-legacy',
      title: 'Legacy',
      command: 'claude --model x',
      args: [],
      cwd
    });
    await finalizeAndClose(memory, legacyRecorder, 0, null);
    // Damage the structured meta so only the project summary (commandLine) remains.
    const { metaPath } = readSessionFiles(memoryRoot, 'launch-legacy');
    assert.ok(metaPath);
    fs.writeFileSync(metaPath, JSON.stringify({ id: 'launch-legacy', command: 5, args: 'bad' }), 'utf8');
    const legacy = memory.getMemoryLaunchConfig({ projectKey, sessionId: 'launch-legacy' });
    assert.equal(legacy.source, 'legacy');
    assert.equal(legacy.requiresReview, true);
    assert.equal(legacy.commandLine, 'claude --model x');
    assert.equal(legacy.cwd, path.resolve(cwd));
    assert.equal(memory.loadProjectMemory(cwd).recentSummaries.length, 2);

    // Remove the directory after capture: launch config reports it missing.
    fs.rmSync(cwd, { recursive: true, force: true });
    const moved = memory.getMemoryLaunchConfig({ projectKey, sessionId: 'launch-structured' });
    assert.equal(moved.source, 'structured');
    assert.equal(moved.cwdExists, false);
    assert.equal(moved.logExists, true);
    const movedLegacy = memory.getMemoryLaunchConfig({ projectKey, sessionId: 'launch-legacy' });
    assert.equal(movedLegacy.source, 'legacy');
    assert.equal(movedLegacy.cwdExists, false);

    // Invalid identifiers and unreadable combinations.
    const original = path.join(root, 'launch cwd 中文');
    fs.mkdirSync(original, { recursive: true });
    assert.throws(() => memory.getMemoryLaunchConfig({}), /projectKey and sessionId are required/);
    assert.throws(() => memory.getMemoryLaunchConfig({ projectKey }), /projectKey and sessionId are required/);
    assert.throws(
      () => memory.getMemoryLaunchConfig({ projectKey, sessionId: '../launch-structured' }),
      /projectKey and sessionId are required/
    );
    assert.throws(
      () => memory.getMemoryLaunchConfig({ projectKey, sessionId: 'a'.repeat(121) }),
      /projectKey and sessionId are required/
    );
    assert.throws(
      () => memory.getMemoryLaunchConfig({ projectKey: 'zzzz', sessionId: 'launch-structured' }),
      /projectKey and sessionId are required/
    );
    assert.throws(
      () => memory.getMemoryLaunchConfig({ projectKey: 'a'.repeat(20), sessionId: 'launch-structured' }),
      /Project memory was not found/
    );
    assert.throws(
      () => memory.getMemoryLaunchConfig({ projectKey, sessionId: 'not-in-project' }),
      /Session was not found in this project/
    );

    // Another project's key cannot read this project's session summary.
    const cwdOther = path.join(root, 'other-project');
    fs.mkdirSync(cwdOther, { recursive: true });
    const otherRec = memory.createSessionRecorder({
      id: 'other-session',
      title: 'Other',
      command: 'node',
      args: [],
      cwd: cwdOther
    });
    await finalizeAndClose(memory, otherRec, 0, null);
    const otherKey = memory.getProjectKey(cwdOther);
    assert.throws(
      () => memory.getMemoryLaunchConfig({ projectKey: otherKey, sessionId: 'launch-structured' }),
      /Session was not found in this project/
    );
    const entry = memory.loadProjectMemoryByKey(otherKey);
    assert.equal(entry.recentSessions.length, 1);
    assert.equal(entry.recentSessions[0].id, 'other-session');
  });

  // -------------------------------------------------------------------------
  // Export, delete, cleanup (D06)
  // -------------------------------------------------------------------------
  await test('export and delete work on temporary data and keep raw logs by default', async () => {
    const { memory, memoryRoot, root } = createFixture();
    const cwd = path.join(root, 'export-project');
    fs.mkdirSync(cwd, { recursive: true });
    const recorder = memory.createSessionRecorder({
      id: 'export-session',
      title: 'Export Me',
      command: 'codex',
      args: ['--flag', 'value'],
      cwd
    });
    memory.recordOutput(recorder, 'hello export\n');
    await finalizeAndClose(memory, recorder, 0, null);
    const projectKey = memory.getProjectKey(cwd);

    const jsonExport = memory.exportProjectMemory(projectKey, 'json');
    assert.equal(jsonExport.format, 'json');
    assert.equal(path.dirname(jsonExport.filePath), path.join(memoryRoot, 'exports'));
    const jsonContent = JSON.parse(fs.readFileSync(jsonExport.filePath, 'utf8'));
    assert.equal(jsonContent.projectKey, projectKey);
    assert.equal(jsonContent.recentSessions[0].id, 'export-session');

    const mdExport = memory.exportProjectMemory(projectKey, 'markdown');
    assert.equal(mdExport.format, 'md');
    const md = fs.readFileSync(mdExport.filePath, 'utf8');
    assert.match(md, /Export Me/);
    assert.match(md, /Recent sessions/i);
    assert.match(md, /export-session/);

    const fallbackExport = memory.exportProjectMemory(projectKey, 'xml');
    assert.equal(fallbackExport.format, 'json');
    assert.throws(() => memory.exportProjectMemory('f'.repeat(20), 'json'), /Project memory was not found/);

    const { logPath, metaPath } = readSessionFiles(memoryRoot, 'export-session');
    const defaultDelete = memory.deleteProjectMemory(projectKey);
    assert.equal(defaultDelete.deletedProject, true);
    assert.equal(defaultDelete.deletedSessionFiles, 0);
    assert.equal(fs.existsSync(logPath), true);
    assert.equal(fs.existsSync(metaPath), true);
    assert.equal(memory.loadProjectMemoryByKey(projectKey), null);
    assert.equal(memory.deleteProjectMemory(projectKey).deletedProject, false);

    const recorder2 = memory.createSessionRecorder({
      id: 'export-session-2',
      title: 'Delete With Files',
      command: 'codex',
      args: [],
      cwd
    });
    await finalizeAndClose(memory, recorder2, 0, null);
    const files2 = readSessionFiles(memoryRoot, 'export-session-2');
    memory.deleteProjectMemory(projectKey, { deleteSessionFiles: true });
    assert.equal(fs.existsSync(files2.logPath), false);
    assert.equal(fs.existsSync(files2.metaPath), false);
    // The earlier session was no longer referenced by project memory; its raw log stays.
    assert.equal(fs.existsSync(logPath), true);
  });

  await test('cleanup removes expired raw logs per retention policy and keeps summaries', async () => {
    const { memory, memoryRoot } = createFixture({
      rawLogRetentionDays: 30,
      failedRawLogRetentionDays: 60
    });
    const sessionsRoot = path.join(memoryRoot, 'sessions');
    const dayMs = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const makeEntry = (day, id, ageDays, status) => {
      const dir = path.join(sessionsRoot, day);
      fs.mkdirSync(dir, { recursive: true });
      const endTime = new Date(now - ageDays * dayMs).toISOString();
      fs.writeFileSync(path.join(dir, `${id}.log`), `# ${id}\n`, 'utf8');
      fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, status, endTime }), 'utf8');
      return {
        log: path.join(dir, `${id}.log`),
        meta: path.join(dir, `${id}.json`)
      };
    };
    const oldOk = makeEntry('2020-01-01', 'old-ok', 45, 'succeeded');
    const oldFailed = makeEntry('2020-01-01', 'old-failed', 45, 'failed');
    const veryOldFailed = makeEntry('2019-01-01', 'very-old-failed', 90, 'failed');
    const freshOk = makeEntry('2020-01-02', 'fresh-ok', 10, 'succeeded');
    const freshFailed = makeEntry('2020-01-02', 'fresh-failed', 59, 'failed');
    fs.mkdirSync(path.join(sessionsRoot, '2018-01-01'), { recursive: true });
    fs.writeFileSync(path.join(sessionsRoot, '2018-01-01', 'orphan.log'), 'old\n', 'utf8');
    fs.utimesSync(path.join(sessionsRoot, '2018-01-01', 'orphan.log'), new Date(now - 100 * dayMs), new Date(now - 100 * dayMs));

    const result = memory.cleanupExpiredRawLogs();
    assert.equal(result.deletedLogs, 3);
    assert.equal(fs.existsSync(oldOk.log), false);
    assert.equal(fs.existsSync(oldFailed.log), true);
    assert.equal(fs.existsSync(veryOldFailed.log), false);
    assert.equal(fs.existsSync(freshOk.log), true);
    assert.equal(fs.existsSync(freshFailed.log), true);
    assert.equal(fs.existsSync(path.join(sessionsRoot, '2018-01-01', 'orphan.log')), false);
    // Summaries are preserved even when raw logs are deleted.
    assert.equal(fs.existsSync(oldOk.meta), true);
    assert.equal(fs.existsSync(oldFailed.meta), true);
    assert.equal(fs.existsSync(veryOldFailed.meta), true);
    assert.equal(fs.existsSync(path.join(sessionsRoot, '2018-01-01')), false);
  });

  // -------------------------------------------------------------------------
  // Real PTY sessions (D01/D03/D04/D05 backend pieces)
  // -------------------------------------------------------------------------
  await test('pty: exact structured argv through a program path with spaces and quoting', async () => {
    const root = makeTempDir('cli-deck pty argv ');
    const fixture = createFixture({}, root);
    const echoScript = writeEchoPrograms(root);
    const binDir = path.join(root, 'bin with spaces 中文');
    fs.mkdirSync(binDir, { recursive: true });
    const linkedExe = path.join(binDir, 'echo cli.exe');
    try {
      fs.linkSync(process.execPath, linkedExe);
    } catch {
      fs.copyFileSync(process.execPath, linkedExe);
    }
    const args = [echoScript, '', '中文 空格', '"nested quotes"', "it's", 'trail\\'];
    const events = [];
    const manager = createPtySessionManager({
      memory: fixture.memory,
      sendToRenderer: (channel, payload) => events.push({ channel, payload })
    });
    const session = manager.spawnSession({
      command: linkedExe,
      args,
      cwd: root,
      cols: 200,
      rows: 30,
      structured: true,
      memoryEnabled: true
    });
    const state = { data: '' };
    const updateEvents = [];
    const seenChannels = new Set();
    const loop = setInterval(() => {
      for (const event of events.splice(0)) {
        seenChannels.add(event.channel);
        if (event.channel === 'terminal:data' && event.payload.id === session.id) {
          state.data += event.payload.data;
        } else if (event.channel === 'terminal:exit' && event.payload.id === session.id) {
          updateEvents.push(event.payload);
        }
      }
    }, 10);
    try {
      const clean = await waitForOutput(state, (text) => /"argv":\[/.test(text) && /READY /.test(text));
      const readyLine = clean.slice(clean.indexOf('READY '));
      const jsonMatch = readyLine.match(/READY (\{.*\})/);
      assert.ok(jsonMatch, `READY line missing: ${clean.slice(0, 500)}`);
      const parsed = JSON.parse(jsonMatch[1]);
      assert.deepEqual(parsed.argv, args.slice(1));
      assert.equal(fs.realpathSync(parsed.cwd).toLowerCase(), fs.realpathSync(root).toLowerCase());

      manager.writeInput(session.id, 'hello-pty\r');
      await waitForOutput(state, (text) => /ECHO "hello-pty\\r\\n"/.test(text));
      manager.writeInput(session.id, 'quit\r');
      await waitFor(() => updateEvents.length > 0, 8000);
      assert.equal(updateEvents[0].exitCode, 0);
      await waitFor(() => {
        const memory = fixture.memory.loadProjectMemory(root);
        return memory.recentSessions.some((item) => item.id === session.id && item.status === 'succeeded');
      }, 8000);
      const memory = fixture.memory.loadProjectMemory(root);
      const entry = memory.recentSessions.find((item) => item.id === session.id);
      assert.ok(entry);
      assert.ok(entry.commandLine.includes('echo cli.exe"'), JSON.stringify(entry.commandLine));
      assert.ok(entry.commandLine.includes(' "" '));
      assert.ok(entry.commandLine.includes('"中文 空格"'));
      assert.ok(entry.commandLine.includes('\'"nested quotes"\''));
      const { logPath, metaPath } = readSessionFiles(fixture.memoryRoot, session.id);
      await waitFor(() => fs.existsSync(metaPath) && fs.existsSync(logPath), 4000);
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      assert.deepEqual(meta.args, args);
      assert.equal(meta.command, linkedExe);
      assert.equal(meta.exitCode, 0);
      assert.ok(seenChannels.has('memory:updated'));
      assert.equal(manager.getSession(session.id), null);
      manager.writeInput(session.id, 'ignored after exit\r');
    } finally {
      clearInterval(loop);
      manager.closeAll();
    }
  });

  await test('pty: per-session memory disabled produces no logs or project updates', async () => {
    const root = makeTempDir('cli-deck pty nomem ');
    const fixture = createFixture({}, root);
    const echoScript = writeEchoPrograms(root);
    const events = [];
    const manager = createPtySessionManager({
      memory: fixture.memory,
      sendToRenderer: (channel, payload) => events.push({ channel, payload })
    });
    const session = manager.spawnSession({
      command: process.execPath,
      args: [echoScript, 'nomem'],
      cwd: root,
      cols: 180,
      rows: 30,
      structured: true,
      memoryEnabled: false
    });
    assert.equal(session.memoryEnabled, false);
    const state = { data: '' };
    const exits = [];
    const seenChannels = new Set();
    const loop = setInterval(() => {
      for (const event of events.splice(0)) {
        seenChannels.add(event.channel);
        if (event.channel === 'terminal:data' && event.payload.id === session.id) {
          state.data += event.payload.data;
        } else if (event.channel === 'terminal:exit' && event.payload.id === session.id) {
          exits.push(event.payload);
        }
      }
    }, 10);
    try {
      await waitForOutput(state, (text) => /READY /.test(text));
      manager.writeInput(session.id, 'quit\r');
      await waitFor(() => exits.length > 0, 8000);
      await new Promise((resolve) => setTimeout(resolve, 250));
      assert.equal(seenChannels.has('memory:updated'), false);
      assert.equal(fs.existsSync(path.join(fixture.memoryRoot, 'sessions')), false);
      assert.equal(fs.existsSync(fixture.memory.getProjectMemoryPath(root)), false);
      assert.equal(fixture.memory.loadProjectMemory(root).sessionCount, 0);
    } finally {
      clearInterval(loop);
      manager.closeAll();
    }
  });

  await test('pty: four concurrent echo sessions route input only to their own target', async () => {
    const root = makeTempDir('cli-deck pty multi ');
    const fixture = createFixture({ rawLogsEnabled: false }, root);
    const echoScript = writeEchoPrograms(root);
    const events = [];
    const manager = createPtySessionManager({
      memory: fixture.memory,
      sendToRenderer: (channel, payload) => events.push({ channel, payload })
    });
    const sessions = ['alpha', 'bravo', 'charlie', 'delta'].map((prefix) =>
      manager.spawnSession({
        command: process.execPath,
        args: [echoScript, prefix],
        cwd: root,
        cols: 180,
        rows: 30,
        structured: true,
        memoryEnabled: true
      })
    );
    const state = new Map(sessions.map((session) => [session.id, { data: '' }]));
    const exits = [];
    const loop = setInterval(() => {
      for (const event of events.splice(0)) {
        if (event.channel === 'terminal:data' && state.has(event.payload.id)) {
          state.get(event.payload.id).data += event.payload.data;
        } else if (event.channel === 'terminal:exit') {
          exits.push(event.payload);
        }
      }
    }, 10);
    try {
      for (const session of sessions) {
        await waitForOutput(state.get(session.id), (text) => /READY \{"argv":\["[^"]+"/.test(text));
      }
      for (let index = 0; index < sessions.length; index += 1) {
        manager.writeInput(sessions[index].id, `token-${index}-中文\r`);
      }
      for (let index = 0; index < sessions.length; index += 1) {
        const own = sessions[index];
        const text = await waitForOutput(state.get(own.id), (clean) => clean.includes(`ECHO "token-${index}-中文\\r\\n"`));
        for (let other = 0; other < sessions.length; other += 1) {
          if (other !== index) {
            assert.equal(text.includes(`token-${other}-`), false, `session ${index} received token ${other}`);
          }
        }
      }
      const parsedArgs = sessions.map((session) => {
        const clean = sessionUtils.stripAnsi(state.get(session.id).data);
        const match = clean.match(/READY (\{.*\})/);
        return JSON.parse(match[1]).argv[0];
      });
      assert.deepEqual(parsedArgs, ['alpha', 'bravo', 'charlie', 'delta']);

      // Close two sessions without killing the other two.
      manager.close(sessions[0].id);
      manager.close(sessions[2].id);
      await waitFor(() => exits.length >= 2, 8000);
      manager.writeInput(sessions[1].id, 'still-alive\r');
      manager.writeInput(sessions[3].id, 'still-alive\r');
      await waitForOutput(state.get(sessions[1].id), (clean) => clean.includes('still-alive'));
      await waitForOutput(state.get(sessions[3].id), (clean) => clean.includes('still-alive'));
      manager.writeInput(sessions[0].id, 'must-not-route\r');
      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(sessionUtils.stripAnsi(state.get(sessions[0].id).data).includes('must-not-route'), false);
      manager.writeInput(sessions[1].id, 'quit\r');
      manager.writeInput(sessions[3].id, 'quit\r');
      await waitFor(() => exits.length >= 4, 8000);
      await waitFor(() => fixture.memory.loadProjectMemory(root).sessionCount >= 4, 8000);
      const memory = fixture.memory.loadProjectMemory(root);
      assert.equal(memory.sessionCount, 4);
      assert.ok(memory.recentSessions.every((item) => item.rawLogTruncated === false));
      for (const session of sessions) {
        await waitFor(() => {
          const { metaPath } = readSessionFiles(fixture.memoryRoot, session.id);
          return Boolean(metaPath) && fs.existsSync(metaPath);
        }, 4000);
        const { metaPath } = readSessionFiles(fixture.memoryRoot, session.id);
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        assert.ok(['stopped', 'succeeded', 'failed'].includes(meta.status));
      }
    } finally {
      clearInterval(loop);
      manager.closeAll();
    }
  });

  await test('pty: legacy command-line sessions still split and reject bad directories safely', async () => {
    const root = makeTempDir('cli-deck pty legacy ');
    const fixture = createFixture({}, root);
    const echoScript = writeEchoPrograms(root);
    const events = [];
    const manager = createPtySessionManager({
      memory: fixture.memory,
      sendToRenderer: (channel, payload) => events.push({ channel, payload })
    });
    assert.throws(
      () =>
        manager.spawnSession({
          command: process.execPath,
          args: [echoScript],
          cwd: path.join(root, 'does-not-exist'),
          structured: true,
          memoryEnabled: false
        }),
      /cwd_not_found/
    );
    assert.throws(
      () => manager.spawnSession({ command: '   ', args: [], cwd: root, structured: true, memoryEnabled: false }),
      /command_required/
    );
    const commandLine = `"${process.execPath}" "${echoScript}" "two words"`;
    const session = manager.spawnSession({
      command: commandLine,
      args: [],
      cwd: root,
      cols: 180,
      rows: 30,
      structured: false,
      memoryEnabled: false
    });
    const state = { data: '' };
    const exits = [];
    const loop = setInterval(() => {
      for (const event of events.splice(0)) {
        if (event.channel === 'terminal:data' && event.payload.id === session.id) {
          state.data += event.payload.data;
        } else if (event.channel === 'terminal:exit' && event.payload.id === session.id) {
          exits.push(event.payload);
        }
      }
    }, 10);
    try {
      const clean = await waitForOutput(state, (text) => /READY /.test(text));
      const match = clean.match(/READY (\{.*\})/);
      const parsed = JSON.parse(match[1]);
      assert.deepEqual(parsed.argv, ['two words']);
      manager.writeInput(session.id, 'quit\r');
      await waitFor(() => exits.length > 0, 8000);
      assert.equal(manager.getSession(session.id), null);
    } finally {
      clearInterval(loop);
      manager.closeAll();
    }
  });
}

function cleanup() {
  for (const dir of tempRoots) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // ignore Windows locks in temp directories
    }
  }
}

runTests()
  .then(() => {
    cleanup();
    console.log(`memory-tests-ok (${passed} tests)`);
    process.exit(0);
  })
  .catch((error) => {
    cleanup();
    console.error(error);
    process.exit(1);
  });