'use strict';

// Backend acceptance tests for the workflow engine (A01–A05, B01–B10).
// All git writes happen in temporary directories only. Gateways are scripted;
// no real AI CLI, account or network is used.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const workflowGit = require('../src/main/workflow/git');
const { createWorkflowEngine, parseVerdict } = require('../src/main/workflow/engine');
const { evaluateDecision } = require('../src/main/workflow/decision');
const { WorkflowStore } = require('../src/main/workflow/store');
const { serializeError } = require('../src/main/workflow/error');

const AGENT_IDS = ['claude', 'codex', 'kimi', 'opencode'];
const tempRoots = [];
let passed = 0;

function makeTempDir(prefix = 'cli-deck wf-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

const FILTER = process.env.WORKFLOW_TEST_FILTER || '';

async function test(name, fn) {
  if (FILTER && !name.includes(FILTER)) {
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

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function writeFileRel(root, relative, content) {
  const absolute = path.join(root, ...relative.split('/'));
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, content);
  return absolute;
}

function listWorkspaceFiles(root, options = {}) {
  const result = {};
  const skipGit = options.skipGit !== false;
  const walk = (dir, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (skipGit && rel === '' && entry.name === '.git') {
        continue;
      }
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(absolute, childRel);
      } else if (entry.isFile()) {
        result[childRel] = sha256(fs.readFileSync(absolute));
      } else if (entry.isSymbolicLink()) {
        result[childRel] = `symlink:${fs.readlinkSync(absolute)}`;
      }
    }
  };
  walk(root, '');
  return result;
}

function gitSync(args, cwd, options = {}) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', ...(options.env || {}) }
  });
  return result;
}

function git(args, cwd) {
  const result = gitSync(args, cwd);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed (${result.status}): ${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

function gitTry(args, cwd) {
  return gitSync(args, cwd);
}

function initGitRepo(dir, files = {}) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [relative, content] of Object.entries(files)) {
    writeFileRel(dir, relative, content);
  }
  git(['init', '-q'], dir);
  git(['config', 'user.email', 'test@example.com'], dir);
  git(['config', 'user.name', 'CLI Deck Test'], dir);
  git(['config', 'commit.gpgsign', 'false'], dir);
  git(['config', 'core.autocrlf', 'false'], dir);
  git(['add', '-A'], dir);
  git(['commit', '-q', '-m', 'init'], dir);
  return git(['rev-parse', 'HEAD'], dir).trim();
}

function snapshotRepo(repo) {
  let ref = null;
  const refResult = gitTry(['symbolic-ref', '--short', '-q', 'HEAD'], repo);
  if (refResult.status === 0) {
    ref = refResult.stdout.trim() || null;
  }
  // Semantic index digest: read-only git commands (and git status itself) may
  // refresh stat-cache bytes inside .git/index, so raw file hashing is stable
  // only for entries + staged content.
  let indexBytes = null;
  try {
    const entries = git(['ls-files', '-s', '-z'], repo);
    const cachedDiff = git(['diff', '--cached', '--binary', '--no-ext-diff', '--no-color'], repo);
    indexBytes = sha256(entries + '\0' + cachedDiff);
  } catch {
    indexBytes = null;
  }
  return {
    head: git(['rev-parse', 'HEAD'], repo).trim(),
    ref,
    status: git(['status', '--porcelain=v1', '--untracked-files=all'], repo),
    indexEntries: git(['ls-files', '-s'], repo),
    indexBytes,
    files: listWorkspaceFiles(repo)
  };
}

function addWorktreeCommonConfig(dir) {
  // The user's global git config may enable signing/hooks; temp repos already
  // disable signing. Nothing else is needed.
  return dir;
}

function createScriptedGateway(config = {}) {
  const calls = [];
  const sessions = [];
  const gateway = {
    calls,
    sessions,
    async probeAgents() {
      if (typeof config.probeAgents === 'function') {
        return config.probeAgents();
      }
      if (Array.isArray(config.probeAgents)) {
        return config.probeAgents;
      }
      return AGENT_IDS.map((id) => ({ id, available: true, version: `fake ${id} 1.0.0` }));
    },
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
          const handler = config.handlers && config.handlers[agentId];
          const value = handler
            ? await handler({ agentId, cwd, text, session, calls })
            : config.defaultReply !== undefined
              ? config.defaultReply
              : 'ok';
          const resultObject = typeof value === 'string' ? { text: value } : value || {};
          const finalText = resultObject.text !== undefined ? resultObject.text : '';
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

function createEngine(root, name, gateway, extra = {}) {
  const userDataDir = path.join(root, name || 'userdata');
  return createWorkflowEngine({
    userDataDir,
    gateway: gateway || createScriptedGateway(),
    ...extra
  });
}

function startInput(input) {
  return {
    objective: 'Test objective',
    roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
    maxFixRounds: 0,
    useWorktree: true,
    ...input
  };
}

async function inspectAndStart(engine, rawInput, windowId = 'test-window') {
  const input = startInput(rawInput);
  const inspected = await engine.inspectWorkspace(
    { cwd: input.cwd, useWorktree: input.useWorktree !== false },
    { windowId }
  );
  if (!inspected || !inspected.previewId) {
    const reason = inspected && inspected.reason ? inspected.reason.code || inspected.reason.message : 'no preview';
    throw new Error(`inspectWorkspace did not issue a preview: ${reason}`);
  }
  const next = { ...input, useWorktree: inspected.useWorktree, previewId: inspected.previewId };
  if (!inspected.useWorktree) {
    next.directConfirmed = true;
  }
  return engine.start(next, { windowId });
}

async function waitRun(engine, runId, timeoutMs = 20000) {
  return waitFor(() => {
    const run = engine.getRun(runId);
    return run && run.status !== 'running' ? run : null;
  }, timeoutMs);
}

async function rejectsCode(fn, code, messagePattern) {
  let caught = null;
  try {
    await fn();
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, `expected rejection with code ${code || '(any)'}`);
  if (code) {
    assert.equal(caught.code, code, `expected code ${code}, got ${caught.code}: ${caught.message}`);
  }
  if (messagePattern) {
    assert.match(caught.message, messagePattern);
  }
  return caught;
}

function wrapGit(overrides = {}) {
  const gitObj = Object.create(workflowGit);
  for (const [key, value] of Object.entries(overrides)) {
    gitObj[key] = value;
  }
  return gitObj;
}

function createCountingGit(interceptors = {}) {
  const counts = { applyBytes: 0, applyCheckBytes: 0 };
  const gitObj = Object.create(workflowGit);
  gitObj.applyBytes = async (...args) => {
    counts.applyBytes += 1;
    if (interceptors.applyBytes) {
      return interceptors.applyBytes(...args);
    }
    return workflowGit.applyBytes(...args);
  };
  gitObj.applyCheckBytes = async (...args) => {
    counts.applyCheckBytes += 1;
    if (interceptors.applyCheckBytes) {
      return interceptors.applyCheckBytes(...args);
    }
    return workflowGit.applyCheckBytes(...args);
  };
  return { git: gitObj, counts };
}

function createInstrumentedStore(userDataDir, failurePolicy = {}) {
  const store = new WorkflowStore({ userDataDir });
  const control = {
    failPredicate: null,
    saveStrictCalls: []
  };
  const originalSaveStrict = store.saveStrict.bind(store);
  store.saveStrict = (run) => {
    const state = run && run.extension && run.extension.application ? run.extension.application.state : '';
    control.saveStrictCalls.push(state || '');
    if (control.failPredicate && control.failPredicate(run, state, control)) {
      throw new Error('injected saveStrict failure');
    }
    return originalSaveStrict(run);
  };
  return { store, control };
}

async function setupReadyRun(options = {}) {
  const root = options.root || makeTempDir();
  const repo = path.join(root, 'repo');
  const files = {
    'a.txt': 'line one\nline two\nline three\n',
    'check.js': "process.exit(0);\n",
    ...(options.files || {})
  };
  const head = initGitRepo(repo, files);
  const gateway = options.gateway || createScriptedGateway({
    handlers: {
      codex: async ({ cwd }) => {
        const target = path.join(cwd, 'a.txt');
        fs.writeFileSync(target, 'line one\nline two changed\nline three\n', 'utf8');
        return 'implemented';
      },
      kimi: async () => 'Looks good.\nVERDICT: PASS'
    }
  });
  const userDataDir = path.join(root, options.userDataName || 'userdata');
  const engineOptions = { ...(options.engineOptions || {}) };
  if (options.store) {
    engineOptions.store = options.store;
  }
  if (options.git) {
    engineOptions.git = options.git;
  }
  const engine = createWorkflowEngine({
    userDataDir,
    gateway,
    ...engineOptions
  });
  const started = await inspectAndStart(engine, {
    objective: options.objective || 'Change line two',
    cwd: repo,
    roles: options.roles || { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
    testCommand: options.testCommand !== undefined ? options.testCommand : 'node check.js',
    maxFixRounds: options.maxFixRounds || 0,
    useWorktree: true
  });
  const finished = await waitRun(engine, started.id, options.timeoutMs || 20000);
  return { root, repo, head, gateway, engine, userDataDir, started, finished };
}

function syntheticRun(overrides = {}) {
  const patchHash = 'a'.repeat(64);
  const baseHead = 'b'.repeat(40);
  const patch = {
    sha256: patchHash,
    bytes: 120,
    complete: true,
    baseHead,
    paths: [{ status: 'M', code: 'M', oldPath: 'a.txt', newPath: 'a.txt' }],
    stats: { files: 1, adds: 1, dels: 1 },
    artifact: 'diff.patch'
  };
  const base = {
    id: 'run-synthetic',
    objective: 'Synthetic',
    status: 'completed',
    isolation: 'worktree',
    extension: {
      schemaVersion: 2,
      checks: { review: 'required', test: 'required' },
      source: {
        root: '/tmp/repo',
        relativeCwd: '',
        head: baseHead,
        ref: 'main',
        worktreeRoot: '/tmp/wt'
      },
      patch: { ...patch },
      revision: 3
    },
    stages: [
      { id: 's1', kind: 'implement', agent: 'codex', status: 'completed' },
      {
        id: 's2',
        kind: 'review',
        agent: 'kimi',
        status: 'completed',
        verdict: 'PASS',
        checkedPatchHash: patchHash,
        inputTruncated: false
      },
      {
        id: 's3',
        kind: 'test',
        agent: 'shell',
        status: 'completed',
        exitCode: 0,
        signal: null,
        timedOut: false,
        spawnError: '',
        checkedPatchHash: patchHash
      }
    ]
  };
  const merged = {
    ...base,
    ...overrides,
    extension: {
      ...base.extension,
      ...(overrides.extension || {})
    }
  };
  if (overrides.extension && overrides.extension.patch) {
    merged.extension.patch = { ...patch, ...overrides.extension.patch };
  }
  return merged;
}

async function runTests() {
  // ---------------------------------------------------------------------------
  // A01 · isolation preview, dirty repo, subdirectory with spaces + Chinese
  // ---------------------------------------------------------------------------
  await test('A01: worktree isolation from a dirty repo subdirectory (spaces + Chinese)', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo 仓库');
    const sub = 'sub dir 中文';
    const head = initGitRepo(repo, {
      'README.md': '# Repo\n',
      [`${sub}/expected.txt`]: 'original\n',
      [`${sub}/check.js`]:
        "const fs=require('fs'); if(fs.readFileSync('expected.txt','utf8')!=='created in subdir\\n') process.exit(9); console.log('cwd='+process.cwd());\n"
    });
    // Uncommitted content: staged modification, unstaged modification and untracked file.
    fs.writeFileSync(path.join(repo, 'README.md'), '# Repo changed staged\n', 'utf8');
    git(['add', 'README.md'], repo);
    fs.writeFileSync(path.join(repo, 'README.md'), '# Repo changed staged + unstaged\n', 'utf8');
    fs.writeFileSync(path.join(repo, `${sub}`, 'expected.txt'), 'dirty local change\n', 'utf8');
    fs.writeFileSync(path.join(repo, 'dirty-untracked.txt'), 'untracked\n', 'utf8');
    const before = snapshotRepo(repo);

    const gateway = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.writeFileSync(path.join(cwd, 'expected.txt'), 'created in subdir\n', 'utf8');
          return 'done';
        }
      }
    });
    const engine = createEngine(root, 'userdata', gateway);
    const preview = await engine.inspectWorkspace({ cwd: path.join(repo, sub), useWorktree: true }, { windowId: 'w1' });
    assert.equal(preview.ok !== false, true);
    assert.ok(preview.previewId);
    assert.equal(preview.cwd.toLowerCase(), path.join(workflowGit.realPath(repo), sub).toLowerCase());
    assert.equal(preview.root.toLowerCase(), workflowGit.realPath(repo).toLowerCase());
    assert.equal(preview.relativeCwd, sub);
    assert.equal(preview.head, head);
    assert.equal(preview.shortHead, head.slice(0, 7));
    assert.ok(preview.ref && preview.ref.length > 0);
    assert.equal(preview.isGit, true);
    assert.equal(preview.dirty, true);
    assert.ok(preview.changedCount >= 3);
    assert.equal(preview.canWorktree, true);
    assert.equal(preview.canDirect, true);
    assert.equal(preview.requestedUseWorktree, true);
    assert.equal(preview.useWorktree, true);

    const started = await engine.start(
      {
        objective: 'Create expected.txt in subdir',
        cwd: path.join(repo, sub),
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        testCommand: 'node check.js',
        maxFixRounds: 0,
        useWorktree: true,
        previewId: preview.previewId
      },
      { windowId: 'w1' }
    );
    const finished = await waitRun(engine, started.id);
    assert.equal(finished.status, 'completed', finished.error);
    assert.equal(finished.isolation, 'worktree');
    assert.ok(finished.worktreePath);
    assert.notEqual(finished.worktreePath.toLowerCase(), workflowGit.realPath(repo).toLowerCase());
    assert.equal(finished.branch, `cli-deck/${started.id}`);
    assert.ok(finished.workspaceDir.toLowerCase().endsWith(sub.toLowerCase()));

    // Implementer and test command ran in the selected subdirectory of the worktree.
    const expectedCwd = path.join(finished.worktreePath, ...sub.split('/'));
    const openCall = gateway.calls.find((call) => call.type === 'open' && call.agentId === 'codex');
    assert.equal(openCall.cwd.toLowerCase(), expectedCwd.toLowerCase());
    const promptCall = gateway.calls.find((call) => call.type === 'prompt' && call.agentId === 'codex');
    assert.equal(promptCall.cwd.toLowerCase(), expectedCwd.toLowerCase());
    assert.match(promptCall.text, /expected\.txt/);
    const testStage = finished.stages.find((stage) => stage.kind === 'test');
    assert.equal(testStage.status, 'completed');
    assert.equal(testStage.exitCode, 0);
    assert.match(testStage.output, /cwd=/i);
    assert.ok(testStage.output.toLowerCase().includes(sub.toLowerCase()));

    // The new worktree does not see original uncommitted content.
    assert.equal(fs.readFileSync(path.join(finished.worktreePath, 'README.md'), 'utf8'), '# Repo\n');
    assert.equal(fs.existsSync(path.join(finished.worktreePath, 'dirty-untracked.txt')), false);
    assert.equal(fs.readFileSync(path.join(expectedCwd, 'expected.txt'), 'utf8'), 'created in subdir\n');

    // Diff is captured relative to the worktree root.
    assert.equal(finished.hasDiff, true);
    const diffInfo = engine.getDiffInfo(started.id);
    assert.equal(diffInfo.available, true);
    assert.equal(diffInfo.reason, 'OK');
    assert.equal(diffInfo.readOnly, false);
    assert.match(diffInfo.text, /expected\.txt/);
    assert.ok(diffInfo.paths.some((entry) => String(entry.newPath || entry).includes(sub)));

    // Original files, index and HEAD are untouched.
    const after = snapshotRepo(repo);
    assert.deepEqual(after, before);
    assert.equal(git(['rev-parse', 'HEAD'], repo).trim(), head);
  });

  // ---------------------------------------------------------------------------
  // A02 · isolation blockers: non-git, probe error, no HEAD, create failure
  // ---------------------------------------------------------------------------
  await test('A02: non-git directory refuses isolation with zero sessions and zero test processes', async () => {
    const root = makeTempDir();
    const dir = path.join(root, 'plain');
    fs.mkdirSync(dir, { recursive: true });
    writeFileRel(dir, 'sentinel.txt', 'do not touch\n');
    const sentinelBefore = sha256(fs.readFileSync(path.join(dir, 'sentinel.txt')));
    const gateway = createScriptedGateway();
    const engine = createEngine(root, 'userdata', gateway);

    const inspected = await engine.inspectWorkspace({ cwd: dir, useWorktree: true }, { windowId: 'w' });
    assert.equal(inspected.previewId, null);
    assert.equal(inspected.canWorktree, false);
    assert.equal(inspected.canDirect, true);
    assert.equal(inspected.isGit, false);
    assert.equal(inspected.reason.code, 'NOT_GIT');

    const err = await rejectsCode(
      () =>
        engine.start(
          {
            objective: 'Try isolation',
            cwd: dir,
            roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
            testCommand: "node -e \"require('fs').writeFileSync('test-ran.txt','x')\"",
            maxFixRounds: 0,
            useWorktree: true
          },
          { windowId: 'w' }
        ),
      'NOT_GIT',
      /Git repository/i
    );
    assert.ok(err);
    assert.equal(gateway.calls.length, 0);
    assert.equal(engine.getState().runs.length, 0);
    assert.equal(fs.existsSync(path.join(dir, 'test-ran.txt')), false);
    assert.equal(sha256(fs.readFileSync(path.join(dir, 'sentinel.txt'))), sentinelBefore);
  });

  await test('A02: git probe throwing is distinguished from non-git', async () => {
    const root = makeTempDir();
    const dir = path.join(root, 'plain');
    fs.mkdirSync(dir, { recursive: true });
    writeFileRel(dir, 'sentinel.txt', 'do not touch\n');
    const gateway = createScriptedGateway();
    const throwingGit = wrapGit({
      probeWorkspace: async () => {
        throw new Error('probe exploded');
      }
    });
    const engine = createEngine(root, 'userdata', gateway, { git: throwingGit });
    const inspected = await engine.inspectWorkspace({ cwd: dir, useWorktree: true }, { windowId: 'w' });
    assert.equal(inspected.previewId, null);
    assert.equal(inspected.reason.code, 'GIT_PROBE_FAILED');
    assert.match(inspected.reason.message, /Unable to inspect/i);
    const err = await rejectsCode(
      () =>
        engine.start(
          {
            objective: 'Try isolation',
            cwd: dir,
            roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
            testCommand: "node -e \"require('fs').writeFileSync('test-ran.txt','x')\"",
            maxFixRounds: 0,
            useWorktree: true
          },
          { windowId: 'w' }
        ),
      'GIT_PROBE_FAILED'
    );
    assert.ok(err);
    assert.equal(gateway.calls.length, 0);
    assert.equal(fs.existsSync(path.join(dir, 'test-ran.txt')), false);
    assert.equal(fs.readFileSync(path.join(dir, 'sentinel.txt'), 'utf8'), 'do not touch\n');
  });

  await test('A02: repository without HEAD refuses isolation with NO_HEAD', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'empty-repo');
    fs.mkdirSync(repo, { recursive: true });
    git(['init', '-q'], repo);
    writeFileRel(repo, 'sentinel.txt', 'untouched\n');
    const gateway = createScriptedGateway();
    const engine = createEngine(root, 'userdata', gateway);

    const inspected = await engine.inspectWorkspace({ cwd: repo, useWorktree: true }, { windowId: 'w' });
    assert.equal(inspected.previewId, null);
    assert.equal(inspected.isGit, true);
    assert.equal(inspected.canWorktree, false);
    assert.equal(inspected.reason.code, 'NO_HEAD');

    await rejectsCode(
      () =>
        engine.start(
          {
            objective: 'x',
            cwd: repo,
            roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
            testCommand: "node -e \"require('fs').writeFileSync('test-ran.txt','x')\"",
            useWorktree: true
          },
          { windowId: 'w' }
        ),
      'NO_HEAD'
    );
    assert.equal(gateway.calls.length, 0);
    assert.equal(fs.existsSync(path.join(repo, 'test-ran.txt')), false);
    assert.equal(fs.readFileSync(path.join(repo, 'sentinel.txt'), 'utf8'), 'untouched\n');
  });

  await test('A02: worktree creation failure fails the run without dispatching agents or tests', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'README.md': '# Repo\n',
      'sentinel.txt': 'original\n'
    });
    const gateway = createScriptedGateway();
    const failingGit = wrapGit({
      createWorktree: async () => {
        const error = new Error('simulated git worktree add failure');
        error.code = 'ISOLATION_FAILED';
        error.detail = 'simulated detail';
        throw error;
      }
    });
    const engine = createEngine(root, 'userdata', gateway, { git: failingGit });
    const started = await inspectAndStart(engine, {
      objective: 'Create file',
      cwd: repo,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: "node -e \"require('fs').writeFileSync('test-ran.txt','x')\"",
      maxFixRounds: 0,
      useWorktree: true
    });
    const finished = await waitRun(engine, started.id);
    assert.equal(finished.status, 'failed');
    assert.match(finished.error, /Failed to create the isolated worktree/i);
    assert.equal(finished.extension.failure.code, 'ISOLATION_FAILED');
    assert.ok(finished.worktreePath);
    assert.ok(fs.existsSync(finished.worktreePath) === false);
    assert.equal(gateway.calls.length, 0);
    assert.equal(gateway.sessions.length, 0);
    assert.equal(fs.existsSync(path.join(repo, 'test-ran.txt')), false);
    assert.equal(fs.readFileSync(path.join(repo, 'sentinel.txt'), 'utf8'), 'original\n');
    assert.equal(finished.stages.length, 0);
    await rejectsCode(
      () => engine.prepareApply(started.id, { windowId: 'w' }),
      'NOT_ELIGIBLE'
    );
  });

  // ---------------------------------------------------------------------------
  // A03 · explicit direct mode, failing test, index untouched
  // ---------------------------------------------------------------------------
  await test('A03: non-git direct mode requires confirmation and never gains an apply entry', async () => {
    const root = makeTempDir();
    const dir = path.join(root, 'plain direct');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'fail.js'), "console.log('boom-direct'); process.exit(3);\n", 'utf8');
    const gateway = createScriptedGateway();
    const engine = createEngine(root, 'userdata', gateway);

    const inspected = await engine.inspectWorkspace({ cwd: dir, useWorktree: false }, { windowId: 'w' });
    assert.ok(inspected.previewId);
    assert.equal(inspected.useWorktree, false);
    assert.equal(inspected.canDirect, true);
    assert.equal(inspected.canWorktree, false);
    assert.equal(inspected.reason, null);
    assert.equal(inspected.probeReason && inspected.probeReason.code, 'NOT_GIT');

    // First without confirmation.
    await rejectsCode(
      () =>
        engine.start(
          {
            objective: 'Run failing test directly',
            cwd: dir,
            roles: { planner: 'none', implementer: 'claude', reviewer: 'none' },
            testCommand: 'node fail.js',
            maxFixRounds: 0,
            useWorktree: false,
            previewId: inspected.previewId
          },
          { windowId: 'w' }
        ),
      'DIRECT_CONFIRM_REQUIRED',
      /explicitly confirmed/i
    );
    assert.equal(gateway.calls.length, 0);
    assert.equal(engine.getState().runs.length, 0);

    // Same preview can still be submitted with explicit confirmation.
    const started = await engine.start(
      {
        objective: 'Run failing test directly',
        cwd: dir,
        roles: { planner: 'none', implementer: 'claude', reviewer: 'none' },
        testCommand: 'node fail.js',
        maxFixRounds: 0,
        useWorktree: false,
        directConfirmed: true,
        previewId: inspected.previewId
      },
      { windowId: 'w' }
    );
    const finished = await waitRun(engine, started.id);
    assert.equal(finished.status, 'failed');
    assert.equal(finished.isolation, 'none');
    assert.match(finished.error, /exited with code 3/i);
    const testStage = finished.stages.find((stage) => stage.kind === 'test');
    assert.equal(testStage.status, 'failed');
    assert.equal(testStage.exitCode, 3);
    assert.match(testStage.output, /boom-direct/);
    assert.ok(fs.existsSync(path.join(root, 'userdata', 'workflows', 'runs', started.id, 'test.log')));
    assert.equal(finished.hasDiff, false);
    const diffInfo = engine.getDiffInfo(started.id);
    assert.equal(diffInfo.available, false);
    assert.equal(diffInfo.reason, 'EMPTY');
    assert.equal(diffInfo.direct, true);
    assert.equal(diffInfo.readOnly, true);
    await rejectsCode(() => engine.apply(started.id), 'TICKET_INVALID');
    await rejectsCode(() => engine.prepareApply(started.id, { windowId: 'w' }), 'NOT_ELIGIBLE');
  });

  await test('A03: direct mode in a Git worktree produces a read-only reference diff without changing the index', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'README.md': '# Original\n',
      'keep.txt': 'keep\n'
    });
    const before = snapshotRepo(repo);
    const gitImpl = wrapGit();
    const gateway = createScriptedGateway({
      handlers: {
        claude: async ({ cwd }) => {
          fs.appendFileSync(path.join(cwd, 'README.md'), 'direct agent edit\n', 'utf8');
          fs.writeFileSync(path.join(cwd, 'agent-new.txt'), 'new untracked\n', 'utf8');
          return 'edited';
        }
      }
    });
    const engine = createEngine(root, 'userdata', gateway, { git: gitImpl });
    const started = await inspectAndStart(engine, {
      objective: 'Edit directly',
      cwd: repo,
      roles: { planner: 'none', implementer: 'claude', reviewer: 'none' },
      maxFixRounds: 0,
      useWorktree: false
    });
    const finished = await waitRun(engine, started.id);
    assert.equal(finished.status, 'completed', finished.error);
    assert.equal(finished.isolation, 'none');
    assert.equal(finished.hasDiff, true);
    assert.match(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), /direct agent edit/);
    assert.ok(fs.existsSync(path.join(repo, 'agent-new.txt')));

    const after = snapshotRepo(repo);
    // Index entries and index file bytes are untouched; the new file stays untracked.
    assert.equal(after.indexEntries, before.indexEntries);
    assert.equal(after.indexBytes, before.indexBytes);
    assert.match(git(['status', '--porcelain=v1'], repo), /\?\? agent-new\.txt/);

    const diffInfo = engine.getDiffInfo(started.id);
    assert.equal(diffInfo.available, true);
    assert.equal(diffInfo.reason, 'OK');
    assert.equal(diffInfo.direct, true);
    assert.equal(diffInfo.reference, true);
    assert.equal(diffInfo.readOnly, true);
    assert.match(diffInfo.text, /README\.md/);
    assert.match(diffInfo.text, /direct agent edit/);
    assert.doesNotMatch(diffInfo.text, /agent-new\.txt/);
    assert.ok(diffInfo.notes.includes('direct_reference'));
    await rejectsCode(() => engine.prepareApply(started.id, { windowId: 'w' }), 'NOT_ELIGIBLE');
    await rejectsCode(() => engine.apply(started.id), 'TICKET_INVALID');
    assert.equal(finished.decision.kind, 'blocked');
  });

  // ---------------------------------------------------------------------------
  // A04 · preview freshness, stale responses, duplicate submit, restart replay
  // ---------------------------------------------------------------------------
  await test('A04: preview rejects stale cwd, changed HEAD, duplicate submit and restart replay', async () => {
    const root = makeTempDir();
    const repoA = path.join(root, 'repo-a');
    const repoB = path.join(root, 'repo-b');
    initGitRepo(repoA, { 'a.txt': 'a\n' });
    initGitRepo(repoB, { 'b.txt': 'b\n' });
    const gateway = createScriptedGateway();
    const engine = createEngine(root, 'userdata', gateway);

    // Directory A preview cannot be used with directory B.
    const inspectA = await engine.inspectWorkspace({ cwd: repoA, useWorktree: true }, { windowId: 'w' });
    const inspectB = await engine.inspectWorkspace({ cwd: repoB, useWorktree: true }, { windowId: 'w' });
    assert.ok(inspectA.previewId && inspectB.previewId);
    assert.equal(inspectB.root.toLowerCase(), workflowGit.realPath(repoB).toLowerCase());
    assert.notEqual(inspectA.root.toLowerCase(), inspectB.root.toLowerCase());
    await rejectsCode(
      () =>
        engine.start(
          {
            objective: 'Mismatch',
            cwd: repoB,
            roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
            useWorktree: true,
            previewId: inspectA.previewId
          },
          { windowId: 'w' }
        ),
      'PREVIEW_STALE',
      /directory changed/i
    );
    assert.equal(gateway.calls.length, 0);

    // Duplicate submit of the same preview starts at most one run.
    const inputSame = {
      objective: 'Only once',
      cwd: repoB,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      useWorktree: true,
      previewId: inspectB.previewId
    };
    const results = await Promise.allSettled([
      engine.start(inputSame, { windowId: 'w' }),
      engine.start(inputSame, { windowId: 'w' })
    ]);
    const fulfilled = results.filter((entry) => entry.status === 'fulfilled');
    const rejected = results.filter((entry) => entry.status === 'rejected');
    assert.equal(fulfilled.length, 1, JSON.stringify(results.map((r) => r.status === 'fulfilled' ? 'ok' : String(r.reason && r.reason.code))));
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.code, 'PREVIEW_STALE');
    const onlyRun = fulfilled[0].value;
    await waitRun(engine, onlyRun.id);
    assert.equal(engine.getState().runs.length, 1);

    const callsBeforeStale = gateway.calls.length;
    // Preview invalidated when HEAD moves after inspection.
    const inspectStale = await engine.inspectWorkspace({ cwd: repoA, useWorktree: true }, { windowId: 'w' });
    fs.writeFileSync(path.join(repoA, 'second.txt'), 'second\n', 'utf8');
    git(['add', '-A'], repoA);
    git(['commit', '-q', '-m', 'second'], repoA);
    await rejectsCode(
      () =>
        engine.start(
          {
            objective: 'Stale HEAD',
            cwd: repoA,
            roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
            useWorktree: true,
            previewId: inspectStale.previewId
          },
          { windowId: 'w' }
        ),
      'PREVIEW_STALE',
      /changed|Inspect again/i
    );
    assert.equal(gateway.calls.length, callsBeforeStale);

    // Preview invalidated when switching branches even at the same commit.
    const inspectBranch = await engine.inspectWorkspace({ cwd: repoA, useWorktree: true }, { windowId: 'w' });
    git(['checkout', '-q', '-b', 'other-branch'], repoA);
    await rejectsCode(
      () =>
        engine.start(
          {
            objective: 'Stale branch',
            cwd: repoA,
            roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
            useWorktree: true,
            previewId: inspectBranch.previewId
          },
          { windowId: 'w' }
        ),
      'PREVIEW_STALE'
    );

    // Replay after restart: in-memory previews do not survive.
    git(['checkout', '-q', '-'], repoA);
    const inspectRestart = await engine.inspectWorkspace({ cwd: repoA, useWorktree: true }, { windowId: 'w' });
    const restarted = createEngine(root, 'userdata', createScriptedGateway());
    await rejectsCode(
      () =>
        restarted.start(
          {
            objective: 'Replay after restart',
            cwd: repoA,
            roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
            useWorktree: true,
            previewId: inspectRestart.previewId
          },
          { windowId: 'w' }
        ),
      'PREVIEW_STALE'
    );

    // Direct mode must be confirmed again after HEAD changes.
    const inspectDirect = await engine.inspectWorkspace({ cwd: repoA, useWorktree: false }, { windowId: 'w' });
    fs.writeFileSync(path.join(repoA, 'third.txt'), 'third\n', 'utf8');
    git(['add', '-A'], repoA);
    git(['commit', '-q', '-m', 'third'], repoA);
    await rejectsCode(
      () =>
        engine.start(
          {
            objective: 'Direct stale',
            cwd: repoA,
            roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
            useWorktree: false,
            directConfirmed: true,
            previewId: inspectDirect.previewId
          },
          { windowId: 'w' }
        ),
      'PREVIEW_STALE'
    );
  });

  await test('A04: preview TTL expires using the injected clock', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, { 'a.txt': 'a\n' });
    let now = 1_000_000;
    const engine = createEngine(root, 'userdata', createScriptedGateway(), {
      clock: () => now,
      previewTtlMs: 500
    });
    const inspected = await engine.inspectWorkspace({ cwd: repo, useWorktree: true }, { windowId: 'w' });
    assert.equal(inspected.previewTtlMs, 500);
    assert.equal(inspected.previewExpiresAt, now + 500);
    now += 501;
    await rejectsCode(
      () =>
        engine.start(
          {
            objective: 'Expired',
            cwd: repo,
            roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
            useWorktree: true,
            previewId: inspected.previewId
          },
          { windowId: 'w' }
        ),
      'PREVIEW_STALE',
      /expired|Inspect again/i
    );
  });

  // ---------------------------------------------------------------------------
  // A05 · subdirectory only in untracked files, verification failure, cancel during prepare, unavailable agents
  // ---------------------------------------------------------------------------
  await test('A05: subdirectory existing only in untracked files fails isolation without falling back', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, { 'README.md': '# Repo\n' });
    fs.mkdirSync(path.join(repo, 'new dir'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'new dir', 'local.txt'), 'local only\n', 'utf8');
    const gateway = createScriptedGateway();
    const engine = createEngine(root, 'userdata', gateway);
    const inspected = await engine.inspectWorkspace({ cwd: path.join(repo, 'new dir'), useWorktree: true }, { windowId: 'w' });
    assert.ok(inspected.previewId);
    assert.equal(inspected.relativeCwd, 'new dir');
    const started = await engine.start(
      {
        objective: 'Untracked subdir',
        cwd: path.join(repo, 'new dir'),
        roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
        testCommand: "node -e \"require('fs').writeFileSync('test-ran.txt','x')\"",
        maxFixRounds: 0,
        useWorktree: true,
        previewId: inspected.previewId
      },
      { windowId: 'w' }
    );
    const finished = await waitRun(engine, started.id);
    assert.equal(finished.status, 'failed');
    assert.match(finished.error, /Subdirectory "new dir" does not exist in the new worktree/i);
    assert.equal(finished.isolation, 'worktree');
    assert.equal(finished.stages.length, 0);
    assert.equal(gateway.calls.length, 0);
    assert.equal(fs.existsSync(path.join(repo, 'new dir', 'test-ran.txt')), false);
    assert.equal(fs.readFileSync(path.join(repo, 'new dir', 'local.txt'), 'utf8'), 'local only\n');
    assert.equal(fs.existsSync(path.join(repo, 'test-ran.txt')), false);
  });

  await test('A05: worktree path escape detected by verification stops the run', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, { 'sub/x.txt': 'x\n' });
    const gateway = createScriptedGateway();
    const escapingGit = wrapGit({
      verifyWorktree: async () => ({
        ok: false,
        error: { code: 'ISOLATION_FAILED', detail: 'Subdirectory resolves outside the worktree.' }
      })
    });
    const engine = createEngine(root, 'userdata', gateway, { git: escapingGit });
    const started = await inspectAndStart(engine, {
      objective: 'Escape',
      cwd: path.join(repo, 'sub'),
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      useWorktree: true
    });
    const finished = await waitRun(engine, started.id);
    assert.equal(finished.status, 'failed');
    assert.match(finished.error, /resolves outside the worktree/i);
    assert.equal(gateway.calls.length, 0);
    assert.equal(finished.stages.length, 0);
  });

  await test('A05: cancelling during workspace preparation stops further dispatch', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'README.md': '# Repo\n',
      'check.js': "require('fs').writeFileSync('test-ran.txt','x');\n"
    });
    const gateway = createScriptedGateway();
    let releaseCreate;
    const createGate = new Promise((resolve) => {
      releaseCreate = resolve;
    });
    let enteredResolve;
    const entered = new Promise((resolve) => {
      enteredResolve = resolve;
    });
    const slowGit = wrapGit({
      createWorktree: async (...args) => {
        const result = await workflowGit.createWorktree(...args);
        enteredResolve();
        await createGate;
        return result;
      }
    });
    const engine = createEngine(root, 'userdata', gateway, { git: slowGit });
    const started = await inspectAndStart(engine, {
      objective: 'Slow prepare',
      cwd: repo,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: 'node check.js',
      useWorktree: true
    });
    await entered;
    const cancelResult = engine.cancel(started.id);
    assert.equal(cancelResult.ok, true);
    const during = engine.getRun(started.id);
    assert.equal(during.status, 'running');
    assert.equal(during.stopRequested, true);
    releaseCreate();
    const finished = await waitRun(engine, started.id);
    assert.equal(finished.status, 'cancelled');
    assert.equal(finished.error, '');
    assert.equal(finished.stages.length, 0);
    assert.equal(gateway.calls.length, 0);
    assert.equal(fs.existsSync(path.join(repo, 'test-ran.txt')), false);
    if (finished.worktreePath && fs.existsSync(finished.worktreePath)) {
      assert.equal(fs.existsSync(path.join(finished.worktreePath, 'test-ran.txt')), false);
    }
  });

  await test('A05: unavailable and failing agent probes block start with reasons', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, { 'README.md': '# Repo\n' });

    for (const probe of [
      async () =>
        AGENT_IDS.map((id) =>
          id === 'codex'
            ? { id, available: false, error: 'codex is not installed' }
            : { id, available: true, version: '1.0' }
        ),
      async () => {
        throw new Error('probe crash');
      }
    ]) {
      const gateway = createScriptedGateway({ probeAgents: probe });
      const engine = createEngine(root, `userdata-${Math.random().toString(36).slice(2, 8)}`, gateway);
      const inspected = await engine.inspectWorkspace({ cwd: repo, useWorktree: true }, { windowId: 'w' });
      const error = await rejectsCode(
        () =>
          engine.start(
            {
              objective: 'Unavailable agent',
              cwd: repo,
              roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
              useWorktree: true,
              previewId: inspected.previewId
            },
            { windowId: 'w' }
          ),
        'AGENT_UNAVAILABLE'
      );
      assert.ok(Array.isArray(error.params.agents));
      assert.equal(error.params.agents[0].role, 'implementer');
      assert.equal(error.params.agents[0].agent, 'codex');
      assert.ok(error.params.agents[0].error || /probe crash/i.test(error.detail || ''));
      assert.equal(gateway.calls.length, 0);
      assert.equal(engine.getState().runs.length, 0);
      // The preview was not consumed by a rejected start; retrying with a
      // changed role can proceed after the probe is fixed.
      if (typeof probe === 'function') {
        gateway.probeAgents = async () => AGENT_IDS.map((id) => ({ id, available: true, version: '1.0' }));
        const retried = await engine.start(
          {
            objective: 'Retry with available role',
            cwd: repo,
            roles: { planner: 'none', implementer: 'claude', reviewer: 'none' },
            useWorktree: true,
            previewId: inspected.previewId
          },
          { windowId: 'w' }
        );
        const finished = await waitRun(engine, retried.id);
        assert.equal(finished.status, 'completed', finished.error);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // B01 · full review/fix flow, preflight, cancelled ticket, apply, restart
  // ---------------------------------------------------------------------------
  await test('B01: review/fix flow -> preflight -> cancel -> re-preflight -> apply -> restart', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    const head = initGitRepo(repo, {
      'README.md': '# Test repo\n',
      'staged.txt': 'staged base\n',
      'check.js':
        "const fs=require('fs'); if(!fs.existsSync('hello.txt')) process.exit(1); if(!fs.readFileSync('hello.txt','utf8').includes('fixed')) process.exit(1); console.log('tests passed');\n"
    });
    // Unrelated local state that must survive apply.
    fs.writeFileSync(path.join(repo, 'staged.txt'), 'staged local change\n', 'utf8');
    git(['add', 'staged.txt'], repo);
    fs.appendFileSync(path.join(repo, 'README.md'), 'unstaged local edit\n', 'utf8');
    fs.writeFileSync(path.join(repo, 'notes.tmp'), 'untracked local note\n', 'utf8');

    let reviewCount = 0;
    const gateway = createScriptedGateway({
      handlers: {
        claude: async () => '# Plan\nCreate hello.txt',
        codex: async ({ cwd, text }) => {
          const file = path.join(cwd, 'hello.txt');
          if (text.includes('Reviewer feedback')) {
            fs.appendFileSync(file, 'fixed\n', 'utf8');
            return 'Fixed review feedback.';
          }
          fs.writeFileSync(file, 'hello\n', 'utf8');
          return 'Implemented hello.txt.';
        },
        kimi: async () => {
          reviewCount += 1;
          return reviewCount === 1 ? 'Issue: include fixed.\nVERDICT: FAIL' : 'Looks good.\nVERDICT: PASS';
        }
      }
    });
    const counting = createCountingGit();
    const userDataDir = path.join(root, 'userdata');
    const engine = createWorkflowEngine({ userDataDir, gateway, git: counting.git });
    const started = await inspectAndStart(engine, {
      objective: 'Create hello.txt',
      cwd: repo,
      roles: { planner: 'claude', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 1,
      useWorktree: true
    });
    const finished = await waitRun(engine, started.id, 20000);
    assert.equal(finished.status, 'completed', finished.error);
    assert.deepEqual(finished.stages.map((stage) => stage.kind), ['plan', 'implement', 'review', 'fix', 'review', 'test']);
    assert.equal(finished.stages.filter((stage) => stage.kind === 'review')[0].verdict, 'FAIL');
    assert.equal(finished.stages.filter((stage) => stage.kind === 'review')[1].verdict, 'PASS');
    assert.equal(reviewCount, 2);
    assert.equal(finished.decision.kind, 'ready');
    assert.equal(finished.hasDiff, true);

    const beforeApply = snapshotRepo(repo);
    const commitsBefore = git(['rev-list', '--count', 'HEAD'], repo).trim();

    // Preflight: no writes, detailed report.
    const prepared1 = await engine.prepareApply(started.id, { windowId: 'win-a' });
    assert.equal(prepared1.ok, true);
    assert.ok(prepared1.ticket);
    assert.deepEqual(prepared1.requiredAcks, []);
    assert.equal(prepared1.report.runId, started.id);
    assert.equal(prepared1.report.decisionKind, 'ready');
    assert.equal(prepared1.report.source.root.toLowerCase(), workflowGit.realPath(repo).toLowerCase());
    assert.ok(prepared1.report.source.worktreeRoot);
    assert.equal(prepared1.report.target.root.toLowerCase(), workflowGit.realPath(repo).toLowerCase());
    assert.equal(prepared1.report.target.head, head);
    assert.equal(prepared1.report.target.shortHead, head.slice(0, 7));
    assert.equal(prepared1.report.target.headChanged, false);
    assert.equal(prepared1.report.patch.sha256.length, 64);
    assert.ok(prepared1.report.patch.bytes > 0);
    assert.ok(prepared1.report.patch.paths.includes('hello.txt'));
    assert.equal(prepared1.report.check.ok, true);
    assert.ok(prepared1.report.dirty.stagedCount >= 1);
    assert.ok(prepared1.report.dirty.unstagedCount >= 1);
    assert.ok(prepared1.report.dirty.untrackedCount >= 1);
    assert.equal(counting.counts.applyBytes, 0);
    assert.deepEqual(snapshotRepo(repo), beforeApply);

    // "Cancel" the first preflight (a new preflight supersedes it), then old ticket is rejected.
    const prepared2 = await engine.prepareApply(started.id, { windowId: 'win-a' });
    assert.notEqual(prepared2.ticket, prepared1.ticket);
    assert.deepEqual(snapshotRepo(repo), beforeApply);
    await rejectsCode(
      () => engine.apply(started.id, { ticket: prepared1.ticket, acknowledged: [] }, { windowId: 'win-a' }),
      'TICKET_INVALID'
    );
    assert.equal(counting.counts.applyBytes, 0);
    assert.deepEqual(snapshotRepo(repo), beforeApply);

    // Confirm with the fresh ticket.
    const applied = await engine.apply(
      started.id,
      { ticket: prepared2.ticket, acknowledged: [] },
      { windowId: 'win-a' }
    );
    assert.equal(applied.ok, true);
    assert.ok(applied.appliedAt > 0);
    assert.equal(applied.target.root.toLowerCase(), workflowGit.realPath(repo).toLowerCase());
    assert.equal(applied.target.head, head);
    assert.equal(applied.run.appliedAt, applied.appliedAt);
    assert.equal(applied.run.decision.kind, 'applied');
    assert.equal(counting.counts.applyBytes, 1);
    assert.ok(counting.counts.applyCheckBytes >= 2);

    // Only the confirmed change landed; unrelated state and index are intact.
    assert.equal(fs.readFileSync(path.join(repo, 'hello.txt'), 'utf8'), 'hello\nfixed\n');
    assert.equal(fs.readFileSync(path.join(repo, 'staged.txt'), 'utf8'), 'staged local change\n');
    assert.match(fs.readFileSync(path.join(repo, 'README.md'), 'utf8'), /unstaged local edit/);
    assert.equal(fs.readFileSync(path.join(repo, 'notes.tmp'), 'utf8'), 'untracked local note\n');
    assert.equal(git(['rev-parse', 'HEAD'], repo).trim(), head);
    assert.equal(git(['rev-list', '--count', 'HEAD'], repo).trim(), commitsBefore);
    const afterApply = snapshotRepo(repo);
    assert.equal(afterApply.indexEntries, beforeApply.indexEntries);
    assert.ok(afterApply.status.includes('M  staged.txt'));
    assert.ok(afterApply.status.includes(' M README.md'));
    assert.ok(afterApply.status.includes('?? notes.tmp'));
    assert.equal(afterApply.files['hello.txt'], sha256('hello\nfixed\n'));

    // Persisted apply records.
    const runDir = path.join(userDataDir, 'workflows', 'runs', started.id);
    const savedRun = JSON.parse(fs.readFileSync(path.join(runDir, 'run.json'), 'utf8'));
    assert.equal(savedRun.appliedAt, applied.appliedAt);
    assert.equal(savedRun.extension.application.state, 'applied');
    assert.equal(savedRun.extension.application.patchHash, prepared1.report.patch.sha256);
    const record = JSON.parse(fs.readFileSync(path.join(runDir, 'apply-record.json'), 'utf8'));
    assert.equal(record.state, 'applied');
    assert.equal(record.sourceHead, head);
    assert.equal(record.attemptId, savedRun.extension.application.attemptId);

    // Replay and duplicate apply are rejected.
    await rejectsCode(
      () => engine.prepareApply(started.id, { windowId: 'win-a' }),
      'ALREADY_APPLIED',
      /already applied/i
    );
    await rejectsCode(
      () => engine.apply(started.id, { ticket: prepared2.ticket, acknowledged: [] }, { windowId: 'win-a' }),
      'TICKET_INVALID'
    );
    assert.equal(counting.counts.applyBytes, 1);

    // Restart: applied fact is preserved and still not applyable.
    const restarted = createWorkflowEngine({ userDataDir, gateway: createScriptedGateway() });
    const loaded = restarted.getRun(started.id);
    assert.ok(loaded);
    assert.equal(loaded.status, 'completed');
    assert.equal(loaded.appliedAt, applied.appliedAt);
    assert.equal(loaded.decision.kind, 'applied');
    await rejectsCode(() => restarted.prepareApply(started.id, { windowId: 'win-a' }), 'ALREADY_APPLIED');
  });

  // ---------------------------------------------------------------------------
  // B02 · status gates, legacy apply signature, forged parameters, forged decision
  // ---------------------------------------------------------------------------
  await test('B02: non-completed statuses, legacy apply, forged input and client flags cannot write', async () => {
    const { root, repo, engine, started, finished } = await setupReadyRun();
    assert.equal(finished.status, 'completed');
    assert.equal(finished.decision.kind, 'ready');
    const before = snapshotRepo(repo);

    // Legacy apply(runId) and forged payloads.
    await rejectsCode(() => engine.apply(started.id), 'TICKET_INVALID', /preflight ticket/i);
    await rejectsCode(
      () => engine.apply(started.id, { ticket: 'forged-ticket', acknowledged: [], canApply: true, targetRoot: path.join(root, 'elsewhere') }),
      'TICKET_INVALID'
    );
    await rejectsCode(
      () => engine.apply('../outside', { ticket: 'forged-ticket', acknowledged: [] }),
      'TICKET_INVALID'
    );

    // A real ticket still only writes to the server-side target root; forged path fields are ignored.
    const otherRepo = path.join(root, 'other-repo');
    initGitRepo(otherRepo, { 'a.txt': 'line one\nline two\nline three\n' });
    const otherBefore = snapshotRepo(otherRepo);
    const prepared = await engine.prepareApply(started.id, { windowId: 'w' });
    assert.deepEqual(snapshotRepo(repo), before);
    const applied = await engine.apply(
      started.id,
      {
        ticket: prepared.ticket,
        acknowledged: [],
        canApply: true,
        targetRoot: otherRepo,
        root: otherRepo,
        path: otherRepo
      },
      { windowId: 'w' }
    );
    assert.equal(applied.ok, true);
    assert.equal(applied.target.root.toLowerCase(), workflowGit.realPath(repo).toLowerCase());
    assert.deepEqual(snapshotRepo(otherRepo), otherBefore);
    assert.equal(fs.readFileSync(path.join(otherRepo, 'a.txt'), 'utf8'), 'line one\nline two\nline three\n');
    assert.match(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), /line two changed/);

    // Build a fresh ready run used only as a template for cloned state variants.
    const templateRoot = makeTempDir();
    const template = await setupReadyRun({ root: templateRoot });
    const templateRunDir = path.join(template.userDataDir, 'workflows', 'runs', template.started.id);
    const templateRun = JSON.parse(fs.readFileSync(path.join(templateRunDir, 'run.json'), 'utf8'));
    const templatePatch = fs.readFileSync(path.join(templateRunDir, 'diff.patch'));

    const variantRoot = makeTempDir();
    const variantRepo = path.join(variantRoot, 'repo');
    initGitRepo(variantRepo, {
      'a.txt': 'line one\nline two\nline three\n',
      'check.js': 'process.exit(0);\n'
    });
    const variantBefore = snapshotRepo(variantRepo);
    const variantsDir = path.join(variantRoot, 'userdata', 'workflows', 'runs');
    // A live running workflow cannot be prepared for apply.
    const runningDecision = evaluateDecision(syntheticRun({ status: 'running' }), { patchStatus: 'ok' });
    assert.equal(runningDecision.kind, 'blocked');
    assert.deepEqual(runningDecision.reasons, ['RUNNING']);
    const hangRoot = makeTempDir();
    const hangRepo = path.join(hangRoot, 'repo');
    initGitRepo(hangRepo, { 'a.txt': 'a\n' });
    const hangGateway = createScriptedGateway({ hangAgent: 'claude' });
    const hangEngine = createEngine(hangRoot, 'userdata', hangGateway);
    const hangStarted = await inspectAndStart(hangEngine, {
      objective: 'Hang while checking apply gate',
      cwd: hangRepo,
      roles: { planner: 'none', implementer: 'claude', reviewer: 'none' },
      useWorktree: true
    });
    await waitFor(() => {
      const run = hangEngine.getRun(hangStarted.id);
      return run && run.stages.some((stage) => stage.status === 'running');
    }, 5000);
    await rejectsCode(() => hangEngine.prepareApply(hangStarted.id, { windowId: 'w' }), 'NOT_ELIGIBLE');
    assert.equal(hangEngine.cancel(hangStarted.id).ok, true);
    const hangFinished = await waitRun(hangEngine, hangStarted.id, 5000);
    assert.equal(hangFinished.status, 'cancelled');

    const cases = [
      { id: 'run-var-failed', status: 'failed', reason: 'RUN_FAILED', extra: { error: 'boom', decision: { kind: 'ready', requiredAcks: [] } } },
      { id: 'run-var-cancelled', status: 'cancelled', reason: 'CANCELLED' },
      { id: 'run-var-needs-review', status: 'needs_review', reason: 'NEEDS_REVIEW', extra: { error: 'review failed' } },
      { id: 'run-var-unknown', status: 'mystery-state', reason: 'UNKNOWN_STATUS' }
    ];
    for (const entry of cases) {
      const dir = path.join(variantsDir, entry.id);
      fs.mkdirSync(dir, { recursive: true });
      const clone = JSON.parse(JSON.stringify(templateRun));
      clone.id = entry.id;
      clone.status = entry.status;
      clone.extension.source.root = variantRepo;
      clone.cwd = variantRepo;
      clone.repoRoot = variantRepo;
      Object.assign(clone, entry.extra || {});
      fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(clone, null, 2), 'utf8');
      fs.writeFileSync(path.join(dir, 'diff.patch'), templatePatch);
    }
    // Direct-run variant (status completed but isolation none).
    const directDir = path.join(variantsDir, 'run-var-direct');
    fs.mkdirSync(directDir, { recursive: true });
    const directClone = JSON.parse(JSON.stringify(templateRun));
    directClone.id = 'run-var-direct';
    directClone.status = 'completed';
    directClone.isolation = 'none';
    directClone.useWorktree = false;
    directClone.extension.source.root = variantRepo;
    directClone.cwd = variantRepo;
    fs.writeFileSync(path.join(directDir, 'run.json'), JSON.stringify(directClone, null, 2), 'utf8');
    fs.writeFileSync(path.join(directDir, 'diff.patch'), templatePatch);

    const gateway = createScriptedGateway();
    const variantEngine = createWorkflowEngine({ userDataDir: path.join(variantRoot, 'userdata'), gateway });
    const loadedRuns = variantEngine.getState().runs;
    assert.equal(loadedRuns.length, cases.length + 1);
    for (const entry of cases) {
      const run = variantEngine.getRun(entry.id);
      assert.equal(run.decision.kind, 'blocked', `${entry.id} should be blocked`);
      assert.ok(run.decision.reasons.includes(entry.reason), `${entry.id}: ${JSON.stringify(run.decision)}`);
      await rejectsCode(() => variantEngine.prepareApply(entry.id, { windowId: 'w' }), 'NOT_ELIGIBLE');
    }
    const directRun = variantEngine.getRun('run-var-direct');
    assert.equal(directRun.decision.kind, 'blocked');
    assert.ok(directRun.decision.reasons.includes('DIRECT_RUN'));
    await rejectsCode(() => variantEngine.prepareApply('run-var-direct', { windowId: 'w' }), 'NOT_ELIGIBLE');
    assert.deepEqual(snapshotRepo(variantRepo), variantBefore);
    assert.equal(gateway.calls.length, 0);
  });

  // ---------------------------------------------------------------------------
  // B03 · final review verdict rules, 0 rounds, missing verdict, PASS after FAIL
  // ---------------------------------------------------------------------------
  await test('B03: final review verdict rules control eligibility', async () => {
    const patchHash = 'a'.repeat(64);
    // 0-round FAIL: blocked, no fix stage.
    const zeroRound = syntheticRun({
      stages: [
        { kind: 'implement', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'FAIL', checkedPatchHash: patchHash }
      ]
    });
    let decision = evaluateDecision(zeroRound, { patchStatus: 'ok' });
    assert.equal(decision.kind, 'blocked');
    assert.deepEqual(decision.reasons, ['CHECK_EVIDENCE_MISSING']);
    assert.ok(decision.missing.includes('review_failed'));

    // Missing final verdict.
    const missingVerdict = syntheticRun({
      stages: [
        { kind: 'implement', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'missing', checkedPatchHash: patchHash }
      ]
    });
    decision = evaluateDecision(missingVerdict, { patchStatus: 'ok' });
    assert.equal(decision.kind, 'blocked');
    assert.ok(decision.missing.includes('review_no_verdict'));

    // A PASS followed by a new fix stage is stale evidence.
    const passThenFix = syntheticRun({
      stages: [
        { kind: 'implement', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'PASS', checkedPatchHash: patchHash },
        { kind: 'fix', agent: 'codex', status: 'completed' }
      ]
    });
    decision = evaluateDecision(passThenFix, { patchStatus: 'ok' });
    assert.equal(decision.kind, 'blocked');
    assert.ok(decision.missing.includes('review_missing'));

    // Earlier PASS then later FAIL: the last review governs.
    const passThenFail = syntheticRun({
      stages: [
        { kind: 'implement', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'PASS', checkedPatchHash: patchHash },
        { kind: 'fix', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'FAIL', checkedPatchHash: patchHash }
      ]
    });
    decision = evaluateDecision(passThenFail, { patchStatus: 'ok' });
    assert.equal(decision.kind, 'blocked');
    assert.ok(decision.missing.includes('review_failed'));

    // Review evidence tied to another patch hash fails.
    const wrongHash = syntheticRun({
      stages: [
        { kind: 'implement', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'PASS', checkedPatchHash: 'c'.repeat(64) }
      ]
    });
    decision = evaluateDecision(wrongHash, { patchStatus: 'ok' });
    assert.equal(decision.kind, 'blocked');
    assert.ok(decision.missing.includes('review_patch_mismatch'));

    // parseVerdict: only the final non-empty line counts.
    assert.equal(parseVerdict('VERDICT: FAIL was mentioned.\nVERDICT: PASS'), 'PASS');
    assert.equal(parseVerdict('I might say VERDICT: PASS but no final line'), '');
    assert.equal(parseVerdict('VERDICT: PASS\nVERDICT: FAIL'), 'FAIL');
    assert.equal(parseVerdict('VERDICT: PASS\nActually VERDICT: FAIL'), '');
    assert.equal(parseVerdict(''), '');

    // Real 0-round FAIL run.
    const root0 = makeTempDir();
    const repo0 = path.join(root0, 'repo');
    initGitRepo(repo0, { 'a.txt': 'a\n', 'check.js': 'process.exit(0);\n' });
    const gateway0 = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.writeFileSync(path.join(cwd, 'a.txt'), 'changed\n', 'utf8');
          return 'implemented';
        },
        kimi: async () => 'Needs work.\nVERDICT: FAIL'
      }
    });
    const engine0 = createEngine(root0, 'userdata', gateway0);
    const started0 = await inspectAndStart(engine0, {
      objective: 'Zero round fail',
      cwd: repo0,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finished0 = await waitRun(engine0, started0.id);
    assert.equal(finished0.status, 'needs_review');
    assert.match(finished0.error, /requested changes after 1 review round/i);
    assert.deepEqual(finished0.stages.map((s) => s.kind), ['implement', 'review']);
    await rejectsCode(() => engine0.prepareApply(started0.id, { windowId: 'w' }), 'NOT_ELIGIBLE');

    // Real run: no verdict line at all (even though the body mentions PASS).
    const gatewayNoVerdict = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.writeFileSync(path.join(cwd, 'a.txt'), 'changed\n', 'utf8');
          return 'implemented';
        },
        kimi: async () => 'I would write VERDICT: PASS here, but I am not sure.'
      }
    });
    const engineNoVerdict = createEngine(root0, 'userdata-nv', gatewayNoVerdict);
    const startedNV = await inspectAndStart(engineNoVerdict, {
      objective: 'No verdict',
      cwd: repo0,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 1,
      useWorktree: true
    });
    const finishedNV = await waitRun(engineNoVerdict, startedNV.id);
    assert.equal(finishedNV.status, 'needs_review');
    assert.match(finishedNV.error, /did not end with VERDICT/i);
    await rejectsCode(() => engineNoVerdict.prepareApply(startedNV.id, { windowId: 'w' }), 'NOT_ELIGIBLE');

    // Real run: body contains FAIL but the final line is VERDICT: PASS.
    const gatewayPass = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.writeFileSync(path.join(cwd, 'a.txt'), 'changed\n', 'utf8');
          return 'implemented';
        },
        kimi: async () => 'There was a FAIL in the first draft, it is fixed now.\nVERDICT: PASS'
      }
    });
    const enginePass = createEngine(root0, 'userdata-pass', gatewayPass);
    const startedPass = await inspectAndStart(enginePass, {
      objective: 'Pass after mentioning FAIL',
      cwd: repo0,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finishedPass = await waitRun(enginePass, startedPass.id);
    assert.equal(finishedPass.status, 'completed', finishedPass.error);
    assert.equal(finishedPass.decision.kind, 'ready');
    assert.deepEqual(finishedPass.decision.requiredAcks, []);

    // Real run: fix rounds exhausted (maxFixRounds 1, reviewer always FAIL).
    let rounds = 0;
    const gatewayRounds = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.appendFileSync(path.join(cwd, 'a.txt'), `touch ${rounds}\n`, 'utf8');
          return 'implemented';
        },
        kimi: async () => {
          rounds += 1;
          return 'Still failing.\nVERDICT: FAIL';
        }
      }
    });
    const engineRounds = createEngine(root0, 'userdata-rounds', gatewayRounds);
    const startedRounds = await inspectAndStart(engineRounds, {
      objective: 'Exhaust rounds',
      cwd: repo0,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 1,
      useWorktree: true
    });
    const finishedRounds = await waitRun(engineRounds, startedRounds.id);
    assert.equal(finishedRounds.status, 'needs_review');
    assert.match(finishedRounds.error, /after 2 review round/i);
    assert.deepEqual(finishedRounds.stages.map((s) => s.kind), ['implement', 'review', 'fix', 'review']);
    assert.equal(rounds, 2);
    await rejectsCode(() => engineRounds.prepareApply(startedRounds.id, { windowId: 'w' }), 'NOT_ELIGIBLE');

    // Crafted completed run with a FAIL final review cannot be applied.
    const crafted = await setupReadyRun();
    const runDir = path.join(crafted.userDataDir, 'workflows', 'runs', crafted.started.id);
    const raw = JSON.parse(fs.readFileSync(path.join(runDir, 'run.json'), 'utf8'));
    raw.status = 'completed';
    const lastReview = [...raw.stages].reverse().find((stage) => stage.kind === 'review');
    lastReview.verdict = 'FAIL';
    fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify(raw, null, 2), 'utf8');
    const reloaded = createWorkflowEngine({ userDataDir: crafted.userDataDir, gateway: createScriptedGateway() });
    const reloadedRun = reloaded.getRun(crafted.started.id);
    assert.equal(reloadedRun.decision.kind, 'blocked');
    assert.ok(reloadedRun.decision.missing.includes('review_failed'));
    await rejectsCode(() => reloaded.prepareApply(crafted.started.id, { windowId: 'w' }), 'CHECK_EVIDENCE_MISSING');
  });

  // ---------------------------------------------------------------------------
  // B04 · test evidence: missing stage, non-zero, timeout, signal, spawn error, diff changed
  // ---------------------------------------------------------------------------
  await test('B04: test evidence failures block apply and cannot be bypassed', async () => {
    const patchHash = 'a'.repeat(64);
    const noTest = syntheticRun({
      stages: [
        { kind: 'implement', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'PASS', checkedPatchHash: patchHash }
      ]
    });
    let decision = evaluateDecision(noTest, { patchStatus: 'ok' });
    assert.equal(decision.kind, 'blocked');
    assert.ok(decision.missing.includes('test_missing'));

    const failedTest = syntheticRun({
      stages: [
        { kind: 'implement', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'PASS', checkedPatchHash: patchHash },
        { kind: 'test', agent: 'shell', status: 'completed', exitCode: 1, checkedPatchHash: patchHash }
      ]
    });
    decision = evaluateDecision(failedTest, { patchStatus: 'ok' });
    assert.ok(decision.missing.includes('test_failed'));

    const signaledTest = syntheticRun({
      stages: [
        { kind: 'implement', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'PASS', checkedPatchHash: patchHash },
        { kind: 'test', agent: 'shell', status: 'completed', exitCode: null, signal: 'SIGTERM', checkedPatchHash: patchHash }
      ]
    });
    decision = evaluateDecision(signaledTest, { patchStatus: 'ok' });
    assert.ok(decision.missing.includes('test_failed'));

    const mismatchedTest = syntheticRun({
      stages: [
        { kind: 'implement', agent: 'codex', status: 'completed' },
        { kind: 'review', agent: 'kimi', status: 'completed', verdict: 'PASS', checkedPatchHash: patchHash },
        { kind: 'test', agent: 'shell', status: 'completed', exitCode: 0, checkedPatchHash: 'd'.repeat(64) }
      ]
    });
    decision = evaluateDecision(mismatchedTest, { patchStatus: 'ok' });
    assert.ok(decision.missing.includes('test_patch_mismatch'));

    // Crafted completed run missing the configured test stage: cannot apply even with acks.
    const crafted = await setupReadyRun();
    const runDir = path.join(crafted.userDataDir, 'workflows', 'runs', crafted.started.id);
    const raw = JSON.parse(fs.readFileSync(path.join(runDir, 'run.json'), 'utf8'));
    raw.stages = raw.stages.filter((stage) => stage.kind !== 'test');
    raw.extension.checks.test = 'required';
    fs.writeFileSync(path.join(runDir, 'run.json'), JSON.stringify(raw, null, 2), 'utf8');
    const reloaded = createWorkflowEngine({ userDataDir: crafted.userDataDir, gateway: createScriptedGateway() });
    const blocked = await rejectsCode(
      () => reloaded.prepareApply(crafted.started.id, { windowId: 'w' }),
      'CHECK_EVIDENCE_MISSING'
    );
    assert.ok(blocked.params.missing.includes('test_missing'));
    await rejectsCode(
      () =>
        reloaded.apply(
          crafted.started.id,
          { ticket: 'any', acknowledged: ['TEST_SKIPPED', 'REVIEW_SKIPPED'] },
          { windowId: 'w' }
        ),
      'TICKET_INVALID'
    );
    const before = snapshotRepo(crafted.repo);
    assert.equal(before.files['a.txt'], sha256('line one\nline two\nline three\n'));

    // Real non-zero exit.
    const rootExit = makeTempDir();
    const repoExit = path.join(rootExit, 'repo');
    initGitRepo(repoExit, {
      'check.js': "console.log('exit-five'); process.exit(5);\n"
    });
    const engineExit = createEngine(rootExit, 'userdata', createScriptedGateway());
    const startedExit = await inspectAndStart(engineExit, {
      objective: 'Failing test',
      cwd: repoExit,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: 'node check.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finishedExit = await waitRun(engineExit, startedExit.id);
    assert.equal(finishedExit.status, 'failed');
    const exitStage = finishedExit.stages.find((stage) => stage.kind === 'test');
    assert.equal(exitStage.status, 'failed');
    assert.equal(exitStage.exitCode, 5);
    assert.match(exitStage.output, /exit-five/);
    assert.match(finishedExit.error, /exited with code 5/i);
    assert.ok(fs.existsSync(path.join(rootExit, 'userdata', 'workflows', 'runs', startedExit.id, 'test.log')));
    await rejectsCode(() => engineExit.prepareApply(startedExit.id, { windowId: 'w' }), 'NOT_ELIGIBLE');

    // Real timeout terminates the process tree and leaves no residual marker.
    const rootTimeout = makeTempDir();
    const repoTimeout = path.join(rootTimeout, 'repo');
    initGitRepo(repoTimeout, {
      'sleep.js':
        "setTimeout(()=>{ require('fs').writeFileSync('residual.txt','alive'); }, 1200); setTimeout(()=>{}, 10000);\n"
    });
    const engineTimeout = createEngine(rootTimeout, 'userdata', createScriptedGateway(), { testTimeoutMs: 400 });
    const startedTimeout = await inspectAndStart(engineTimeout, {
      objective: 'Timeout test',
      cwd: repoTimeout,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: 'node sleep.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finishedTimeout = await waitRun(engineTimeout, startedTimeout.id, 10000);
    assert.equal(finishedTimeout.status, 'failed');
    assert.match(finishedTimeout.error, /timed out after 400 ms/i);
    const timeoutStage = finishedTimeout.stages.find((stage) => stage.kind === 'test');
    assert.equal(timeoutStage.timedOut, true);
    assert.equal(timeoutStage.status, 'failed');
    await new Promise((resolve) => setTimeout(resolve, 1600));
    assert.equal(fs.existsSync(path.join(finishedTimeout.worktreePath, 'residual.txt')), false);
    await rejectsCode(() => engineTimeout.prepareApply(startedTimeout.id, { windowId: 'w' }), 'NOT_ELIGIBLE');

    // Signal termination via injected process handle.
    const { EventEmitter } = require('node:events');
    const rootSignal = makeTempDir();
    const repoSignal = path.join(rootSignal, 'repo');
    initGitRepo(repoSignal, { 'a.txt': 'a\n' });
    const engineSignal = createEngine(rootSignal, 'userdata', createScriptedGateway(), {
      spawnTest: () => {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stderr = new EventEmitter();
        setImmediate(() => child.emit('close', null, 'SIGTERM'));
        return child;
      }
    });
    const startedSignal = await inspectAndStart(engineSignal, {
      objective: 'Signal test',
      cwd: repoSignal,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: 'node whatever.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finishedSignal = await waitRun(engineSignal, startedSignal.id);
    assert.equal(finishedSignal.status, 'failed');
    assert.match(finishedSignal.error, /terminated by signal SIGTERM/i);
    const signalStage = finishedSignal.stages.find((stage) => stage.kind === 'test');
    assert.equal(signalStage.signal, 'SIGTERM');
    assert.equal(signalStage.exitCode, null);
    assert.equal(signalStage.status, 'failed');

    // Spawn failure via injected spawn implementation throwing synchronously.
    const rootSpawn = makeTempDir();
    const repoSpawn = path.join(rootSpawn, 'repo');
    initGitRepo(repoSpawn, { 'a.txt': 'a\n' });
    const engineSpawn = createEngine(rootSpawn, 'userdata', createScriptedGateway(), {
      spawnTest: () => {
        throw new Error('spawn ENOENT');
      }
    });
    const startedSpawn = await inspectAndStart(engineSpawn, {
      objective: 'Spawn fail',
      cwd: repoSpawn,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: 'missing-command',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finishedSpawn = await waitRun(engineSpawn, startedSpawn.id);
    assert.equal(finishedSpawn.status, 'failed');
    assert.match(finishedSpawn.error, /failed to start: spawn ENOENT/i);
    const spawnStage = finishedSpawn.stages.find((stage) => stage.kind === 'test');
    assert.equal(spawnStage.status, 'failed');
    assert.match(spawnStage.error, /failed to start/i);
    assert.ok(spawnStage.spawnError);

    // Worktree diff changes during the test stage: run fails, patch is not accepted.
    const rootMutate = makeTempDir();
    const repoMutate = path.join(rootMutate, 'repo');
    initGitRepo(repoMutate, {
      'mutate.js': "const fs=require('fs'); fs.appendFileSync('hello.txt','mutated by test\\n'); console.log('test mutates');\n"
    });
    const gatewayMutate = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.writeFileSync(path.join(cwd, 'hello.txt'), 'hello\n', 'utf8');
          return 'implemented';
        }
      }
    });
    const engineMutate = createEngine(rootMutate, 'userdata', gatewayMutate);
    const startedMutate = await inspectAndStart(engineMutate, {
      objective: 'Mutate after diff capture',
      cwd: repoMutate,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: 'node mutate.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finishedMutate = await waitRun(engineMutate, startedMutate.id);
    assert.equal(finishedMutate.status, 'failed');
    assert.match(finishedMutate.error, /worktree diff changed after review or tests/i);
    const mutateTestStage = finishedMutate.stages.find((stage) => stage.kind === 'test');
    assert.equal(mutateTestStage.exitCode, 0);
    assert.equal(finishedMutate.extension.finalization.ok, false);
    await rejectsCode(() => engineMutate.prepareApply(startedMutate.id, { windowId: 'w' }), 'NOT_ELIGIBLE');
  });

  // ---------------------------------------------------------------------------
  // B05 · skipped review/test, planner skip, truncated review input, acknowledgements
  // ---------------------------------------------------------------------------
  await test('B05: skipped checks and truncated review require explicit matching acknowledgements', async () => {
    // Skip both review and test.
    const skipBoth = await setupReadyRun({
      userDataName: 'userdata-skip-both',
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: ''
    });
    assert.equal(skipBoth.finished.status, 'completed', skipBoth.finished.error);
    assert.equal(skipBoth.finished.decision.kind, 'manual');
    assert.deepEqual(skipBoth.finished.decision.requiredAcks, ['REVIEW_SKIPPED', 'TEST_SKIPPED']);
    assert.deepEqual(skipBoth.finished.decision.skipped, ['review', 'test']);
    const beforeBoth = snapshotRepo(skipBoth.repo);
    const preparedBoth = await skipBoth.engine.prepareApply(skipBoth.started.id, { windowId: 'w' });
    assert.deepEqual(preparedBoth.requiredAcks, ['REVIEW_SKIPPED', 'TEST_SKIPPED']);
    assert.equal(preparedBoth.report.decisionKind, 'manual');

    for (const badAck of [
      [],
      ['REVIEW_SKIPPED'],
      ['TEST_SKIPPED'],
      ['REVIEW_SKIPPED', 'REVIEW_SKIPPED'],
      ['REVIEW_SKIPPED', 'TEST_SKIPPED', 'EXTRA'],
      ['review_skipped', 'test_skipped']
    ]) {
      const error = await rejectsCode(
        () =>
          skipBoth.engine.apply(
            skipBoth.started.id,
            { ticket: preparedBoth.ticket, acknowledged: badAck },
            { windowId: 'w' }
          ),
        'ACK_REQUIRED'
      );
      assert.deepEqual(error.params.requiredAcks, ['REVIEW_SKIPPED', 'TEST_SKIPPED']);
    }
    assert.deepEqual(snapshotRepo(skipBoth.repo), beforeBoth);
    const appliedBoth = await skipBoth.engine.apply(
      skipBoth.started.id,
      { ticket: preparedBoth.ticket, acknowledged: ['TEST_SKIPPED', 'REVIEW_SKIPPED'] },
      { windowId: 'w' }
    );
    assert.equal(appliedBoth.ok, true);
    assert.match(fs.readFileSync(path.join(skipBoth.repo, 'a.txt'), 'utf8'), /line two changed/);

    // Skip test only.
    const skipTest = await setupReadyRun({
      userDataName: 'userdata-skip-test',
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: ''
    });
    assert.equal(skipTest.finished.decision.kind, 'manual');
    assert.deepEqual(skipTest.finished.decision.requiredAcks, ['TEST_SKIPPED']);
    assert.deepEqual(skipTest.finished.decision.skipped, ['test']);
    const prepSkipTest = await skipTest.engine.prepareApply(skipTest.started.id, { windowId: 'w' });
    await rejectsCode(
      () =>
        skipTest.engine.apply(
          skipTest.started.id,
          { ticket: prepSkipTest.ticket, acknowledged: ['REVIEW_SKIPPED'] },
          { windowId: 'w' }
        ),
      'ACK_REQUIRED'
    );
    const appliedSkipTest = await skipTest.engine.apply(
      skipTest.started.id,
      { ticket: prepSkipTest.ticket, acknowledged: ['TEST_SKIPPED'] },
      { windowId: 'w' }
    );
    assert.equal(appliedSkipTest.ok, true);

    // Skip review only.
    const skipReview = await setupReadyRun({
      userDataName: 'userdata-skip-review',
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: 'node check.js'
    });
    assert.equal(skipReview.finished.decision.kind, 'manual');
    assert.deepEqual(skipReview.finished.decision.requiredAcks, ['REVIEW_SKIPPED']);
    assert.deepEqual(skipReview.finished.decision.skipped, ['review']);
    const prepSkipReview = await skipReview.engine.prepareApply(skipReview.started.id, { windowId: 'w' });
    await rejectsCode(
      () =>
        skipReview.engine.apply(
          skipReview.started.id,
          { ticket: prepSkipReview.ticket, acknowledged: [] },
          { windowId: 'w' }
        ),
      'ACK_REQUIRED'
    );
    const appliedSkipReview = await skipReview.engine.apply(
      skipReview.started.id,
      { ticket: prepSkipReview.ticket, acknowledged: ['REVIEW_SKIPPED'] },
      { windowId: 'w' }
    );
    assert.equal(appliedSkipReview.ok, true);

    // Skip planner only: does not gate apply.
    const skipPlanner = await setupReadyRun({
      userDataName: 'userdata-skip-planner',
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js'
    });
    assert.equal(skipPlanner.finished.decision.kind, 'ready');
    assert.deepEqual(skipPlanner.finished.decision.requiredAcks, []);
    assert.deepEqual(skipPlanner.finished.decision.skipped, []);

    // Truncated review input adds REVIEW_INPUT_TRUNCATED ack and warns the reviewer.
    const rootBig = makeTempDir();
    const repoBig = path.join(rootBig, 'repo');
    initGitRepo(repoBig, { 'check.js': 'process.exit(0);\n' });
    const bigContent = `${'A'.repeat(70000)}\n`;
    const gatewayBig = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.writeFileSync(path.join(cwd, 'big.txt'), bigContent, 'utf8');
          return 'implemented big file';
        },
        kimi: async () => 'Reviewed what was visible.\nVERDICT: PASS'
      }
    });
    const engineBig = createEngine(rootBig, 'userdata', gatewayBig);
    const startedBig = await inspectAndStart(engineBig, {
      objective: 'Large diff',
      cwd: repoBig,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finishedBig = await waitRun(engineBig, startedBig.id, 20000);
    assert.equal(finishedBig.status, 'completed', finishedBig.error);
    const reviewStage = finishedBig.stages.find((stage) => stage.kind === 'review');
    assert.equal(reviewStage.inputTruncated, true);
    assert.equal(finishedBig.decision.kind, 'manual');
    assert.deepEqual(finishedBig.decision.requiredAcks, ['REVIEW_INPUT_TRUNCATED']);
    assert.deepEqual(finishedBig.decision.skipped, []);
    const reviewPrompt = gatewayBig.calls.find(
      (call) => call.type === 'prompt' && call.agentId === 'kimi'
    ).text;
    assert.match(reviewPrompt, /truncated \d+ characters/);
    assert.ok(reviewPrompt.length < bigContent.length + 5000);
    const beforeBig = snapshotRepo(repoBig);
    const preparedBig = await engineBig.prepareApply(startedBig.id, { windowId: 'w' });
    assert.deepEqual(preparedBig.requiredAcks, ['REVIEW_INPUT_TRUNCATED']);
    await rejectsCode(
      () =>
        engineBig.apply(
          startedBig.id,
          { ticket: preparedBig.ticket, acknowledged: ['TEST_SKIPPED'] },
          { windowId: 'w' }
        ),
      'ACK_REQUIRED'
    );
    assert.deepEqual(snapshotRepo(repoBig), beforeBig);
    const appliedBig = await engineBig.apply(
      startedBig.id,
      { ticket: preparedBig.ticket, acknowledged: ['REVIEW_INPUT_TRUNCATED'] },
      { windowId: 'w' }
    );
    assert.equal(appliedBig.ok, true);
    assert.equal(fs.readFileSync(path.join(repoBig, 'big.txt'), 'utf8'), bigContent);
  });

  // ---------------------------------------------------------------------------
  // B06 · target and patch re-verification after preflight
  // ---------------------------------------------------------------------------
  await test('B06: branch, HEAD, involved file, index and patch changes invalidate the preflight ticket', async () => {
    const { root, repo, engine, started, finished, gateway } = await setupReadyRun();
    assert.equal(finished.status, 'completed', finished.error);
    assert.equal(finished.decision.kind, 'ready');
    const base = snapshotRepo(repo);
    assert.ok(base.ref);
    const runDir = path.join(root, 'userdata', 'workflows', 'runs', started.id);
    const patchPath = path.join(runDir, 'diff.patch');
    const originalPatch = fs.readFileSync(patchPath);
    const originalA = fs.readFileSync(path.join(repo, 'a.txt'), 'utf8');

    const restore = () => {
      const current = gitTry(['symbolic-ref', '--short', '-q', 'HEAD'], repo);
      if (current.status === 0 && current.stdout.trim() !== base.ref) {
        git(['checkout', '-q', base.ref], repo);
      }
      git(['reset', '--hard', '-q', base.head], repo);
      git(['clean', '-fdq'], repo);
    };
    const prepare = () => engine.prepareApply(started.id, { windowId: 'w' });

    // 1) Branch switched after preflight (same commit).
    let ticket = await prepare();
    git(['branch', 'other-branch'], repo);
    git(['checkout', '-q', 'other-branch'], repo);
    let error = await rejectsCode(
      () => engine.apply(started.id, { ticket: ticket.ticket, acknowledged: [] }, { windowId: 'w' }),
      'TARGET_CHANGED'
    );
    assert.ok(error);
    assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), originalA);
    assert.equal(git(['status', '--porcelain'], repo).trim(), '');
    // Ticket replay after failure is rejected.
    await rejectsCode(
      () => engine.apply(started.id, { ticket: ticket.ticket, acknowledged: [] }, { windowId: 'w' }),
      'TICKET_INVALID'
    );
    git(['checkout', '-q', base.ref], repo);
    git(['branch', '-D', 'other-branch'], repo);

    // 2) Involved file edited while keeping the same Git status letter (already modified before preflight).
    fs.appendFileSync(path.join(repo, 'a.txt'), 'local note before preflight\n', 'utf8');
    const dirtyTarget = snapshotRepo(repo);
    assert.match(dirtyTarget.status, /^ M a\.txt/m);
    ticket = await prepare();
    assert.ok(ticket.ticket);
    fs.appendFileSync(path.join(repo, 'a.txt'), 'local note after preflight\n', 'utf8');
    const editedAfter = snapshotRepo(repo);
    assert.match(editedAfter.status, /^ M a\.txt/m);
    assert.equal(editedAfter.status, dirtyTarget.status);
    await rejectsCode(
      () => engine.apply(started.id, { ticket: ticket.ticket, acknowledged: [] }, { windowId: 'w' }),
      'TARGET_CHANGED'
    );
    assert.match(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), /local note after preflight/);
    assert.doesNotMatch(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), /line two changed/);
    restore();

    // 3) Relevant index content changed while the worktree matches the patch baseline.
    ticket = await prepare();
    fs.writeFileSync(path.join(repo, 'a.txt'), 'line one\nstaged difference\nline three\n', 'utf8');
    git(['add', 'a.txt'], repo);
    fs.writeFileSync(path.join(repo, 'a.txt'), git(['show', `${base.head}:a.txt`], repo), 'utf8');
    const stagedOnly = snapshotRepo(repo);
    assert.match(stagedOnly.status, /^M[ M] a\.txt/m);
    assert.equal(stagedOnly.files['a.txt'], sha256(originalA));
    await rejectsCode(
      () => engine.apply(started.id, { ticket: ticket.ticket, acknowledged: [] }, { windowId: 'w' }),
      'TARGET_CHANGED'
    );
    assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), originalA);
    restore();

    // 4) Patch artifact replaced/changed after preflight.
    ticket = await prepare();
    fs.appendFileSync(patchPath, Buffer.from('\n# tampered after preflight\n'));
    await rejectsCode(
      () => engine.apply(started.id, { ticket: ticket.ticket, acknowledged: [] }, { windowId: 'w' }),
      'PATCH_CHANGED'
    );
    assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), originalA);
    fs.writeFileSync(patchPath, originalPatch);
    restore();

    // 5) Tickets cannot be mixed across runs.
    const startedSecond = await inspectAndStart(engine, {
      objective: 'Second run for ticket binding',
      cwd: repo,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finishedSecond = await waitRun(engine, startedSecond.id);
    assert.equal(finishedSecond.status, 'completed', finishedSecond.error);
    assert.equal(finishedSecond.decision.kind, 'ready');
    const ticket1 = await engine.prepareApply(started.id, { windowId: 'w' });
    const ticket2 = await engine.prepareApply(startedSecond.id, { windowId: 'w' });
    await rejectsCode(
      () => engine.apply(started.id, { ticket: ticket2.ticket, acknowledged: [] }, { windowId: 'w' }),
      'TICKET_INVALID'
    );
    await rejectsCode(
      () => engine.apply(startedSecond.id, { ticket: ticket1.ticket, acknowledged: [] }, { windowId: 'w' }),
      'TICKET_INVALID'
    );
    assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), originalA);
    // Both tickets remain usable for their own run.
    const appliedSecond = await engine.apply(
      startedSecond.id,
      { ticket: ticket2.ticket, acknowledged: [] },
      { windowId: 'w' }
    );
    assert.equal(appliedSecond.ok, true);
    assert.match(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), /line two changed/);
    assert.equal(gateway.calls.filter((call) => call.type === 'open').length > 0, true);

    // Fresh run for HEAD move + re-check flow with unrelated WIP present.
    const second = await setupReadyRun();
    const repo2 = second.repo;
    const engine2 = second.engine;
    const run2 = second.started.id;
    assert.equal(second.finished.status, 'completed');
    const base2 = snapshotRepo(repo2);
    const originalA2 = fs.readFileSync(path.join(repo2, 'a.txt'), 'utf8');
    // Unrelated WIP: staged, unstaged and untracked.
    fs.writeFileSync(path.join(repo2, 'wip-staged.txt'), 'wip staged\n', 'utf8');
    git(['add', 'wip-staged.txt'], repo2);
    fs.appendFileSync(path.join(repo2, 'check.js'), '// wip unstaged\n', 'utf8');
    fs.writeFileSync(path.join(repo2, 'wip-untracked.txt'), 'wip untracked\n', 'utf8');

    const ticketHead = await engine2.prepareApply(run2, { windowId: 'w' });
    assert.equal(ticketHead.report.target.head, base2.head);
    git(['commit', '-q', '--allow-empty', '--only', '-m', 'move HEAD after preflight'], repo2);
    const movedHead = git(['rev-parse', 'HEAD'], repo2).trim();
    assert.notEqual(movedHead, base2.head);
    await rejectsCode(
      () => engine2.apply(run2, { ticket: ticketHead.ticket, acknowledged: [] }, { windowId: 'w' }),
      'TARGET_CHANGED'
    );
    assert.equal(fs.readFileSync(path.join(repo2, 'a.txt'), 'utf8'), originalA2);
    // Unrelated WIP was never cleaned or stashed.
    assert.match(git(['status', '--porcelain=v1'], repo2), /^A  wip-staged\.txt$/m);
    assert.match(git(['status', '--porcelain=v1'], repo2), /^ M check\.js$/m);
    assert.match(git(['status', '--porcelain=v1'], repo2), /^\?\? wip-untracked\.txt$/m);
    assert.equal(fs.readFileSync(path.join(repo2, 'wip-untracked.txt'), 'utf8'), 'wip untracked\n');

    // Re-check against the moved HEAD succeeds and writes only the patch.
    const ticketRecheck = await engine2.prepareApply(run2, { windowId: 'w' });
    assert.equal(ticketRecheck.report.target.head, movedHead);
    assert.equal(ticketRecheck.report.target.headChanged, true);
    const appliedAfterRecheck = await engine2.apply(
      run2,
      { ticket: ticketRecheck.ticket, acknowledged: [] },
      { windowId: 'w' }
    );
    assert.equal(appliedAfterRecheck.ok, true);
    assert.equal(git(['rev-parse', 'HEAD'], repo2).trim(), movedHead);
    assert.match(fs.readFileSync(path.join(repo2, 'a.txt'), 'utf8'), /line two changed/);
    assert.match(git(['status', '--porcelain=v1'], repo2), /^A  wip-staged\.txt$/m);
    assert.match(git(['status', '--porcelain=v1'], repo2), /^ M check\.js$/m);
    assert.match(git(['status', '--porcelain=v1'], repo2), /^\?\? wip-untracked\.txt$/m);
  });

  // ---------------------------------------------------------------------------
  // B07 · conflicts, empty/missing/corrupt/binary/oversized patches, special paths
  // ---------------------------------------------------------------------------
  await test('B07: conflict, empty, missing and corrupted patches are rejected without partial writes', async () => {
    const { root, repo, engine, started, finished } = await setupReadyRun();
    assert.equal(finished.status, 'completed', finished.error);
    const runDir = path.join(root, 'userdata', 'workflows', 'runs', started.id);
    const patchPath = path.join(runDir, 'diff.patch');
    const originalPatch = fs.readFileSync(patchPath);
    const base = snapshotRepo(repo);

    // Actual conflict against a modified target file.
    fs.writeFileSync(path.join(repo, 'a.txt'), 'line one\nCONFLICTING TARGET\nline three\n', 'utf8');
    const conflicted = snapshotRepo(repo);
    const conflictFilesBefore = Object.keys(conflicted.files).sort();
    const error = await rejectsCode(
      () => engine.prepareApply(started.id, { windowId: 'w' }),
      'PATCH_CONFLICT',
      /Patch conflict/i
    );
    assert.ok(Array.isArray(error.params.files));
    assert.ok(error.params.files.includes('a.txt'), JSON.stringify(error.params));
    assert.ok(error.report && Array.isArray(error.report.conflictFiles));
    assert.ok(error.report.conflictFiles.includes('a.txt'));
    assert.ok(error.detail && error.detail.length > 0);
    assert.deepEqual(snapshotRepo(repo), conflicted);
    assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'line one\nCONFLICTING TARGET\nline three\n');
    assert.equal(fs.existsSync(path.join(repo, 'a.txt.rej')), false);
    assert.equal(fs.existsSync(path.join(repo, 'a.txt.orig')), false);
    assert.deepEqual(Object.keys(snapshotRepo(repo).files).sort(), conflictFilesBefore);
    git(['reset', '--hard', '-q', base.head], repo);
    assert.deepEqual(snapshotRepo(repo), base);

    // Missing patch artifact.
    fs.renameSync(patchPath, `${patchPath}.bak`);
    let info = engine.getDiffInfo(started.id);
    assert.equal(info.available, false);
    assert.equal(info.reason, 'MISSING');
    let snapshot = engine.getRun(started.id);
    assert.ok(snapshot.decision.reasons.includes('PATCH_MISSING'));
    await rejectsCode(() => engine.prepareApply(started.id, { windowId: 'w' }), 'PATCH_MISSING', /missing/i);
    assert.deepEqual(snapshotRepo(repo), base);
    fs.renameSync(`${patchPath}.bak`, patchPath);

    // Corrupted patch artifact.
    fs.writeFileSync(patchPath, Buffer.concat([originalPatch, Buffer.from('\n# corrupted\n')]));
    info = engine.getDiffInfo(started.id);
    assert.equal(info.available, false);
    assert.equal(info.reason, 'CORRUPTED');
    snapshot = engine.getRun(started.id);
    assert.ok(snapshot.decision.reasons.includes('PATCH_CHANGED'));
    await rejectsCode(() => engine.prepareApply(started.id, { windowId: 'w' }), 'PATCH_CHANGED', /no longer matches/i);
    assert.deepEqual(snapshotRepo(repo), base);
    fs.writeFileSync(patchPath, originalPatch);
    info = engine.getDiffInfo(started.id);
    assert.equal(info.available, true);
    assert.equal(info.reason, 'OK');

    // Empty patch (completed run with zero changes).
    const emptyRoot = makeTempDir();
    const emptyRepo = path.join(emptyRoot, 'repo');
    initGitRepo(emptyRepo, { 'README.md': '# empty\n' });
    const noopGateway = createScriptedGateway({
      handlers: { codex: async () => 'nothing changed' }
    });
    const emptyEngine = createEngine(emptyRoot, 'userdata', noopGateway);
    const emptyStarted = await inspectAndStart(emptyEngine, {
      objective: 'No changes',
      cwd: emptyRepo,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      maxFixRounds: 0,
      useWorktree: true
    });
    const emptyFinished = await waitRun(emptyEngine, emptyStarted.id);
    assert.equal(emptyFinished.status, 'completed', emptyFinished.error);
    assert.equal(emptyFinished.hasDiff, false);
    assert.equal(emptyFinished.decision.kind, 'blocked');
    assert.ok(emptyFinished.decision.reasons.includes('NO_PATCH'));
    const emptyInfo = emptyEngine.getDiffInfo(emptyStarted.id);
    assert.equal(emptyInfo.available, false);
    assert.equal(emptyInfo.reason, 'EMPTY');
    await rejectsCode(() => emptyEngine.prepareApply(emptyStarted.id, { windowId: 'w' }), 'NO_PATCH', /no changes/i);
    await rejectsCode(() => emptyEngine.apply(emptyStarted.id), 'TICKET_INVALID');
  });

  await test('B07: special paths (spaces, Chinese, add, delete, rename) apply exactly', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'README.md': '# special\n',
      'check.js': 'process.exit(0);\n',
      'old dir/删除 文件.txt': 'delete me\n',
      'old dir/原 名.txt': 'rename content line\n',
      'keep.txt': 'keep\n'
    });
    fs.writeFileSync(path.join(repo, 'local wip.txt'), 'wip\n', 'utf8');
    const before = snapshotRepo(repo);
    const gateway = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.rmSync(path.join(cwd, 'old dir', '删除 文件.txt'));
          fs.mkdirSync(path.join(cwd, 'new dir'), { recursive: true });
          fs.renameSync(path.join(cwd, 'old dir', '原 名.txt'), path.join(cwd, 'new dir', '新 名.txt'));
          fs.mkdirSync(path.join(cwd, 'new files'), { recursive: true });
          fs.writeFileSync(path.join(cwd, 'new files', "空 格 & 'quote'.txt"), 'new content\n', 'utf8');
          return 'special paths changed';
        },
        kimi: async () => 'VERDICT: PASS'
      }
    });
    const engine = createEngine(root, 'userdata', gateway);
    const started = await inspectAndStart(engine, {
      objective: 'Special paths',
      cwd: repo,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finished = await waitRun(engine, started.id);
    assert.equal(finished.status, 'completed', finished.error);
    assert.equal(finished.decision.kind, 'ready');
    const diffInfo = engine.getDiffInfo(started.id);
    assert.equal(diffInfo.available, true);
    assert.match(diffInfo.text, /新 名\.txt/);
    assert.match(diffInfo.text, /删除 文件\.txt/);
    const codes = diffInfo.paths.map((entry) => entry.code).sort();
    assert.ok(codes.includes('A'), JSON.stringify(codes));
    assert.ok(codes.includes('D'), JSON.stringify(codes));
    assert.ok(codes.includes('R'), JSON.stringify(codes));
    const renameEntry = diffInfo.paths.find((entry) => entry.code === 'R');
    assert.equal(renameEntry.oldPath, 'old dir/原 名.txt');
    assert.equal(renameEntry.newPath, 'new dir/新 名.txt');

    const prepared = await engine.prepareApply(started.id, { windowId: 'w' });
    assert.ok(prepared.report.patch.paths.includes('old dir/删除 文件.txt'));
    assert.ok(prepared.report.patch.paths.includes('old dir/原 名.txt'));
    assert.ok(prepared.report.patch.paths.includes('new dir/新 名.txt'));
    const applied = await engine.apply(
      started.id,
      { ticket: prepared.ticket, acknowledged: [] },
      { windowId: 'w' }
    );
    assert.equal(applied.ok, true);
    assert.equal(fs.existsSync(path.join(repo, 'old dir', '删除 文件.txt')), false);
    assert.equal(fs.readFileSync(path.join(repo, 'new dir', '新 名.txt'), 'utf8'), 'rename content line\n');
    assert.equal(fs.existsSync(path.join(repo, 'old dir', '原 名.txt')), false);
    assert.equal(fs.readFileSync(path.join(repo, 'new files', "空 格 & 'quote'.txt"), 'utf8'), 'new content\n');
    assert.equal(fs.readFileSync(path.join(repo, 'local wip.txt'), 'utf8'), 'wip\n');
    assert.equal(git(['rev-parse', 'HEAD'], repo).trim(), before.head);
    assert.equal(git(['ls-files', '-s'], repo), before.indexEntries);
  });

  await test('B07: binary patches are captured, displayed as binary and applied byte-exactly', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    const initialBinary = Buffer.from([0, 1, 2, 3, 4, 255, 254, 0, 10, 13]);
    const nextBinary = Buffer.from(Array.from({ length: 512 }, (_, index) => (index * 37) % 256));
    fs.mkdirSync(repo, { recursive: true });
    writeFileRel(repo, 'bin.dat', initialBinary);
    writeFileRel(repo, 'check.js', 'process.exit(0);\n');
    git(['init', '-q'], repo);
    git(['config', 'user.email', 'test@example.com'], repo);
    git(['config', 'user.name', 'CLI Deck Test'], repo);
    git(['config', 'commit.gpgsign', 'false'], repo);
    git(['config', 'core.autocrlf', 'false'], repo);
    git(['add', '-A'], repo);
    git(['commit', '-q', '-m', 'init'], repo);
    const before = snapshotRepo(repo);

    const gateway = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.writeFileSync(path.join(cwd, 'bin.dat'), nextBinary);
          return 'binary changed';
        },
        kimi: async () => 'VERDICT: PASS'
      }
    });
    const engine = createEngine(root, 'userdata', gateway);
    const started = await inspectAndStart(engine, {
      objective: 'Change binary',
      cwd: repo,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 0,
      useWorktree: true
    });
    const finished = await waitRun(engine, started.id);
    assert.equal(finished.status, 'completed', finished.error);
    assert.equal(finished.decision.kind, 'ready');
    const info = engine.getDiffInfo(started.id);
    assert.equal(info.available, true);
    assert.equal(info.reason, 'OK');
    assert.match(info.text, /GIT binary patch/);
    assert.ok(info.paths.some((entry) => String(entry.newPath || entry).includes('bin.dat')));
    const prepared = await engine.prepareApply(started.id, { windowId: 'w' });
    assert.ok(prepared.patch.paths.includes('bin.dat'));
    const applied = await engine.apply(
      started.id,
      { ticket: prepared.ticket, acknowledged: [] },
      { windowId: 'w' }
    );
    assert.equal(applied.ok, true);
    const appliedBytes = fs.readFileSync(path.join(repo, 'bin.dat'));
    assert.ok(appliedBytes.equals(nextBinary));
    assert.equal(git(['rev-parse', 'HEAD'], repo).trim(), before.head);
  });

  await test('B07: oversized diffs fail as incomplete rather than partial success', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, { 'check.js': 'process.exit(0);\n' });
    const bigBytes = Buffer.alloc(21 * 1024 * 1024 + 100, 0x61);
    const gateway = createScriptedGateway({
      handlers: {
        codex: async ({ cwd }) => {
          fs.writeFileSync(path.join(cwd, 'big.txt'), bigBytes);
          return 'wrote big file';
        }
      }
    });
    const engine = createEngine(root, 'userdata', gateway);
    const started = await inspectAndStart(engine, {
      objective: 'Oversized diff',
      cwd: repo,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      maxFixRounds: 0,
      useWorktree: true
    });
    const finished = await waitRun(engine, started.id, 60000);
    assert.equal(finished.status, 'failed');
    assert.match(finished.error, /exceeds.*capture limit/i);
    assert.equal(finished.extension.failure.code, 'PATCH_INCOMPLETE');
    await rejectsCode(() => engine.prepareApply(started.id, { windowId: 'w' }), 'NOT_ELIGIBLE');
    const info = engine.getDiffInfo(started.id);
    assert.equal(info.available, false);
    const runDir = path.join(root, 'userdata', 'workflows', 'runs', started.id);
    assert.equal(fs.existsSync(path.join(runDir, 'diff.patch')), false);
    assert.deepEqual(listWorkspaceFiles(repo), { 'check.js': sha256('process.exit(0);\n') });
  });

  // ---------------------------------------------------------------------------
  // B08 · concurrency, locking, ticket replay/expiry, window binding
  // ---------------------------------------------------------------------------
  await test('B08: double-clicking apply with the same ticket writes exactly once', async () => {
    const root = makeTempDir();
    const counting = createCountingGit();
    const ready = await setupReadyRun({ root, git: counting.git });
    assert.equal(ready.finished.status, 'completed');
    const before = snapshotRepo(ready.repo);
    const prepared = await ready.engine.prepareApply(ready.started.id, { windowId: 'w' });
    const results = await Promise.allSettled([
      ready.engine.apply(ready.started.id, { ticket: prepared.ticket, acknowledged: [] }, { windowId: 'w' }),
      ready.engine.apply(ready.started.id, { ticket: prepared.ticket, acknowledged: [] }, { windowId: 'w' })
    ]);
    const fulfilled = results.filter((entry) => entry.status === 'fulfilled');
    const rejected = results.filter((entry) => entry.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.ok(['TICKET_INVALID', 'ALREADY_APPLIED', 'APPLY_BUSY'].includes(rejected[0].reason.code));
    assert.equal(counting.counts.applyBytes, 1);
    assert.match(fs.readFileSync(path.join(ready.repo, 'a.txt'), 'utf8'), /line two changed/);
    assert.equal(git(['rev-parse', 'HEAD'], ready.repo).trim(), before.head);
    assert.equal(ready.engine.getDiffInfo(ready.started.id).readOnly, false);
  });

  await test('B08: concurrent applies against one target lock, reject, then re-verify the loser', async () => {
    const root = makeTempDir();
    const repo = path.join(root, 'repo');
    initGitRepo(repo, {
      'a.txt': 'a original\n',
      'b.txt': 'b original\n',
      'check.js': 'process.exit(0);\n'
    });
    const gateway = createScriptedGateway({
      handlers: {
        codex: async ({ cwd, text }) => {
          if (text.includes('Modify A')) {
            fs.writeFileSync(path.join(cwd, 'a.txt'), 'a changed\n', 'utf8');
          } else if (text.includes('Modify B')) {
            fs.writeFileSync(path.join(cwd, 'b.txt'), 'b changed\n', 'utf8');
          }
          return 'implemented';
        },
        kimi: async () => 'VERDICT: PASS'
      }
    });
    let applyCalls = 0;
    const slowGit = wrapGit({
      applyBytes: async (...args) => {
        applyCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 250));
        return workflowGit.applyBytes(...args);
      }
    });
    const engine = createEngine(root, 'userdata', gateway, { git: slowGit });
    const startRun = async (objective) => {
      const started = await inspectAndStart(engine, {
        objective,
        cwd: repo,
        roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
        testCommand: 'node check.js',
        maxFixRounds: 0,
        useWorktree: true
      });
      const finished = await waitRun(engine, started.id);
      assert.equal(finished.status, 'completed', finished.error);
      assert.equal(finished.decision.kind, 'ready');
      return started.id;
    };
    const runA = await startRun('Modify A');
    const runB = await startRun('Modify B');
    const before = snapshotRepo(repo);
    const ticketA = await engine.prepareApply(runA, { windowId: 'w' });
    const ticketB = await engine.prepareApply(runB, { windowId: 'w' });

    const firstPromise = engine.apply(runA, { ticket: ticketA.ticket, acknowledged: [] }, { windowId: 'w' });
    const secondPromise = engine.apply(runB, { ticket: ticketB.ticket, acknowledged: [] }, { windowId: 'w' });
    const results = await Promise.allSettled([firstPromise, secondPromise]);
    assert.equal(results[0].status, 'fulfilled', results[0].status === 'rejected' ? String(results[0].reason && results[0].reason.code) : '');
    assert.equal(results[1].status, 'rejected');
    assert.equal(results[1].reason.code, 'APPLY_BUSY');
    assert.equal(applyCalls, 1);
    assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'a changed\n');
    assert.equal(fs.readFileSync(path.join(repo, 'b.txt'), 'utf8'), 'b original\n');

    // Retry the loser with its still-valid ticket: target re-verification passes for its own paths.
    const retried = await engine.apply(runB, { ticket: ticketB.ticket, acknowledged: [] }, { windowId: 'w' });
    assert.equal(retried.ok, true);
    assert.equal(applyCalls, 2);
    assert.equal(fs.readFileSync(path.join(repo, 'b.txt'), 'utf8'), 'b changed\n');
    assert.equal(git(['rev-parse', 'HEAD'], repo).trim(), before.head);
    assert.equal(fs.readFileSync(path.join(repo, 'check.js'), 'utf8'), 'process.exit(0);\n');
  });

  await test('B08: tickets expire with the injected clock, are window-bound and cannot be replayed', async () => {
    const root = makeTempDir();
    let now = 5_000_000;
    const ready = await setupReadyRun({
      root,
      engineOptions: { clock: () => now, ticketTtlMs: 1000 }
    });
    assert.equal(ready.finished.status, 'completed');
    const before = snapshotRepo(ready.repo);
    const ticket = await ready.engine.prepareApply(ready.started.id, { windowId: 'win-1' });
    assert.equal(ticket.ttlMs, 1000);
    assert.equal(ticket.expiresAt, now + 1000);
    now += 1001;
    await rejectsCode(
      () =>
        ready.engine.apply(
          ready.started.id,
          { ticket: ticket.ticket, acknowledged: [] },
          { windowId: 'win-1' }
        ),
      'TICKET_INVALID',
      /expired/i
    );
    assert.deepEqual(snapshotRepo(ready.repo), before);

    const ticket2 = await ready.engine.prepareApply(ready.started.id, { windowId: 'win-1' });
    await rejectsCode(
      () =>
        ready.engine.apply(
          ready.started.id,
          { ticket: ticket2.ticket, acknowledged: [] },
          { windowId: 'win-2' }
        ),
      'TICKET_INVALID',
      /invalid for this run or window/i
    );
    const applied = await ready.engine.apply(
      ready.started.id,
      { ticket: ticket2.ticket, acknowledged: [] },
      { windowId: 'win-1' }
    );
    assert.equal(applied.ok, true);
    assert.match(fs.readFileSync(path.join(ready.repo, 'a.txt'), 'utf8'), /line two changed/);
    // Replay after success is rejected.
    await rejectsCode(
      () =>
        ready.engine.apply(
          ready.started.id,
          { ticket: ticket2.ticket, acknowledged: [] },
          { windowId: 'win-1' }
        ),
      'TICKET_INVALID'
    );
  });

  // ---------------------------------------------------------------------------
  // B09 · persistence failures and interrupted apply
  // ---------------------------------------------------------------------------
  await test('B09: writing-intent save failure writes nothing and allows a new preflight', async () => {
    const root = makeTempDir();
    const userDataDir = path.join(root, 'userdata');
    const { store, control } = createInstrumentedStore(userDataDir);
    const counting = createCountingGit();
    const ready = await setupReadyRun({ root, userDataName: 'userdata', store, git: counting.git });
    assert.equal(ready.finished.status, 'completed');
    const before = snapshotRepo(ready.repo);
    const prepared = await ready.engine.prepareApply(ready.started.id, { windowId: 'w' });
    control.failPredicate = (_run, state) => {
      if (state === 'writing') {
        control.failPredicate = null;
        return true;
      }
      return false;
    };
    const error = await rejectsCode(
      () => ready.engine.apply(ready.started.id, { ticket: prepared.ticket, acknowledged: [] }, { windowId: 'w' }),
      'SAVE_FAILED',
      /Nothing was written/i
    );
    assert.match(error.detail || '', /injected saveStrict failure/);
    assert.equal(counting.counts.applyBytes, 0);
    assert.deepEqual(snapshotRepo(ready.repo), before);
    const afterFailure = ready.engine.getRun(ready.started.id);
    assert.equal(afterFailure.decision.kind, 'ready');
    assert.equal(afterFailure.extension.application, undefined);
    // The consumed ticket cannot be replayed.
    await rejectsCode(
      () => ready.engine.apply(ready.started.id, { ticket: prepared.ticket, acknowledged: [] }, { windowId: 'w' }),
      'TICKET_INVALID'
    );
    // A fresh preflight succeeds and writes once.
    const prepared2 = await ready.engine.prepareApply(ready.started.id, { windowId: 'w' });
    const applied = await ready.engine.apply(
      ready.started.id,
      { ticket: prepared2.ticket, acknowledged: [] },
      { windowId: 'w' }
    );
    assert.equal(applied.ok, true);
    assert.equal(counting.counts.applyBytes, 1);
    assert.match(fs.readFileSync(path.join(ready.repo, 'a.txt'), 'utf8'), /line two changed/);
  });

  await test('B09: interrupted git apply becomes uncertain, never retries and survives restart', async () => {
    const cases = [
      {
        name: 'timeout',
        expectedCode: 'GIT_TIMEOUT',
        applyBytes: async () => ({
          ok: false,
          exitCode: null,
          signal: null,
          stdout: Buffer.alloc(0),
          stderr: Buffer.alloc(0),
          truncated: false,
          timedOut: true,
          spawnError: 'git timed out after 60000ms'
        })
      },
      {
        name: 'signal',
        expectedCode: 'GIT_SIGNAL',
        applyBytes: async () => ({
          ok: false,
          exitCode: null,
          signal: 'SIGKILL',
          stdout: Buffer.alloc(0),
          stderr: Buffer.alloc(0),
          truncated: false,
          timedOut: false,
          spawnError: ''
        })
      },
      {
        name: 'spawn-failure',
        expectedCode: 'GIT_SPAWN_FAILED',
        applyBytes: async () => {
          throw new Error('spawn git ENOENT');
        }
      }
    ];
    for (const entry of cases) {
      const root = makeTempDir();
      const counting = createCountingGit({
        applyBytes: entry.applyBytes
      });
      const ready = await setupReadyRun({
        root,
        userDataName: `userdata-${entry.name}`,
        git: counting.git
      });
      assert.equal(ready.finished.status, 'completed', ready.finished.error);
      const before = snapshotRepo(ready.repo);
      const prepared = await ready.engine.prepareApply(ready.started.id, { windowId: 'w' });
      const error = await rejectsCode(
        () =>
          ready.engine.apply(
            ready.started.id,
            { ticket: prepared.ticket, acknowledged: [] },
            { windowId: 'w' }
          ),
        'APPLY_UNCERTAIN'
      );
      assert.equal(error.params.code, entry.expectedCode, `${entry.name}: ${JSON.stringify(serializeError(error))}`);
      assert.equal(counting.counts.applyBytes, 1);
      // The fake git never wrote; target is still untouched.
      assert.deepEqual(snapshotRepo(ready.repo), before);
      const snapshot = ready.engine.getRun(ready.started.id);
      assert.equal(snapshot.decision.kind, 'uncertain');
      assert.equal(snapshot.extension.application.state, 'uncertain');
      assert.equal(snapshot.extension.application.code, entry.expectedCode);
      await rejectsCode(
        () => ready.engine.prepareApply(ready.started.id, { windowId: 'w' }),
        'APPLY_UNCERTAIN',
        /Verify the previous apply attempt/i
      );
      // No automatic retry with a forged ticket either.
      await rejectsCode(
        () => ready.engine.apply(ready.started.id, { ticket: 'anything', acknowledged: [] }, { windowId: 'w' }),
        'TICKET_INVALID'
      );
      assert.equal(counting.counts.applyBytes, 1);
      const userDataDir = path.join(root, `userdata-${entry.name}`);
      const saved = JSON.parse(
        fs.readFileSync(path.join(userDataDir, 'workflows', 'runs', ready.started.id, 'run.json'), 'utf8')
      );
      assert.equal(saved.extension.application.state, 'uncertain');
      assert.equal(saved.extension.application.code, entry.expectedCode);
      // Restart keeps the uncertain state.
      const restarted = createWorkflowEngine({ userDataDir, gateway: createScriptedGateway() });
      const loaded = restarted.getRun(ready.started.id);
      assert.equal(loaded.decision.kind, 'uncertain');
      assert.equal(loaded.extension.application.code, entry.expectedCode);
      await rejectsCode(() => restarted.prepareApply(ready.started.id, { windowId: 'w' }), 'APPLY_UNCERTAIN');
      assert.equal(counting.counts.applyBytes, 1);
    }
  });

  await test('B09: git success + result save failure becomes uncertain and does not re-apply after restart', async () => {
    // Case 1: the uncertain state itself can be persisted after the failed applied save.
    const root = makeTempDir();
    const userDataDir = path.join(root, 'userdata');
    const { store, control } = createInstrumentedStore(userDataDir);
    const counting = createCountingGit();
    const ready = await setupReadyRun({ root, userDataName: 'userdata', store, git: counting.git });
    assert.equal(ready.finished.status, 'completed');
    const prepared = await ready.engine.prepareApply(ready.started.id, { windowId: 'w' });
    let failedOnce = false;
    control.failPredicate = (_run, state) => {
      if (state === 'applied' && !failedOnce) {
        failedOnce = true;
        return true;
      }
      return false;
    };
    const error = await rejectsCode(
      () => ready.engine.apply(ready.started.id, { ticket: prepared.ticket, acknowledged: [] }, { windowId: 'w' }),
      'APPLY_UNCERTAIN',
      /result record could not be saved/i
    );
    assert.match(error.detail || '', /injected saveStrict failure/);
    assert.equal(counting.counts.applyBytes, 1);
    // Git actually wrote the file.
    assert.match(fs.readFileSync(path.join(ready.repo, 'a.txt'), 'utf8'), /line two changed/);
    const snapshot = ready.engine.getRun(ready.started.id);
    assert.equal(snapshot.appliedAt, null);
    assert.equal(snapshot.decision.kind, 'uncertain');
    assert.equal(snapshot.extension.application.state, 'uncertain');
    assert.equal(snapshot.extension.application.code, 'RESULT_SAVE_FAILED');
    const runDir = path.join(userDataDir, 'workflows', 'runs', ready.started.id);
    const saved = JSON.parse(fs.readFileSync(path.join(runDir, 'run.json'), 'utf8'));
    assert.equal(saved.extension.application.state, 'uncertain');
    assert.equal(saved.extension.application.code, 'RESULT_SAVE_FAILED');
    assert.equal(saved.appliedAt ?? null, null);
    const record = JSON.parse(fs.readFileSync(path.join(runDir, 'apply-record.json'), 'utf8'));
    assert.equal(record.state, 'uncertain');
    assert.equal(record.code, 'RESULT_SAVE_FAILED');
    await rejectsCode(() => ready.engine.prepareApply(ready.started.id, { windowId: 'w' }), 'APPLY_UNCERTAIN');
    const restarted = createWorkflowEngine({ userDataDir, gateway: createScriptedGateway() });
    const loaded = restarted.getRun(ready.started.id);
    assert.equal(loaded.decision.kind, 'uncertain');
    assert.equal(loaded.extension.application.code, 'RESULT_SAVE_FAILED');
    await rejectsCode(() => restarted.prepareApply(ready.started.id, { windowId: 'w' }), 'APPLY_UNCERTAIN');
    await rejectsCode(() => restarted.apply(ready.started.id), 'TICKET_INVALID');
    assert.equal(counting.counts.applyBytes, 1);

    // Case 2: both the applied save and the uncertain save fail; disk keeps 'writing' and restart turns it into uncertain.
    const root2 = makeTempDir();
    const userDataDir2 = path.join(root2, 'userdata');
    const instrumented2 = createInstrumentedStore(userDataDir2);
    const counting2 = createCountingGit();
    const ready2 = await setupReadyRun({
      root: root2,
      userDataName: 'userdata',
      store: instrumented2.store,
      git: counting2.git
    });
    const prepared2 = await ready2.engine.prepareApply(ready2.started.id, { windowId: 'w' });
    instrumented2.control.failPredicate = (_run, state, info) => {
      if (state === 'applied') {
        return true;
      }
      if (state === 'uncertain' && Array.isArray(info.saveStrictCalls) && info.saveStrictCalls.includes('writing')) {
        return true;
      }
      return false;
    };
    await rejectsCode(
      () => ready2.engine.apply(ready2.started.id, { ticket: prepared2.ticket, acknowledged: [] }, { windowId: 'w' }),
      'APPLY_UNCERTAIN'
    );
    assert.equal(counting2.counts.applyBytes, 1);
    assert.match(fs.readFileSync(path.join(ready2.repo, 'a.txt'), 'utf8'), /line two changed/);
    const inMemory = ready2.engine.getRun(ready2.started.id);
    assert.equal(inMemory.decision.kind, 'uncertain');
    assert.equal(inMemory.extension.application.code, 'RESULT_SAVE_FAILED');
    const runDir2 = path.join(userDataDir2, 'workflows', 'runs', ready2.started.id);
    const disk = JSON.parse(fs.readFileSync(path.join(runDir2, 'run.json'), 'utf8'));
    assert.equal(disk.extension.application.state, 'writing');
    const restarted2 = createWorkflowEngine({ userDataDir: userDataDir2, gateway: createScriptedGateway() });
    const loaded2 = restarted2.getRun(ready2.started.id);
    assert.equal(loaded2.decision.kind, 'uncertain');
    assert.equal(loaded2.extension.application.state, 'uncertain');
    assert.equal(loaded2.extension.application.code, 'APPLY_INTERRUPTED');
    const persisted2 = JSON.parse(fs.readFileSync(path.join(runDir2, 'run.json'), 'utf8'));
    assert.equal(persisted2.extension.application.state, 'uncertain');
    assert.equal(persisted2.extension.application.code, 'APPLY_INTERRUPTED');
    await rejectsCode(() => restarted2.prepareApply(ready2.started.id, { windowId: 'w' }), 'APPLY_UNCERTAIN');
  });

  // ---------------------------------------------------------------------------
  // B10 · legacy history, appliedAt, corrupt JSON, interrupted running, missing hash
  // ---------------------------------------------------------------------------
  await test('B10: legacy, applied, corrupt, interrupted and hashless runs load safely', async () => {
    const root = makeTempDir();
    const userDataDir = path.join(root, 'userdata');
    const runsDir = path.join(userDataDir, 'workflows', 'runs');
    fs.mkdirSync(runsDir, { recursive: true });
    const repoDir = path.join(root, 'repo');
    const patchText = 'diff --git a/old.txt b/old.txt\n--- a/old.txt\n+++ b/old.txt\n@@ -1 +1 @@\n-old\n+new\n';
    const writeRun = (id, runObject, patchContent) => {
      const dir = path.join(runsDir, id);
      fs.mkdirSync(dir, { recursive: true });
      if (runObject !== undefined) {
        fs.writeFileSync(path.join(dir, 'run.json'), typeof runObject === 'string' ? runObject : JSON.stringify(runObject, null, 2), 'utf8');
      }
      if (patchContent !== undefined) {
        fs.writeFileSync(path.join(dir, 'diff.patch'), patchContent);
      }
    };

    const legacyBase = {
      id: 'run-legacy',
      objective: 'Legacy objective',
      cwd: repoDir,
      workspaceDir: repoDir,
      repoRoot: repoDir,
      isolation: 'worktree',
      useWorktree: true,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: 'node check.js',
      maxFixRounds: 2,
      status: 'completed',
      phase: 'done',
      startedAt: 1000,
      endedAt: 2000,
      hasDiff: true,
      diffStat: 'old.txt | 2 +-',
      stages: [
        { id: 's1', kind: 'implement', agent: 'codex', status: 'completed', startedAt: 1100, endedAt: 1200 },
        { id: 's2', kind: 'review', agent: 'kimi', status: 'completed', verdict: 'PASS', startedAt: 1300, endedAt: 1400 },
        { id: 's3', kind: 'test', agent: 'shell', status: 'completed', exitCode: 0, startedAt: 1500, endedAt: 1600 }
      ],
      artifacts: { diff: 'diff.patch' },
      revision: 2
    };
    writeRun('run-legacy', legacyBase, patchText);

    const legacyApplied = { ...legacyBase, id: 'run-legacy-applied', appliedAt: 3000, revision: 3 };
    writeRun('run-legacy-applied', legacyApplied, patchText);

    // Schema v2 record without a reliable patch hash.
    const noHashPatch = Buffer.from(patchText, 'utf8');
    const noHashRun = {
      id: 'run-nohash',
      objective: 'Old artifact without hash',
      cwd: repoDir,
      workspaceDir: repoDir,
      repoRoot: repoDir,
      isolation: 'worktree',
      useWorktree: true,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'kimi' },
      testCommand: '',
      maxFixRounds: 0,
      status: 'completed',
      phase: 'done',
      startedAt: 4000,
      endedAt: 5000,
      stages: [
        { id: 's1', kind: 'implement', agent: 'codex', status: 'completed' },
        { id: 's2', kind: 'review', agent: 'kimi', status: 'completed', verdict: 'PASS' }
      ],
      artifacts: { diff: 'diff.patch' },
      extension: {
        schemaVersion: 2,
        revision: 1,
        checks: { review: 'required', test: 'skipped' },
        source: { root: repoDir, relativeCwd: '', head: 'b'.repeat(40), ref: 'main', worktreeRoot: path.join(root, 'wt') },
        patch: {
          bytes: noHashPatch.length,
          complete: true,
          baseHead: 'b'.repeat(40),
          paths: [{ status: 'M', code: 'M', oldPath: 'old.txt', newPath: 'old.txt' }],
          stats: { files: 1, adds: 1, dels: 1 },
          artifact: 'diff.patch'
        }
      }
    };
    writeRun('run-nohash', noHashRun, noHashPatch);

    // Run still marked running at restart.
    const interrupted = {
      id: 'run-interrupted',
      objective: 'Interrupted run',
      cwd: repoDir,
      workspaceDir: repoDir,
      isolation: 'worktree',
      status: 'running',
      phase: 'implement',
      startedAt: 6000,
      stages: [{ id: 's1', kind: 'implement', agent: 'codex', status: 'running', startedAt: 6100 }],
      revision: 1
    };
    writeRun('run-interrupted', interrupted);

    // Run stuck in the writing state at restart.
    const writingRun = {
      id: 'run-writing',
      objective: 'Writing interrupted',
      cwd: repoDir,
      workspaceDir: repoDir,
      repoRoot: repoDir,
      isolation: 'worktree',
      useWorktree: true,
      roles: { planner: 'none', implementer: 'codex', reviewer: 'none' },
      testCommand: '',
      maxFixRounds: 0,
      status: 'completed',
      phase: 'done',
      startedAt: 7000,
      endedAt: 8000,
      stages: [
        { id: 's1', kind: 'implement', agent: 'codex', status: 'completed' }
      ],
      extension: {
        schemaVersion: 2,
        revision: 2,
        checks: { review: 'skipped', test: 'skipped' },
        source: { root: repoDir, relativeCwd: '', head: 'c'.repeat(40), ref: 'main', worktreeRoot: path.join(root, 'wt2') },
        patch: {
          sha256: 'd'.repeat(64),
          bytes: patchText.length,
          complete: true,
          baseHead: 'c'.repeat(40),
          paths: [{ status: 'M', code: 'M', oldPath: 'old.txt', newPath: 'old.txt' }],
          stats: { files: 1, adds: 1, dels: 1 },
          artifact: 'diff.patch'
        },
        application: { state: 'writing', attemptId: 'apply-old', patchHash: 'd'.repeat(64), time: 8100 }
      }
    };
    writeRun('run-writing', writingRun, patchText);

    // Corrupt JSON file in its own directory.
    writeRun('run-corrupt', '{ definitely not valid json', undefined);

    const engine = createWorkflowEngine({ userDataDir, gateway: createScriptedGateway() });
    const state = engine.getState();
    assert.equal(state.runs.length, 5);
    assert.equal(engine.getRun('run-corrupt'), null);
    assert.equal(engine.getRun('run-legacy') !== null, true);

    // Legacy run: read-only diff and history banner, no apply, config reusable.
    const legacy = engine.getRun('run-legacy');
    assert.equal(legacy.status, 'completed');
    assert.equal(legacy.decision.kind, 'blocked');
    assert.deepEqual(legacy.decision.reasons, ['HISTORY_UNAVAILABLE']);
    assert.equal(legacy.decision.legacy, true);
    assert.equal(legacy.objective, 'Legacy objective');
    assert.equal(legacy.cwd, repoDir);
    assert.deepEqual(legacy.roles, legacyBase.roles);
    assert.equal(legacy.testCommand, 'node check.js');
    assert.equal(legacy.maxFixRounds, 2);
    const legacyDiff = engine.getDiffInfo('run-legacy');
    assert.equal(legacyDiff.available, true);
    assert.equal(legacyDiff.reason, 'OK');
    assert.equal(legacyDiff.legacy, true);
    assert.equal(legacyDiff.readOnly, true);
    assert.ok(legacyDiff.notes.includes('legacy_diff_readonly'));
    assert.match(legacyDiff.text, /\+new/);
    await rejectsCode(
      () => engine.prepareApply('run-legacy', { windowId: 'w' }),
      'HISTORY_UNAVAILABLE',
      /historical run has no verifiable patch evidence/i
    );
    await rejectsCode(() => engine.apply('run-legacy'), 'TICKET_INVALID');

    // Legacy applied run: existing success fact is preserved.
    const legacyAppliedRun = engine.getRun('run-legacy-applied');
    assert.equal(legacyAppliedRun.appliedAt, 3000);
    assert.equal(legacyAppliedRun.decision.kind, 'applied');
    assert.equal(legacyAppliedRun.decision.legacy, true);
    const appliedDiff = engine.getDiffInfo('run-legacy-applied');
    assert.equal(appliedDiff.readOnly, true);
    assert.equal(appliedDiff.legacy, true);
    await rejectsCode(
      () => engine.prepareApply('run-legacy-applied', { windowId: 'w' }),
      'ALREADY_APPLIED',
      /already applied/i
    );

    // Hashless artifact: read-only display, history error, never applyable.
    const noHash = engine.getRun('run-nohash');
    assert.equal(noHash.decision.kind, 'blocked');
    assert.ok(noHash.decision.reasons.includes('HISTORY_UNAVAILABLE'));
    const noHashDiff = engine.getDiffInfo('run-nohash');
    assert.equal(noHashDiff.available, true);
    assert.equal(noHashDiff.readOnly, true);
    assert.equal(noHashDiff.legacy, true);
    assert.ok(noHashDiff.notes.includes('unverified_patch'));
    assert.match(noHashDiff.text, /\+new/);
    await rejectsCode(
      () => engine.prepareApply('run-nohash', { windowId: 'w' }),
      'HISTORY_UNAVAILABLE'
    );

    // Interrupted running run becomes failed with a truthful reason.
    const interruptedRun = engine.getRun('run-interrupted');
    assert.equal(interruptedRun.status, 'failed');
    assert.match(interruptedRun.error, /Interrupted by app restart/i);
    assert.equal(interruptedRun.stages[0].status, 'failed');
    assert.match(interruptedRun.stages[0].error, /Interrupted by app restart/i);
    const interruptedSaved = JSON.parse(
      fs.readFileSync(path.join(runsDir, 'run-interrupted', 'run.json'), 'utf8')
    );
    assert.equal(interruptedSaved.status, 'failed');
    await rejectsCode(() => engine.prepareApply('run-interrupted', { windowId: 'w' }), 'NOT_ELIGIBLE');

    // Writing state becomes uncertain at restart and cannot be re-applied.
    const writingLoaded = engine.getRun('run-writing');
    assert.equal(writingLoaded.decision.kind, 'uncertain');
    assert.equal(writingLoaded.extension.application.state, 'uncertain');
    assert.equal(writingLoaded.extension.application.code, 'APPLY_INTERRUPTED');
    const writingSaved = JSON.parse(fs.readFileSync(path.join(runsDir, 'run-writing', 'run.json'), 'utf8'));
    assert.equal(writingSaved.extension.application.state, 'uncertain');
    assert.equal(writingSaved.extension.application.code, 'APPLY_INTERRUPTED');
    await rejectsCode(() => engine.prepareApply('run-writing', { windowId: 'w' }), 'APPLY_UNCERTAIN');
  });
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
    console.log(`workflow-tests-ok (${passed} tests)`);
    process.exit(0);
  })
  .catch((error) => {
    cleanup();
    console.error(error);
    process.exit(1);
  });