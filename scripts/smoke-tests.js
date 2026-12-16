const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const sessionUtils = require('../src/shared/session-utils');
const { createMemoryService } = require('../src/main/memory');
const { createPtySessionManager } = require('../src/main/pty-sessions');
const processUtils = require('../src/main/gateway/process');
const { createGateway } = require('../src/main/gateway/agent-gateway');
const { AcpClient, pickPermissionOption } = require('../src/main/gateway/acp-client');
const { createWorkflowEngine, parseVerdict } = require('../src/main/workflow/engine');

const tempRoots = [];
let passed = 0;

function makeTempDir(prefix = 'cli-deck smoke-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

async function waitFor(check, timeoutMs = 15000, intervalMs = 30) {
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

function writeShim(root, name, source) {
  const dir = path.join(root, 'fake cli');
  fs.mkdirSync(dir, { recursive: true });
  const scriptPath = path.join(dir, `${name}.js`);
  fs.writeFileSync(scriptPath, source, 'utf8');
  if (process.platform === 'win32') {
    const shimPath = path.join(dir, `${name}.cmd`);
    const shim = `@echo off\r\n"${process.execPath}" "${scriptPath}" %*\r\n`;
    fs.writeFileSync(shimPath, shim, 'utf8');
    return shimPath;
  }
  const shimPath = path.join(dir, name);
  fs.writeFileSync(
    shimPath,
    `#!/bin/sh\nexec "${process.execPath}" "${scriptPath}" "$@"\n`,
    'utf8'
  );
  fs.chmodSync(shimPath, 0o755);
  return shimPath;
}

const FAKE_ACP_SOURCE = `const readline = require('node:readline');
if (process.argv.includes('--version')) {
  process.stdout.write('fake-acp 7.7.7\\n');
  process.exit(0);
}
const mode = process.env.FAKE_ACP_MODE || 'normal';
let pendingPromptId = null;
let pendingPromptText = '';
let permissionId = 0;
const rl = readline.createInterface({ input: process.stdin });
function send(payload) { process.stdout.write(JSON.stringify(payload) + '\\n'); }
function finishPrompt(stopReason) {
  if (pendingPromptId === null) return;
  const id = pendingPromptId;
  pendingPromptId = null;
  send({ jsonrpc: '2.0', id, result: { stopReason, usage: { inputTokens: 1, outputTokens: 1 } } });
}
rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: false }, agentInfo: { name: 'Fake ACP', version: '7.7.7' } } });
    return;
  }
  if (msg.method === 'session/new') {
    send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'fake-acp-session-1', configOptions: [{ id: 'model', currentValue: 'fake-model' }] } });
    return;
  }
  if (msg.method === 'session/prompt') {
    pendingPromptId = msg.id;
    pendingPromptText = msg.params?.prompt?.[0]?.text || '';
    if (mode === 'hang') return;
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'fake-acp-session-1', update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking' } } } });
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'fake-acp-session-1', update: { sessionUpdate: 'tool_call', toolCallId: 'tool-1', title: 'Write', kind: 'edit', status: 'pending' } } });
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'fake-acp-session-1', update: { sessionUpdate: 'tool_call_update', toolCallId: 'tool-1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'written' } }] } } });
    send({ jsonrpc: '2.0', method: 'session/request_permission', id: 'perm-' + (++permissionId), params: { sessionId: 'fake-acp-session-1', toolCall: { toolCallId: 'tool-1', title: 'Write' }, options: [{ optionId: 'allow-1', name: 'Allow once', kind: 'allow_once' }, { optionId: 'deny-1', name: 'Reject', kind: 'reject_once' }] } });
    return;
  }
  if (msg.method === 'session/cancel') {
    if (mode === 'ignore-cancel') return;
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'fake-acp-session-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'partial' } } } });
    finishPrompt('cancelled');
    return;
  }
  if (msg.id && String(msg.id).startsWith('perm-') && msg.result) {
    const optionId = msg.result?.outcome?.optionId || '';
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'fake-acp-session-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'done[' + optionId + ']: ' + pendingPromptText } } } });
    finishPrompt('end_turn');
  }
});
`;

const FAKE_CLAUDE_SOURCE = `if (process.argv.includes('--version')) {
  process.stdout.write('fake-claude 8.8.8\\n');
  process.exit(0);
}
const mode = process.env.FAKE_CLAUDE_MODE || 'normal';
if (process.env.FAKE_CLAUDE_LOG) {
  require('node:fs').appendFileSync(process.env.FAKE_CLAUDE_LOG, (process.env.CLAUDECODE || 'unset') + '\\n');
}
function send(payload) { process.stdout.write(JSON.stringify(payload) + '\\n'); }
send({ type: 'system', subtype: 'init', session_id: 'claude-fake-session', model: 'fake-claude', cwd: process.cwd(), tools: [] });
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf('\\n')) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.type !== 'user') continue;
    if (mode === 'hang') continue;
    const text = ((msg.message && msg.message.content) || []).map((block) => block.text || '').join('');
    send({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'considering' }] }, session_id: 'claude-fake-session' });
    send({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tool-1', name: 'Edit', input: { file_path: 'hello.txt' } }] }, session_id: 'claude-fake-session' });
    send({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'ok', is_error: false }] }, session_id: 'claude-fake-session' });
    send({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'echo: ' + text }] }, session_id: 'claude-fake-session' });
    send({ type: 'result', subtype: 'success', is_error: false, result: 'echo: ' + text, session_id: 'claude-fake-session', usage: { input_tokens: 1, output_tokens: 1 } });
  }
});
process.stdin.on('end', () => setTimeout(() => process.exit(0), 20));
`;

const FAKE_CODEX_SOURCE = `if (process.argv.includes('--version')) {
  process.stdout.write('fake-codex 9.9.9\\n');
  process.exit(0);
}
if (process.env.FAKE_CODEX_LOG) {
  require('node:fs').appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify(process.argv.slice(2)) + '\\n');
}
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  function send(payload) { process.stdout.write(JSON.stringify(payload) + '\\n'); }
  send({ type: 'thread.started', thread_id: 'codex-thread-1' });
  send({ type: 'turn.started' });
  send({ type: 'item.started', item: { id: 'item_1', type: 'command_execution', command: 'echo hi', status: 'in_progress' } });
  send({ type: 'item.completed', item: { id: 'item_1', type: 'command_execution', command: 'echo hi', aggregated_output: 'hi\\n', exit_code: 0, status: 'completed' } });
  send({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'echo: ' + input } });
  send({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
});
`;

function setupFakeClis(root) {
  return {
    acp: writeShim(root, 'fake-acp', FAKE_ACP_SOURCE),
    claude: writeShim(root, 'fake-claude', FAKE_CLAUDE_SOURCE),
    codex: writeShim(root, 'fake-codex', FAKE_CODEX_SOURCE)
  };
}

async function gitRun(args, cwd) {
  const result = await processUtils.captureCommand('git', args, { cwd, timeoutMs: 30000 });
  if (!result.ok) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.error}`);
  }
  return result.stdout.trim();
}

function createScriptedGateway(config = {}) {
  const calls = [];
  const sessions = [];
  const gateway = {
    calls,
    sessions,
    async createSession({ agentId, cwd, onEvent }) {
      calls.push({ type: 'open', agentId, cwd });
      const session = {
        agentId,
        cwd,
        events: [],
        closed: false,
        cancelled: false,
        cancelCalls: 0,
        _signalCancel: null,
        async prompt(text) {
          calls.push({ type: 'prompt', agentId, cwd, text, session });
          session.events.push({ type: 'prompt', text });
          onEvent({ type: 'session_started', agent: agentId, sessionId: `fake-${agentId}` });
          if (config.hangAgent === agentId) {
            return new Promise((resolve) => {
              session._signalCancel = () =>
                resolve({ text: '', stopReason: 'cancelled', cancelled: true, sessionId: `fake-${agentId}` });
            });
          }
          const handler = config.handlers?.[agentId];
          const value = handler
            ? await handler({ agentId, cwd, text, session, calls })
            : 'ok';
          const result = typeof value === 'string' ? { text: value } : value || {};
          const finalText = result.text ?? '';
          onEvent({
            type: 'message_delta',
            channel: 'assistant',
            agent: agentId,
            text: finalText
          });
          onEvent({
            type: 'turn_completed',
            agent: agentId,
            text: finalText,
            stopReason: 'end_turn',
            cancelled: false
          });
          return {
            text: finalText,
            stopReason: 'end_turn',
            cancelled: false,
            sessionId: `fake-${agentId}`
          };
        },
        async cancel() {
          session.cancelCalls += 1;
          session.cancelled = true;
          if (session._signalCancel) {
            const signal = session._signalCancel;
            session._signalCancel = null;
            signal();
          }
        },
        async close() {
          session.closed = true;
        }
      };
      sessions.push(session);
      return session;
    },
    async shutdown() {}
  };
  return gateway;
}

const SMOKE_WINDOW = 'smoke-window';

async function startWithPreview(engine, input, windowId = SMOKE_WINDOW) {
  const useWorktree = input.useWorktree !== false;
  const inspected = await engine.inspectWorkspace({ cwd: input.cwd, useWorktree }, { windowId });
  if (!inspected || !inspected.previewId) {
    const reason = inspected && inspected.reason ? inspected.reason.message || inspected.reason.code : 'no preview';
    throw new Error(`inspectWorkspace failed: ${reason}`);
  }
  const next = { ...input, useWorktree: inspected.useWorktree, previewId: inspected.previewId };
  if (!inspected.useWorktree) {
    next.directConfirmed = true;
  }
  return engine.start(next, { windowId });
}

async function applyWithPreflight(engine, runId, windowId = SMOKE_WINDOW, acknowledged = []) {
  const prepared = await engine.prepareApply(runId, { windowId });
  return engine.apply(runId, { ticket: prepared.ticket, acknowledged }, { windowId });
}

async function runTests() {
  await test('session utils: command splitting and shell launches', () => {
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
    const pty = sessionUtils.getPtyLaunch('claude', ['-p', "it's ok"]);
    assert.ok(pty.file);
    if (process.platform === 'win32') {
      assert.equal(pty.file, 'powershell.exe');
      assert.ok(pty.args.at(-1).includes("'claude'"));
      assert.ok(pty.args.at(-1).includes("'it''s ok'"));
    } else {
      assert.ok(pty.args.at(-1).includes("'claude'"));
    }
  });

  await test('session utils: titles, ANSI stripping, tool and failure classification', () => {
    assert.equal(sessionUtils.stripAnsi('\u001b[31merror\u001b[0m'), 'error');
    assert.equal(sessionUtils.normalizeRecordedInput('  \u001b[32mnpm test\u001b[0m  '), 'npm test');
    assert.equal(sessionUtils.isMemoryCommandCandidate('npm test'), true);
    assert.equal(sessionUtils.isMemoryCommandCandidate('CLI_DECK_RESULT_ACTUAL <<EOF'), false);
    assert.equal(sessionUtils.classifyTool('C:/bin/codex.cmd'), 'codex');
    assert.equal(sessionUtils.classifyTool('claude'), 'claude');
    assert.equal(sessionUtils.classifyTool('opencode'), 'opencode');
    assert.equal(sessionUtils.classifyTool('bash'), 'custom');
    assert.equal(sessionUtils.classifyFailureCategory(['Error: timed out']), 'timeout');
    assert.equal(sessionUtils.classifyFailureCategory(['Permission denied']), 'permission');
    assert.equal(sessionUtils.classifyFailureCategory(['command not found']), 'command');
    assert.equal(sessionUtils.summarizeCwd('C:/a/b/c'), 'b/c');
    assert.equal(sessionUtils.stripCwdSuffix('Codex — a/b'), 'Codex');
    assert.equal(sessionUtils.formatDuration(65000), '1m 5s');
    assert.equal(sessionUtils.normalizeCwd(''), path.resolve(os.homedir()));
    assert.match(sessionUtils.buildSessionTitle({ name: 'Codex', command: 'codex' }, 'C:/a/b'), /Codex/);
    const hints = sessionUtils.detectFailureHints(['all good', 'Error: boom', 'more']);
    assert.deepEqual(hints, ['Error: boom']);
  });

  await test('memory service: records session output, input, failure, and project memory', async () => {
    const root = makeTempDir();
    const config = {
      rawLogsEnabled: true,
      maxLogBytes: 1024 * 1024,
      rawLogRetentionDays: 30,
      failedRawLogRetentionDays: 60
    };
    const memory = createMemoryService({
      getMemoryRoot: () => path.join(root, 'memory'),
      getMemoryConfig: () => config
    });
    const cwd = path.join(root, 'project one');
    fs.mkdirSync(cwd, { recursive: true });
    const recorder = memory.createSessionRecorder({
      id: 'smoke-session-1',
      title: 'Codex smoke',
      command: 'codex',
      args: [],
      cwd
    });
    memory.recordOutput(recorder, 'starting\u001b[0m\n');
    memory.recordOutput(recorder, 'Error: test failed after 2s\n');
    memory.recordInput(recorder, 'fix the failing test\r');
    const projectMemory = memory.finalizeSessionRecorder(recorder, 1, '');
    assert.ok(projectMemory);
    assert.equal(projectMemory.sessionCount, 1);
    assert.equal(projectMemory.toolUsage.codex, 1);
    assert.ok(projectMemory.knownFailures.length >= 1);
    const summary = JSON.parse(fs.readFileSync(recorder.metaPath, 'utf8'));
    assert.equal(summary.status, 'failed');
    assert.equal(summary.userCommands[0], 'fix the failing test');
    assert.equal(summary.failureCategory, 'build');

    const projectKey = memory.getProjectKey(cwd);
    assert.equal(memory.getProjectKey(cwd), projectKey);
    assert.equal(memory.loadProjectMemoryByKey(projectKey).cwd, sessionUtils.normalizeCwd(cwd));
    const search = memory.searchProjectMemories({ query: 'failing', tool: 'codex', failureCategory: 'build' });
    assert.equal(search.length, 1);
    assert.equal(memory.searchProjectMemories({ query: 'nothing-matches-this' }).length, 0);
    const exportedJson = memory.exportProjectMemory(projectKey, 'json');
    assert.ok(fs.existsSync(exportedJson.filePath));
    const exportedMd = memory.exportProjectMemory(projectKey, 'markdown');
    assert.match(fs.readFileSync(exportedMd.filePath, 'utf8'), /CLI Deck memory/);
    const deleted = memory.deleteProjectMemory(projectKey, { deleteSessionFiles: true });
    assert.equal(deleted.deletedProject, true);
    assert.equal(memory.loadProjectMemoryByKey(projectKey), null);
  });

  await test('memory service: disabled raw logs keep session files empty and project unaffected', async () => {
    const root = makeTempDir();
    const config = {
      rawLogsEnabled: false,
      maxLogBytes: 1024 * 1024,
      rawLogRetentionDays: 30,
      failedRawLogRetentionDays: 60
    };
    const memory = createMemoryService({
      getMemoryRoot: () => path.join(root, 'memory'),
      getMemoryConfig: () => config
    });
    const cwd = path.join(root, 'project two');
    fs.mkdirSync(cwd, { recursive: true });
    const recorder = memory.createSessionRecorder({
      id: 'smoke-session-2',
      title: 'Claude smoke',
      command: 'claude',
      args: [],
      cwd
    });
    memory.recordOutput(recorder, 'working\n');
    assert.equal(fs.existsSync(recorder.logPath), false);
    const projectMemory = memory.finalizeSessionRecorder(recorder, 0, '');
    assert.equal(projectMemory.sessionCount, 1);
    assert.equal(memory.loadProjectMemory(cwd).cwd, sessionUtils.normalizeCwd(cwd));
  });

  await test('process utils: resolve shim, quote args, capture command', async () => {
    const root = makeTempDir();
    const { acp } = setupFakeClis(root);
    const resolved = processUtils.resolveCommand(acp);
    assert.equal(resolved.found, true);
    if (process.platform === 'win32') {
      assert.equal(resolved.isShim, true);
    }
    const result = await processUtils.captureCommand(acp, ['--version'], { timeoutMs: 5000 });
    assert.equal(result.ok, true);
    assert.match(result.stdout, /fake-acp 7\.7\.7/);
    assert.equal(processUtils.resolveCommand(path.join(root, 'missing-cli')).found, false);
    assert.equal(processUtils.quoteCmdArg('a b'), '"a b"');
    assert.deepEqual(pickPermissionOption([{ optionId: 'a', kind: 'allow_once' }, { optionId: 'b', kind: 'reject_once' }], 'allow'), {
      optionId: 'a',
      kind: 'allow_once'
    });
  });

  await test('pty sessions: rejects missing or non-directory working directory before spawn', () => {
    const manager = createPtySessionManager({ memory: null, sendToRenderer() {} });
    const missing = path.join(makeTempDir('cli-deck missing-'), 'does-not-exist');
    assert.throws(
      () => manager.spawnSession({ command: 'node', args: [], cwd: missing }),
      /^Error: cwd_not_found:/
    );
    const filePath = path.join(makeTempDir('cli-deck file-'), 'not-a-folder.txt');
    fs.writeFileSync(filePath, 'x', 'utf8');
    assert.throws(
      () => manager.spawnSession({ command: 'node', args: [], cwd: filePath }),
      /^Error: cwd_not_found:/
    );
  });

  await test('gateway: probes fake agents, ACP session streams events and handles permissions', async () => {
    const root = makeTempDir();
    const shims = setupFakeClis(root);
    const gateway = createGateway({
      commands: { claude: shims.claude, codex: shims.codex, kimi: shims.acp, opencode: shims.acp }
    });
    try {
      const probes = await gateway.probeAgents();
      const byId = Object.fromEntries(probes.map((probe) => [probe.id, probe]));
      assert.equal(byId.opencode.available, true);
      assert.match(byId.opencode.version, /fake-acp 7\.7\.7/);
      assert.equal(byId.kimi.available, true);
      assert.equal(byId.claude.available, true);
      assert.match(byId.claude.version, /fake-claude 8\.8\.8/);
      assert.equal(byId.codex.available, true);
      assert.match(byId.codex.version, /fake-codex 9\.9\.9/);

      const events = [];
      const session = await gateway.createSession({
        agentId: 'opencode',
        cwd: root,
        onEvent: (event) => events.push(event)
      });
      assert.equal(session.sessionId, 'fake-acp-session-1');
      const first = await session.prompt('first prompt');
      assert.equal(first.cancelled, false);
      assert.equal(first.stopReason, 'end_turn');
      assert.match(first.text, /done\[allow-1\]: first prompt/);
      assert.ok(events.some((event) => event.type === 'session_started' && event.model === 'fake-model'));
      assert.ok(events.some((event) => event.type === 'thought_delta'));
      assert.ok(events.some((event) => event.type === 'message_delta' && event.text.includes('done')));
      assert.ok(events.some((event) => event.type === 'tool_call' && event.title === 'Write'));
      assert.ok(events.some((event) => event.type === 'tool_call_update' && event.status === 'completed'));
      assert.ok(
        events.some(
          (event) => event.type === 'permission' && event.decision === 'allow' && event.optionKind === 'allow_once'
        )
      );

      const second = await session.prompt('second prompt');
      assert.match(second.text, /done\[allow-1\]: second prompt/);
      await session.close();
    } finally {
      await gateway.shutdown();
    }
  });

  await test('gateway: ACP cancel sends session/cancel and resolves cancelled', async () => {
    const root = makeTempDir();
    const shims = setupFakeClis(root);
    const gateway = createGateway({
      commands: { claude: shims.claude, codex: shims.codex, kimi: shims.acp, opencode: shims.acp },
      env: { ...process.env, FAKE_ACP_MODE: 'hang' }
    });
    try {
      const session = await gateway.createSession({ agentId: 'kimi', cwd: root });
      const promise = session.prompt('hang please');
      await new Promise((resolve) => setTimeout(resolve, 150));
      await session.cancel();
      const result = await Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('cancel timed out')), 3000))
      ]);
      assert.equal(result.cancelled, true);
      assert.equal(result.stopReason, 'cancelled');
      await session.close();
    } finally {
      await gateway.shutdown();
    }
  });

  await test('gateway: Claude stream-json session streams blocks, persists across prompts, clears CLAUDECODE', async () => {
    const root = makeTempDir();
    const shims = setupFakeClis(root);
    const logPath = path.join(root, 'claude-env.log');
    const gateway = createGateway({
      commands: { claude: shims.claude, codex: shims.codex, kimi: shims.acp, opencode: shims.acp },
      env: { ...process.env, CLAUDECODE: '1', FAKE_CLAUDE_LOG: logPath }
    });
    try {
      const events = [];
      const session = await gateway.createSession({
        agentId: 'claude',
        cwd: root,
        onEvent: (event) => events.push(event)
      });
      const first = await session.prompt('hello claude');
      assert.equal(first.text, 'echo: hello claude');
      assert.equal(session.sessionId, 'claude-fake-session');
      assert.ok(events.some((event) => event.type === 'session_started' && event.protocol === 'stream-json'));
      assert.ok(events.some((event) => event.type === 'thought_delta'));
      assert.ok(events.some((event) => event.type === 'tool_call' && event.title === 'Edit'));
      assert.ok(events.some((event) => event.type === 'tool_call_update' && event.status === 'completed'));
      assert.ok(events.some((event) => event.type === 'turn_completed' && event.text === 'echo: hello claude'));
      const second = await session.prompt('second turn');
      assert.equal(second.text, 'echo: second turn');
      await session.close();
      const logged = fs.readFileSync(logPath, 'utf8').trim();
      assert.equal(logged.split(/\r?\n/)[0], 'unset');
    } finally {
      await gateway.shutdown();
    }
  });

  await test('gateway: Codex exec JSONL session streams tools and resumes the thread on follow-up', async () => {
    const root = makeTempDir();
    const shims = setupFakeClis(root);
    const logPath = path.join(root, 'codex-argv.log');
    const gateway = createGateway({
      commands: { claude: shims.claude, codex: shims.codex, kimi: shims.acp, opencode: shims.acp },
      env: { ...process.env, FAKE_CODEX_LOG: logPath }
    });
    try {
      const events = [];
      const session = await gateway.createSession({
        agentId: 'codex',
        cwd: root,
        onEvent: (event) => events.push(event)
      });
      const first = await session.prompt('one');
      assert.equal(first.text, 'echo: one');
      assert.equal(session.sessionId, 'codex-thread-1');
      assert.ok(events.some((event) => event.type === 'session_started' && event.protocol === 'exec-json'));
      assert.ok(events.some((event) => event.type === 'tool_call' && event.title === 'echo hi'));
      assert.ok(events.some((event) => event.type === 'tool_call_update' && event.status === 'completed'));
      const second = await session.prompt('two');
      assert.equal(second.text, 'echo: two');
      await session.close();
      const invocations = fs
        .readFileSync(logPath, 'utf8')
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));
      assert.ok(invocations.some((args) => args[0] === 'exec' && args.includes('--json')));
      assert.ok(
        invocations.some((args) => args[0] === 'exec' && args[1] === 'resume' && args[2] === 'codex-thread-1')
      );
    } finally {
      await gateway.shutdown();
    }
  });

  await test('workflow engine: plan -> implement -> review/fix loop -> test -> apply (real git worktree)', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test repo\n', 'utf8');
    fs.writeFileSync(
      path.join(repo, 'check.js'),
      "const fs = require('node:fs'); process.exit(fs.existsSync('hello.txt') ? 0 : 1);\n",
      'utf8'
    );
    await gitRun(['init'], repo);
    await gitRun(['config', 'user.email', 'test@example.com'], repo);
    await gitRun(['config', 'user.name', 'CLI Deck Test'], repo);
    await gitRun(['config', 'commit.gpgsign', 'false'], repo);
    await gitRun(['add', '-A'], repo);
    await gitRun(['commit', '-m', 'init'], repo);

    let reviewCount = 0;
    const gateway = createScriptedGateway({
      handlers: {
        claude: async ({ text }) => {
          assert.match(text, /planning agent/i);
          return { text: '# Plan\nCreate hello.txt' };
        },
        codex: async ({ cwd, text }) => {
          const file = path.join(cwd, 'hello.txt');
          if (text.includes('Reviewer feedback')) {
            fs.appendFileSync(file, ' fixed', 'utf8');
            return { text: 'Fixed review feedback.' };
          }
          fs.writeFileSync(file, 'hello', 'utf8');
          return { text: 'Implemented hello.txt.' };
        },
        kimi: async ({ text }) => {
          reviewCount += 1;
          assert.match(text, /reviewer/i);
          if (reviewCount === 1) {
            return { text: 'Issue: make it fixed.\nVERDICT: FAIL' };
          }
          return { text: 'Looks good now.\nVERDICT: PASS' };
        }
      }
    });
    const userDataDir = path.join(root, 'userdata');
    const states = [];
    const events = [];
    const engine = createWorkflowEngine({
      userDataDir,
      gateway,
      onState: (run) => states.push(run),
      onEvent: (payload) => events.push(payload)
    });
    const started = await startWithPreview(engine, {
      objective: 'Create hello.txt',
      cwd: repo,
      roles: { planner: 'claude', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 1,
      useWorktree: true
    });
    const finished = await waitFor(() => {
      const run = engine.getRun(started.id);
      return run && run.status !== 'running' ? run : null;
    }, 20000);

    assert.equal(finished.status, 'completed', finished.error);
    assert.equal(finished.isolation, 'worktree');
    assert.ok(finished.worktreePath);
    assert.ok(finished.worktreePath !== repo);
    assert.ok(finished.workspaceDir === finished.worktreePath);
    assert.equal(finished.roles.planner, 'claude');
    assert.equal(finished.roles.implementer, 'codex');
    assert.equal(finished.roles.reviewer, 'kimi');
    assert.equal(reviewCount, 2);

    const kinds = finished.stages.map((stage) => stage.kind);
    assert.deepEqual(kinds, ['plan', 'implement', 'review', 'fix', 'review', 'test']);
    const reviews = finished.stages.filter((stage) => stage.kind === 'review');
    assert.equal(reviews[0].verdict, 'FAIL');
    assert.equal(reviews[1].verdict, 'PASS');
    assert.equal(finished.stages.find((stage) => stage.kind === 'test').exitCode, 0);
    assert.equal(finished.hasDiff, true);
    assert.match(finished.diffStat, /1 file changed, \+1 -0/);
    assert.match(JSON.stringify(finished.extension.patch.paths), /hello\.txt/);

    const opens = gateway.calls.filter((call) => call.type === 'open');
    assert.equal(opens.filter((call) => call.agentId === 'codex').length, 1);
    assert.equal(opens.filter((call) => call.agentId === 'kimi').length, 2);
    const codexPrompts = gateway.calls.filter((call) => call.type === 'prompt' && call.agentId === 'codex');
    assert.equal(codexPrompts.length, 2);
    assert.equal(codexPrompts[0].cwd, finished.worktreePath);

    const diff = engine.getDiff(started.id);
    assert.match(diff, /hello\.txt/);
    assert.match(diff, /fixed/);
    assert.equal(fs.existsSync(path.join(repo, 'hello.txt')), false);
    assert.ok(fs.existsSync(path.join(finished.worktreePath, 'hello.txt')));

    assert.ok(events.some((payload) => payload.event.type === 'stage_started' && payload.stageKind === 'plan'));
    assert.ok(events.some((payload) => payload.event.type === 'message_delta' && payload.agent === 'codex'));
    assert.ok(events.some((payload) => payload.event.type === 'run_completed' && payload.event.status === 'completed'));

    // Persistence across engine reload
    const saved = JSON.parse(
      fs.readFileSync(path.join(userDataDir, 'workflows', 'runs', started.id, 'run.json'), 'utf8')
    );
    assert.equal(saved.status, 'completed');
    assert.ok(fs.existsSync(path.join(userDataDir, 'workflows', 'runs', started.id, 'diff.patch')));

    // Legacy one-argument apply must fail loudly; apply requires a ticket.
    await assert.rejects(() => engine.apply(started.id), /preflight ticket/i);

    const prepared = await engine.prepareApply(started.id, { windowId: SMOKE_WINDOW });
    assert.equal(prepared.ok, true);
    assert.ok(prepared.ticket);
    assert.deepEqual(prepared.requiredAcks, []);
    assert.equal(prepared.patch.sha256.length, 64);
    assert.match(JSON.stringify(prepared.patch.paths), /hello\.txt/);
    assert.ok(prepared.expiresAt > Date.now());

    // A ticket is bound to the window that requested it.
    await assert.rejects(
      () => engine.apply(started.id, { ticket: prepared.ticket, acknowledged: [] }, { windowId: 'other-window' }),
      /invalid for this run or window/i
    );

    const applied = await engine.apply(
      started.id,
      { ticket: prepared.ticket, acknowledged: [] },
      { windowId: SMOKE_WINDOW }
    );
    assert.equal(applied.ok, true);
    assert.match(fs.readFileSync(path.join(repo, 'hello.txt'), 'utf8'), /^hello fixed$/);
    const appliedState = engine.getRun(started.id);
    assert.ok(appliedState.appliedAt);
    assert.equal(appliedState.decision.kind, 'applied');
    // Replaying the consumed ticket fails.
    await assert.rejects(
      () => engine.apply(started.id, { ticket: prepared.ticket, acknowledged: [] }, { windowId: SMOKE_WINDOW }),
      /ticket is invalid/i
    );
    await assert.rejects(
      () => engine.prepareApply(started.id, { windowId: SMOKE_WINDOW }),
      /already applied/i
    );

    const reloaded = createWorkflowEngine({ userDataDir, gateway: createScriptedGateway() });
    const loaded = reloaded.getRun(started.id);
    assert.ok(loaded);
    assert.equal(loaded.status, 'completed');
    assert.ok(loaded.appliedAt);
    assert.equal(states.length > 0, true);
  });

  await test('workflow engine: review fail beyond max rounds stops as needs_review', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    fs.writeFileSync(path.join(repo, 'README.md'), '# Test\n', 'utf8');
    await gitRun(['init'], repo);
    await gitRun(['config', 'user.email', 'test@example.com'], repo);
    await gitRun(['config', 'user.name', 'CLI Deck Test'], repo);
    await gitRun(['config', 'commit.gpgsign', 'false'], repo);
    await gitRun(['add', '-A'], repo);
    await gitRun(['commit', '-m', 'init'], repo);

    const gateway = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.writeFileSync(path.join(cwd, 'work.txt'), 'work', 'utf8');
          return 'implemented';
        },
        kimi: async () => 'Still broken.\nVERDICT: FAIL'
      }
    });
    const engine = createWorkflowEngine({
      userDataDir: path.join(root, 'userdata'),
      gateway
    });
    const started = await startWithPreview(engine, {
      objective: 'Work',
      cwd: repo,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      maxFixRounds: 0,
      useWorktree: true
    });
    const finished = await waitFor(() => {
      const run = engine.getRun(started.id);
      return run && run.status !== 'running' ? run : null;
    }, 15000);
    assert.equal(finished.status, 'needs_review');
    assert.match(finished.error, /requested changes/i);
    const kinds = finished.stages.map((stage) => stage.kind);
    assert.deepEqual(kinds, ['implement', 'review']);
    assert.equal(reviewCountSafe(finished), 1);
  });

  await test('workflow engine: cancel stops active session and marks stage/run cancelled', async () => {
    const root = makeTempDir();
    const gateway = createScriptedGateway({ hangAgent: 'claude' });
    const engine = createWorkflowEngine({
      userDataDir: path.join(root, 'userdata'),
      gateway
    });
    const started = await startWithPreview(engine, {
      objective: 'Hang',
      cwd: root,
      roles: { planner: 'none', implementer: 'claude', reviewer: 'none' },
      useWorktree: false
    });
    await waitFor(() => {
      const run = engine.getRun(started.id);
      return run && run.stages.some((stage) => stage.status === 'running');
    }, 5000);
    const result = engine.cancel(started.id);
    assert.equal(result.ok, true);
    const finished = await waitFor(() => {
      const run = engine.getRun(started.id);
      return run && run.status !== 'running' ? run : null;
    }, 5000);
    assert.equal(finished.status, 'cancelled');
    assert.equal(finished.stages[0].status, 'cancelled');
    assert.ok(gateway.sessions.some((session) => session.cancelCalls >= 1));
    assert.equal(engine.cancel(started.id).ok, false);
  });

  await test('workflow engine: direct mode failing test marks run failed and rejects apply', async () => {
    const root = makeTempDir();
    fs.writeFileSync(path.join(root, 'fail.js'), "console.log('boom'); process.exit(3);\n", 'utf8');
    const gateway = createScriptedGateway();
    const engine = createWorkflowEngine({ userDataDir: path.join(root, 'userdata'), gateway });
    const started = await startWithPreview(engine, {
      objective: 'Run a failing test',
      cwd: root,
      roles: { planner: 'none', implementer: 'claude', reviewer: 'none' },
      testCommand: 'node fail.js',
      maxFixRounds: 0,
      useWorktree: false
    });
    const finished = await waitFor(() => {
      const run = engine.getRun(started.id);
      return run && run.status !== 'running' ? run : null;
    }, 15000);
    assert.equal(finished.status, 'failed');
    assert.equal(finished.isolation, 'none');
    const testStage = finished.stages.find((stage) => stage.kind === 'test');
    assert.equal(testStage.status, 'failed');
    assert.equal(testStage.exitCode, 3);
    assert.match(testStage.output, /boom/);
    assert.match(finished.error, /exited with code 3/i);
    assert.equal(finished.hasDiff, false);
    const diffInfo = engine.getDiffInfo(started.id);
    assert.equal(diffInfo.available, false);
    assert.equal(diffInfo.direct, true);
    assert.equal(diffInfo.readOnly, true);
    assert.equal(diffInfo.reason, 'EMPTY');
    await assert.rejects(() => engine.apply(started.id), /preflight ticket/i);
    await assert.rejects(
      () => engine.prepareApply(started.id, { windowId: SMOKE_WINDOW }),
      /not eligible/i
    );
    assert.equal(fs.existsSync(path.join(root, 'work.txt')), false);
  });

  await test('workflow engine: direct mode reference diff reports EMPTY / OK and never applies', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    fs.writeFileSync(path.join(repo, 'README.md'), '# Direct\n', 'utf8');
    await gitRun(['init'], repo);
    await gitRun(['config', 'user.email', 'test@example.com'], repo);
    await gitRun(['config', 'user.name', 'CLI Deck Test'], repo);
    await gitRun(['config', 'commit.gpgsign', 'false'], repo);
    await gitRun(['add', '-A'], repo);
    await gitRun(['commit', '-m', 'init'], repo);

    // 1) Zero-change direct run in a git repo: captured reference is complete
    // with zero bytes and no artifact, which must classify as EMPTY.
    const idleEngine = createWorkflowEngine({
      userDataDir: path.join(root, 'userdata-idle'),
      gateway: createScriptedGateway()
    });
    const idle = await startWithPreview(idleEngine, {
      objective: 'No changes',
      cwd: repo,
      roles: { planner: 'none', implementer: 'claude', reviewer: 'none' },
      useWorktree: false
    });
    const idleRun = await waitFor(() => {
      const run = idleEngine.getRun(idle.id);
      return run && run.status !== 'running' ? run : null;
    }, 15000);
    assert.equal(idleRun.status, 'completed', idleRun.error);
    assert.equal(idleRun.isolation, 'none');
    assert.equal(idleRun.hasDiff, false);
    const idleSaved = JSON.parse(
      fs.readFileSync(path.join(root, 'userdata-idle', 'workflows', 'runs', idle.id, 'run.json'), 'utf8')
    );
    assert.equal(idleSaved.extension.directDiff.complete, true);
    assert.equal(idleSaved.extension.directDiff.bytes, 0);
    assert.equal(fs.existsSync(path.join(root, 'userdata-idle', 'workflows', 'runs', idle.id, 'diff.patch')), false);
    const idleDiff = idleEngine.getDiffInfo(idle.id);
    assert.equal(idleDiff.available, false);
    assert.equal(idleDiff.reason, 'EMPTY');
    assert.equal(idleDiff.direct, true);
    assert.equal(idleDiff.reference, true);
    assert.equal(idleDiff.readOnly, true);
    assert.ok(idleDiff.notes.includes('direct_reference'));
    await assert.rejects(
      () => idleEngine.prepareApply(idle.id, { windowId: SMOKE_WINDOW }),
      /not eligible/i
    );

    // 2) Direct run with changes produces a read-only reference diff.
    const changedEngine = createWorkflowEngine({
      userDataDir: path.join(root, 'userdata-changed'),
      gateway: createScriptedGateway({
        handlers: {
          claude: async ({ cwd }) => {
            // Direct mode does not run `git add -N`, so only tracked file
            // modifications are captured in the read-only reference diff.
            fs.appendFileSync(path.join(cwd, 'README.md'), 'direct change\n', 'utf8');
            fs.writeFileSync(path.join(cwd, 'untracked.txt'), 'not captured\n', 'utf8');
            return 'changed';
          }
        }
      })
    });
    const changed = await startWithPreview(changedEngine, {
      objective: 'Change file',
      cwd: repo,
      roles: { planner: 'none', implementer: 'claude', reviewer: 'none' },
      useWorktree: false
    });
    const changedRun = await waitFor(() => {
      const run = changedEngine.getRun(changed.id);
      return run && run.status !== 'running' ? run : null;
    }, 15000);
    assert.equal(changedRun.status, 'completed', changedRun.error);
    assert.equal(changedRun.isolation, 'none');
    assert.equal(changedRun.hasDiff, true);
    assert.ok(fs.existsSync(path.join(repo, 'untracked.txt')));
    const changedDiff = changedEngine.getDiffInfo(changed.id);
    assert.equal(changedDiff.available, true);
    assert.equal(changedDiff.reason, 'OK');
    assert.equal(changedDiff.direct, true);
    assert.equal(changedDiff.reference, true);
    assert.equal(changedDiff.readOnly, true);
    assert.match(changedDiff.text, /direct change/);
    assert.doesNotMatch(changedDiff.text, /untracked\.txt/);
    assert.match(changedDiff.sha256, /^[0-9a-f]{64}$/);
    assert.ok(changedDiff.paths.some((entry) => JSON.stringify(entry).includes('README.md')));
    await assert.rejects(
      () => changedEngine.prepareApply(changed.id, { windowId: SMOKE_WINDOW }),
      /not eligible/i
    );
  });

  await test('workflow engine: rejects invalid inputs and parses verdicts', async () => {
    const root = makeTempDir();
    const gateway = createScriptedGateway();
    const engine = createWorkflowEngine({ userDataDir: path.join(root, 'userdata'), gateway });
    await assert.rejects(() => engine.start({ objective: '', cwd: root, roles: { implementer: 'claude' } }), /Objective/i);
    await assert.rejects(
      () => engine.start({ objective: 'x', cwd: path.join(root, 'missing'), roles: { implementer: 'claude' } }),
      /does not exist/i
    );
    await assert.rejects(
      () => engine.start({ objective: 'x', cwd: root, roles: { implementer: 'none' } }),
      /Implementer/i
    );
    await assert.rejects(
      () => engine.start({ objective: 'x', cwd: root, roles: { implementer: 'bogus' } }),
      /Unknown agent/i
    );
    await assert.rejects(
      () => engine.start({ objective: 'x', cwd: root, roles: { implementer: 'claude' }, useWorktree: true }),
      /requires a Git repository/i
    );
    const directPreview = await engine.inspectWorkspace({ cwd: root, useWorktree: false }, { windowId: SMOKE_WINDOW });
    assert.ok(directPreview.previewId);
    assert.equal(directPreview.useWorktree, false);
    assert.equal(directPreview.canDirect, true);
    assert.equal(directPreview.canWorktree, false);
    await assert.rejects(
      () =>
        engine.start(
          {
            objective: 'x',
            cwd: root,
            roles: { implementer: 'claude' },
            useWorktree: false,
            previewId: directPreview.previewId
          },
          { windowId: SMOKE_WINDOW }
        ),
      /explicitly confirmed/i
    );
    await assert.rejects(
      () =>
        engine.start(
          {
            objective: 'x',
            cwd: root,
            roles: { implementer: 'claude' },
            useWorktree: false,
            directConfirmed: true,
            previewId: directPreview.previewId
          },
          { windowId: 'other-window' }
        ),
      /preview is missing or expired/i
    );
    assert.equal(parseVerdict('discussion VERDICT: FAIL then\nVERDICT: PASS'), 'PASS');
    assert.equal(parseVerdict('no verdict here'), '');
  });

  console.log(`smoke-tests-ok (${passed} tests)`);
}

function reviewCountSafe(run) {
  return run.stages.filter((stage) => stage.kind === 'review').length;
}

function cleanup() {
  for (const dir of tempRoots) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures on Windows file locks
    }
  }
}

runTests()
  .then(() => {
    cleanup();
    process.exit(0);
  })
  .catch((error) => {
    cleanup();
    console.error(error);
    process.exit(1);
  });