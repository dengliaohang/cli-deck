const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { killProcessTree } = require('../gateway/process');
const workflowGit = require('./git');
const { WorkflowStore } = require('./store');

const AGENT_IDS = ['claude', 'codex', 'kimi', 'opencode'];
const MAX_DIFF_PROMPT_CHARS = 60000;
const MAX_TEST_OUTPUT_CHARS = 2 * 1024 * 1024;

class CancelledError extends Error {
  constructor(message = 'Workflow cancelled.') {
    super(message);
    this.name = 'CancelledError';
  }
}

function summarizeOutput(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function truncate(text, max) {
  const value = String(text || '');
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, max)}\n\n[truncated ${value.length - max} characters]`;
}

function parseVerdict(text) {
  const matches = [...String(text || '').matchAll(/VERDICT\s*:\s*(PASS|FAIL)\b/gi)];
  if (matches.length === 0) {
    return '';
  }
  return matches[matches.length - 1][1].toUpperCase();
}

function buildPlanPrompt(run) {
  return `You are the planning agent in an automated multi-agent workflow.

Objective:
${run.objective}

Repository: ${run.workspaceDir}

Inspect the repository as needed and produce a concrete implementation plan in Markdown:
- key files to change
- step-by-step changes
- verification steps

Do not modify files. Do not ask questions. Output only the plan.`;
}

function buildImplementPrompt(run, planText) {
  const planPart = planText ? `\nPlan:\n${planText}\n` : '\n';
  return `You are the implementer in an automated multi-agent workflow.

Objective:
${run.objective}
${planPart}
Work directly in the repository at ${run.workspaceDir}. Implement the objective now. You may edit files and run commands. Work autonomously; do not ask questions. Do not create git commits. When finished, briefly summarize what changed and any concerns.`;
}

function buildReviewPrompt(run, planText, diffText) {
  const planPart = planText ? `\nPlan:\n${planText}\n` : '\n';
  const hasDiff = Boolean(String(diffText || '').trim());
  const diffBlock = hasDiff
    ? `\`\`\`diff\n${truncate(diffText, MAX_DIFF_PROMPT_CHARS)}\n\`\`\``
    : '(no git diff was detected; inspect the repository state directly if needed)';
  return `You are the reviewer in an automated multi-agent workflow.

Objective:
${run.objective}
${planPart}
Review the implementation for correctness, completeness, regressions, and edge cases. Inspect repository files as needed.

Current git diff:
${diffBlock}

Provide concise, actionable feedback.
End your response with exactly one line:
VERDICT: PASS
or
VERDICT: FAIL`;
}

function buildFixPrompt(run, reviewText) {
  return `The reviewer requested changes to your implementation. Fix the issues below in the repository at ${run.workspaceDir}. Work autonomously; do not ask questions. Do not create git commits.

Original objective:
${run.objective}

Reviewer feedback:
${reviewText}

When finished, briefly summarize the fixes.`;
}

function createWorkflowEngine(options = {}) {
  const userDataDir = options.userDataDir;
  const gateway = options.gateway;
  const git = options.git || workflowGit;
  const store = options.store || new WorkflowStore({ userDataDir });
  const onState = typeof options.onState === 'function' ? options.onState : () => {};
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};

  const runs = new Map();
  const activeRuns = new Map();
  let initialized = false;

  function snapshot(run) {
    return JSON.parse(JSON.stringify(run));
  }

  function emitState(run) {
    try {
      onState(snapshot(run));
    } catch {
      // UI errors must not break workflow execution
    }
  }

  function emitEvent(runId, stage, event) {
    try {
      onEvent({
        runId,
        stageId: stage?.id || null,
        stageKind: stage?.kind || null,
        agent: event?.agent || stage?.agent || null,
        event
      });
    } catch {
      // ignore listener errors
    }
  }

  function persist(run) {
    try {
      store.save(run);
    } catch {
      // persistence failures should not stop an in-flight workflow
    }
  }

  function updateRun(run) {
    persist(run);
    emitState(run);
  }

  function publicStage(stage) {
    return {
      id: stage.id,
      kind: stage.kind,
      agent: stage.agent,
      status: stage.status,
      attempt: stage.attempt || 0,
      round: stage.round || 0,
      verdict: stage.verdict || '',
      exitCode: stage.exitCode ?? null
    };
  }

  function normalizeRun(raw) {
    const run = raw && typeof raw === 'object' ? raw : {};
    run.id = run.id || `run-${Date.now().toString(36)}`;
    run.objective = String(run.objective || '');
    run.cwd = run.cwd || '';
    run.workspaceDir = run.workspaceDir || run.cwd;
    run.repoRoot = run.repoRoot || null;
    run.isolation = run.isolation || 'none';
    run.worktreePath = run.worktreePath || '';
    run.branch = run.branch || '';
    run.useWorktree = run.useWorktree !== false;
    run.roles = run.roles || { planner: 'none', implementer: 'claude', reviewer: 'none' };
    run.testCommand = String(run.testCommand || '');
    run.maxFixRounds = Number.isFinite(Number(run.maxFixRounds)) ? Number(run.maxFixRounds) : 1;
    run.status = run.status || 'failed';
    run.phase = run.phase || 'done';
    run.startedAt = run.startedAt || Date.now();
    run.endedAt = run.endedAt ?? null;
    run.error = run.error || '';
    run.stages = Array.isArray(run.stages) ? run.stages : [];
    run.nextStageNumber = Number(run.nextStageNumber) || run.stages.length + 1;
    run.diffStat = run.diffStat || '';
    run.hasDiff = Boolean(run.hasDiff);
    run.testOutput = run.testOutput || '';
    run.appliedAt = run.appliedAt ?? null;
    run.artifacts = run.artifacts || {};
    return run;
  }

  function init() {
    if (initialized) {
      return;
    }
    initialized = true;
    const loaded = store.loadAll();
    for (const raw of loaded) {
      const run = normalizeRun(raw);
      if (run.status === 'running') {
        run.status = 'failed';
        run.error = 'Interrupted by app restart.';
        run.endedAt = run.endedAt || Date.now();
        for (const stage of run.stages) {
          if (stage.status === 'running') {
            stage.status = 'failed';
            stage.error = stage.error || 'Interrupted by app restart.';
            stage.endedAt = dateOrNow(stage.endedAt);
          }
        }
        persist(run);
      }
      runs.set(run.id, run);
    }
  }

  function dateOrNow(value) {
    return value || Date.now();
  }

  function normalizeRole(value, fallback = 'none') {
    const resolved = String(value ?? '').trim();
    if (!resolved) {
      return fallback;
    }
    if (resolved === 'none') {
      return 'none';
    }
    if (!AGENT_IDS.includes(resolved)) {
      throw new Error(`Unknown agent: ${resolved}`);
    }
    return resolved;
  }

  function addStage(run, kind, agent, extra = {}) {
    const number = run.nextStageNumber || 1;
    run.nextStageNumber = number + 1;
    const stage = {
      id: `stage-${number}`,
      kind,
      agent,
      status: 'pending',
      startedAt: null,
      endedAt: null,
      prompt: '',
      output: '',
      summary: '',
      error: '',
      verdict: '',
      stopReason: '',
      exitCode: null,
      artifact: '',
      attempt: 0,
      round: 0,
      ...extra
    };
    run.stages.push(stage);
    return stage;
  }

  function startStage(run, stage, prompt) {
    stage.status = 'running';
    stage.startedAt = Date.now();
    stage.prompt = prompt;
    stage.error = '';
    run.phase = stage.kind;
    updateRun(run);
    emitEvent(run.id, stage, {
      type: 'stage_started',
      stage: publicStage(stage),
      summary: summarizeOutput(prompt)
    });
  }

  function checkCancelled(ctx) {
    if (ctx.cancelRequested) {
      throw new CancelledError();
    }
  }

  async function openSession(run, ctx, stage, agentId) {
    const session = await gateway.createSession({
      agentId,
      cwd: run.workspaceDir,
      permissionMode: 'auto',
      onEvent: (event) => {
        emitEvent(run.id, stage, event);
      }
    });
    ctx.sessions.add(session);
    ctx.currentSession = session;
    return session;
  }

  async function closeSession(ctx, session) {
    if (!session) {
      return;
    }
    if (ctx.currentSession === session) {
      ctx.currentSession = null;
    }
    ctx.sessions.delete(session);
    try {
      await session.close();
    } catch {
      // ignore close errors
    }
  }

  async function promptStage(run, ctx, stage, session, prompt) {
    const result = await session.prompt(prompt);
    if (ctx.cancelRequested || result?.cancelled || result?.stopReason === 'cancelled') {
      throw new CancelledError();
    }
    stage.output = typeof result?.text === 'string' ? result.text : '';
    stage.summary = summarizeOutput(stage.output);
    stage.stopReason = result?.stopReason || '';
    stage.status = 'completed';
    stage.endedAt = Date.now();
    if (stage.artifact) {
      store.writeArtifact(run.id, stage.artifact, stage.output);
      run.artifacts[stage.kind === 'review' ? `review${stage.attempt || ''}` : stage.kind === 'fix' ? `fix${stage.round || ''}` : stage.kind] = stage.artifact;
    }
    updateRun(run);
    emitEvent(run.id, stage, { type: 'stage_completed', stage: publicStage(stage) });
    return result;
  }

  async function prepareWorkspace(run) {
    let repo = false;
    try {
      repo = await git.isGitRepo(run.cwd);
    } catch {
      repo = false;
    }
    run.workspaceDir = run.cwd;
    run.repoRoot = null;
    run.worktreePath = '';
    run.branch = '';
    run.isolation = 'none';

    if (repo && run.useWorktree) {
      const root = await git.getRepoRoot(run.cwd);
      run.repoRoot = root;
      if (!(await git.hasHead(root))) {
        throw new Error(
          'Repository has no commits yet; cannot create a git worktree. Uncheck worktree isolation to run directly.'
        );
      }
      const worktreePath = path.join(store.worktreesDir, run.id);
      const branch = `cli-deck/${run.id}`;
      await git.createWorktree(root, worktreePath, branch);
      run.isolation = 'worktree';
      run.worktreePath = worktreePath;
      run.workspaceDir = worktreePath;
      run.branch = branch;
    } else if (repo) {
      run.repoRoot = await git.getRepoRoot(run.cwd);
      run.workspaceDir = run.cwd;
    } else {
      run.workspaceDir = run.cwd;
    }

    run.phase = 'workspace';
    updateRun(run);
    emitEvent(run.id, null, {
      type: 'workspace_ready',
      isolation: run.isolation,
      workspaceDir: run.workspaceDir,
      worktreePath: run.worktreePath,
      branch: run.branch
    });
  }

  async function captureDiffForRun(run) {
    if (!run.repoRoot) {
      run.diffStat = '';
      run.hasDiff = false;
      return;
    }
    const result = await git.captureDiff(run.workspaceDir);
    if (!result.ok) {
      if (run.isolation === 'worktree') {
        throw new Error(`Failed to capture git diff: ${result.error}`);
      }
      run.diffStat = '';
      run.hasDiff = false;
      persist(run);
      return;
    }
    store.writeArtifact(run.id, 'diff.patch', result.diff);
    run.artifacts.diff = 'diff.patch';
    run.diffStat = result.stat || '';
    run.hasDiff = Boolean(result.diff.trim());
    updateRun(run);
    emitEvent(run.id, null, {
      type: 'diff_updated',
      stat: run.diffStat,
      hasDiff: run.hasDiff
    });
  }

  function runTestCommand(run, ctx, command) {
    return new Promise((resolve) => {
      let child;
      try {
        child = require('node:child_process').spawn(command, {
          cwd: run.workspaceDir,
          env: process.env,
          shell: true,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        });
      } catch (error) {
        resolve({ exitCode: null, output: '', cancelled: false, error: error.message });
        return;
      }
      ctx.testChild = child;
      let output = '';
      let settled = false;
      let timedOut = false;
      const append = (chunk) => {
        if (output.length < MAX_TEST_OUTPUT_CHARS) {
          output += chunk.toString();
        }
      };
      child.stdout.on('data', append);
      child.stderr.on('data', append);
      const timer = setTimeout(() => {
        timedOut = true;
        killProcessTree(child);
      }, 10 * 60 * 1000);
      const finish = (result) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (ctx.testChild === child) {
          ctx.testChild = null;
        }
        resolve(result);
      };
      child.on('error', (error) => {
        finish({ exitCode: null, output, cancelled: false, error: error.message });
      });
      child.on('exit', (code) => {
        finish({
          exitCode: code,
          output,
          cancelled: ctx.cancelRequested,
          error: timedOut ? 'Test command timed out after 10 minutes.' : ''
        });
      });
      if (ctx.cancelRequested) {
        killProcessTree(child);
      }
    });
  }

  async function runWorkflow(run, ctx) {
    try {
      checkCancelled(ctx);
      await prepareWorkspace(run);
      checkCancelled(ctx);

      let planText = '';
      if (run.roles.planner !== 'none') {
        const stage = addStage(run, 'plan', run.roles.planner, { artifact: 'plan.md' });
        const prompt = buildPlanPrompt(run);
        startStage(run, stage, prompt);
        ctx.currentStage = stage;
        const session = await openSession(run, ctx, stage, run.roles.planner);
        try {
          checkCancelled(ctx);
          await promptStage(run, ctx, stage, session, prompt);
          planText = stage.output;
        } finally {
          await closeSession(ctx, session);
        }
      }
      checkCancelled(ctx);

      const implStage = addStage(run, 'implement', run.roles.implementer, { artifact: 'implement.md' });
      const implPrompt = buildImplementPrompt(run, planText);
      startStage(run, implStage, implPrompt);
      ctx.currentStage = implStage;
      const implementer = await openSession(run, ctx, implStage, run.roles.implementer);
      checkCancelled(ctx);
      await promptStage(run, ctx, implStage, implementer, implPrompt);
      checkCancelled(ctx);
      await captureDiffForRun(run);
      checkCancelled(ctx);

      if (run.roles.reviewer !== 'none') {
        let round = 0;
        for (;;) {
          checkCancelled(ctx);
          const diff = store.readArtifact(run.id, 'diff.patch');
          const reviewAttempt = round + 1;
          const reviewStage = addStage(run, 'review', run.roles.reviewer, {
            attempt: reviewAttempt,
            artifact: `review-${reviewAttempt}.md`
          });
          const reviewPrompt = buildReviewPrompt(run, planText, diff);
          startStage(run, reviewStage, reviewPrompt);
          ctx.currentStage = reviewStage;
          const reviewer = await openSession(run, ctx, reviewStage, run.roles.reviewer);
          let reviewText = '';
          try {
            checkCancelled(ctx);
            const result = await promptStage(run, ctx, reviewStage, reviewer, reviewPrompt);
            reviewText = result?.text || '';
          } finally {
            await closeSession(ctx, reviewer);
          }
          const verdict = parseVerdict(reviewText);
          reviewStage.verdict = verdict || 'missing';
          persist(run);
          emitState(run);

          if (verdict === 'PASS') {
            break;
          }
          if (verdict !== 'FAIL') {
            run.status = 'needs_review';
            run.error = 'Reviewer did not end with VERDICT: PASS or VERDICT: FAIL.';
            run.endedAt = Date.now();
            updateRun(run);
            emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
            return;
          }
          if (round >= run.maxFixRounds) {
            run.status = 'needs_review';
            run.error = `Reviewer requested changes after ${reviewAttempt} review round(s).`;
            run.endedAt = Date.now();
            updateRun(run);
            emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
            return;
          }
          round += 1;
          const fixStage = addStage(run, 'fix', run.roles.implementer, {
            round,
            artifact: `fix-${round}.md`
          });
          const fixPrompt = buildFixPrompt(run, reviewText);
          startStage(run, fixStage, fixPrompt);
          ctx.currentStage = fixStage;
          checkCancelled(ctx);
          await promptStage(run, ctx, fixStage, implementer, fixPrompt);
          checkCancelled(ctx);
          await captureDiffForRun(run);
        }
      }

      checkCancelled(ctx);
      if (run.testCommand) {
        const testStage = addStage(run, 'test', 'shell', { artifact: 'test.log' });
        startStage(run, testStage, run.testCommand);
        ctx.currentStage = testStage;
        const result = await runTestCommand(run, ctx, run.testCommand);
        testStage.output = result.output;
        testStage.exitCode = result.exitCode;
        if (ctx.cancelRequested || result.cancelled) {
          throw new CancelledError();
        }
        run.testOutput = result.output;
        store.writeArtifact(run.id, 'test.log', result.output);
        if (result.error) {
          testStage.status = 'failed';
          testStage.error = result.error;
          testStage.endedAt = Date.now();
          updateRun(run);
          emitEvent(run.id, testStage, { type: 'stage_failed', stage: publicStage(testStage) });
          run.status = 'failed';
          run.error = result.error;
          run.endedAt = Date.now();
          updateRun(run);
          emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
          return;
        }
        testStage.status = result.exitCode === 0 ? 'completed' : 'failed';
        testStage.endedAt = Date.now();
        if (result.exitCode !== 0) {
          testStage.error = `Test command exited with code ${result.exitCode}.`;
        }
        updateRun(run);
        emitEvent(run.id, testStage, {
          type: testStage.status === 'failed' ? 'stage_failed' : 'stage_completed',
          stage: publicStage(testStage)
        });
        if (result.exitCode !== 0) {
          run.status = 'failed';
          run.error = testStage.error;
          run.endedAt = Date.now();
          updateRun(run);
          emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
          return;
        }
      }

      checkCancelled(ctx);
      run.status = 'completed';
      run.phase = 'done';
      run.error = '';
      run.endedAt = Date.now();
      updateRun(run);
      emitEvent(run.id, null, { type: 'run_completed', status: 'completed', error: '' });
    } catch (error) {
      const cancelled = error instanceof CancelledError || ctx.cancelRequested;
      const stage = ctx.currentStage;
      if (stage && ['running', 'pending'].includes(stage.status)) {
        stage.status = cancelled ? 'cancelled' : 'failed';
        stage.endedAt = Date.now();
        if (!cancelled) {
          stage.error = error?.message || String(error);
        }
        emitEvent(run.id, stage, {
          type: cancelled ? 'stage_cancelled' : 'stage_failed',
          stage: publicStage(stage)
        });
      }
      run.status = cancelled ? 'cancelled' : 'failed';
      run.error = cancelled ? '' : error?.message || String(error);
      run.phase = 'done';
      run.endedAt = Date.now();
      updateRun(run);
      emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
    } finally {
      for (const session of Array.from(ctx.sessions)) {
        await closeSession(ctx, session);
      }
      activeRuns.delete(run.id);
    }
  }

  async function start(input = {}) {
    const objective = String(input.objective || '').trim();
    if (!objective) {
      throw new Error('Objective is required.');
    }
    const rawCwd = String(input.cwd || '').trim();
    if (!rawCwd) {
      throw new Error('Project directory is required.');
    }
    const cwd = path.resolve(rawCwd);
    let stat;
    try {
      stat = fs.statSync(cwd);
    } catch {
      throw new Error('Project directory does not exist.');
    }
    if (!stat.isDirectory()) {
      throw new Error('Project directory does not exist.');
    }

    const rawRoles = input.roles || {};
    const planner = normalizeRole(rawRoles.planner, 'none');
    const reviewer = normalizeRole(rawRoles.reviewer, 'none');
    const implementer = normalizeRole(rawRoles.implementer, '');
    if (!implementer || implementer === 'none') {
      throw new Error('Implementer agent is required.');
    }
    const testCommand = String(input.testCommand || '').trim();
    const parsedRounds = Number(input.maxFixRounds);
    const maxFixRounds = Number.isFinite(parsedRounds)
      ? Math.max(0, Math.min(5, Math.floor(parsedRounds)))
      : 1;
    const useWorktree = input.useWorktree !== false;

    const now = Date.now();
    const runId = `run-${now.toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const run = normalizeRun({
      id: runId,
      objective,
      cwd,
      workspaceDir: cwd,
      useWorktree,
      roles: { planner, implementer, reviewer },
      testCommand,
      maxFixRounds,
      status: 'running',
      phase: 'prepare',
      startedAt: now,
      endedAt: null,
      stages: []
    });
    runs.set(run.id, run);
    const ctx = {
      cancelRequested: false,
      sessions: new Set(),
      currentStage: null,
      currentSession: null,
      testChild: null
    };
    activeRuns.set(run.id, ctx);
    updateRun(run);
    runWorkflow(run, ctx).catch((error) => {
      if (runs.get(run.id)?.status === 'running') {
        const failed = runs.get(run.id);
        failed.status = 'failed';
        failed.error = error?.message || String(error);
        failed.endedAt = Date.now();
        updateRun(failed);
      }
      activeRuns.delete(run.id);
    });
    return snapshot(run);
  }

  function cancel(runId) {
    const run = runs.get(runId);
    if (!run) {
      return { ok: false, error: 'Run not found.' };
    }
    const ctx = activeRuns.get(runId);
    if (!ctx || run.status !== 'running') {
      return { ok: false, error: 'Run is not active.' };
    }
    if (ctx.cancelRequested) {
      return { ok: true };
    }
    ctx.cancelRequested = true;
    emitEvent(run.id, ctx.currentStage, {
      type: 'log',
      level: 'warn',
      message: 'Cancellation requested.'
    });
    if (ctx.currentSession) {
      Promise.resolve(ctx.currentSession.cancel()).catch(() => {});
    }
    if (ctx.testChild) {
      killProcessTree(ctx.testChild);
    }
    return { ok: true };
  }

  async function apply(runId) {
    const run = runs.get(runId);
    if (!run) {
      throw new Error('Run not found.');
    }
    if (run.status === 'running') {
      throw new Error('Wait for the workflow to finish before applying.');
    }
    if (run.appliedAt) {
      throw new Error('This patch was already applied.');
    }
    if (run.isolation !== 'worktree' || !run.repoRoot) {
      throw new Error('This run did not use git worktree isolation; there is no patch to apply.');
    }
    const patchPath = store.artifactPath(run.id, 'diff.patch');
    if (!fs.existsSync(patchPath) || fs.statSync(patchPath).size === 0) {
      throw new Error('This run produced no changes to apply.');
    }
    await git.applyPatch(run.repoRoot, patchPath);
    run.appliedAt = Date.now();
    updateRun(run);
    emitEvent(run.id, null, { type: 'run_applied', appliedAt: run.appliedAt });
    return { ok: true, appliedAt: run.appliedAt };
  }

  function getState() {
    const list = Array.from(runs.values()).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    return { runs: list.map(snapshot) };
  }

  function getDiff(runId) {
    if (!runs.has(runId)) {
      return '';
    }
    return store.readArtifact(runId, 'diff.patch');
  }

  async function shutdown() {
    for (const [runId, ctx] of activeRuns) {
      ctx.cancelRequested = true;
      if (ctx.currentSession) {
        Promise.resolve(ctx.currentSession.cancel()).catch(() => {});
      }
      if (ctx.testChild) {
        killProcessTree(ctx.testChild);
      }
      const run = runs.get(runId);
      if (run && run.status === 'running') {
        const stage = ctx.currentStage;
        if (stage && stage.status === 'running') {
          stage.status = 'failed';
          stage.error = 'App closed before completion.';
          stage.endedAt = Date.now();
        }
        run.status = 'failed';
        run.error = 'App closed before completion.';
        run.phase = 'done';
        run.endedAt = Date.now();
        persist(run);
      }
    }
    activeRuns.clear();
  }

  init();

  return {
    start,
    cancel,
    apply,
    getState,
    getDiff,
    getRun: (runId) => {
      const run = runs.get(runId);
      return run ? snapshot(run) : null;
    },
    shutdown,
    parseVerdict,
    AGENT_IDS
  };
}

module.exports = { createWorkflowEngine, parseVerdict, AGENT_IDS };