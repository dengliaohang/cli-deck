const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { killProcessTree } = require('../gateway/process');
const workflowGit = require('./git');
const { WorkflowStore } = require('./store');
const { evaluateDecision, normalizeLoadDecision } = require('./decision');
const { createApplyService } = require('./apply-service');
const { WorkflowError, workflowError } = require('./error');

const AGENT_IDS = ['claude', 'codex', 'kimi', 'opencode'];
const MAX_DIFF_PROMPT_CHARS = 60000;
const MAX_TEST_OUTPUT_CHARS = 2 * 1024 * 1024;
const PREVIEW_TTL_MS = 5 * 60 * 1000;
const TICKET_TTL_MS = 2 * 60 * 1000;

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

function parseVerdict(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return '';
  }
  const last = lines[lines.length - 1];
  const match = last.match(/^VERDICT\s*[:：]\s*(PASS|FAIL)\s*[.。]?$/i);
  if (!match) {
    return '';
  }
  return match[1].toUpperCase();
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
  const rawDiff = String(diffText || '');
  const hasDiff = Boolean(rawDiff.trim());
  const truncated = rawDiff.length > MAX_DIFF_PROMPT_CHARS;
  const shownDiff = truncated
    ? `${rawDiff.slice(0, MAX_DIFF_PROMPT_CHARS)}\n\n[truncated ${rawDiff.length - MAX_DIFF_PROMPT_CHARS} characters]`
    : rawDiff;
  const diffBlock = hasDiff
    ? `\`\`\`diff\n${shownDiff}\n\`\`\`${truncated ? '\n\nNote: the diff above was truncated for this review. The full patch is larger than the review input limit.' : ''}`
    : '(no git diff was detected; inspect the repository state directly if needed)';
  const prompt = `You are the reviewer in an automated multi-agent workflow.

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
  return { prompt, truncated };
}

function buildFixPrompt(run, reviewText) {
  return `The reviewer requested changes to your implementation. Fix the issues below in the repository at ${run.workspaceDir}. Work autonomously; do not ask questions. Do not create git commits.

Original objective:
${run.objective}

Reviewer feedback:
${reviewText}

When finished, briefly summarize the fixes.`;
}

function hashBuffer(git, buffer) {
  if (git && typeof git.sha256Buffer === 'function') {
    return git.sha256Buffer(buffer);
  }
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createWorkflowEngine(options = {}) {
  const userDataDir = options.userDataDir;
  const gateway = options.gateway;
  const git = options.git || workflowGit;
  const store = options.store || new WorkflowStore({ userDataDir });
  const clock = typeof options.clock === 'function' ? options.clock : () => Date.now();
  const defaultWindowId = options.windowId || 'local';
  const previewTtlMs = Number(options.previewTtlMs) > 0 ? Number(options.previewTtlMs) : PREVIEW_TTL_MS;
  const ticketTtlMs = Number(options.ticketTtlMs) > 0 ? Number(options.ticketTtlMs) : TICKET_TTL_MS;
  const testTimeoutMs = Number(options.testTimeoutMs) > 0 ? Number(options.testTimeoutMs) : 10 * 60 * 1000;
  const spawnTest = typeof options.spawnTest === 'function' ? options.spawnTest : spawn;
  const testTimeoutLabel =
    testTimeoutMs % 60000 === 0 ? `${Math.round(testTimeoutMs / 60000)} minutes` : `${testTimeoutMs} ms`;
  const onState = typeof options.onState === 'function' ? options.onState : () => {};
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};

  const runs = new Map();
  const activeRuns = new Map();
  const previews = new Map();
  const patchHashCache = new Map();
  let initialized = false;
  let runCounter = 0;

  function contextWindowId(context) {
    if (context && typeof context.windowId === 'string' && context.windowId) {
      return context.windowId;
    }
    return defaultWindowId;
  }

  function revisionOf(run) {
    if (run.extension && Number.isFinite(Number(run.extension.revision))) {
      return Number(run.extension.revision);
    }
    return Number.isFinite(Number(run.revision)) ? Number(run.revision) : 1;
  }

  function bumpRevision(run) {
    const next = revisionOf(run) + 1;
    run.revision = next;
    if (run.extension && run.extension.schemaVersion === 2) {
      run.extension.revision = next;
    }
  }

  function emitState(run) {
    try {
      onState(buildSnapshot(run));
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
        stageAgent: stage?.agent || null,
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
      // general progress persistence may degrade; write intents use saveStrict
    }
  }

  function updateRun(run, options = {}) {
    if (options.bump !== false) {
      bumpRevision(run);
    }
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
    normalizeLoadDecision(run);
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
    run.stopRequested = run.status === 'running' && Boolean(run.stopRequested);
    if (!run.extension || typeof run.extension !== 'object') {
      run.extension = undefined;
      delete run.extension;
    } else if (run.extension.schemaVersion === 2) {
      if (!run.extension.checks) {
        run.extension.checks = {};
      }
      if (!run.extension.source) {
        run.extension.source = {};
      }
      if (!Number.isFinite(Number(run.extension.revision))) {
        run.extension.revision = Number(run.revision) || 1;
      }
    }
    run.revision = revisionOf(run);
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
      let dirty = false;
      if (run.status === 'running') {
        run.status = 'failed';
        run.error = 'Interrupted by app restart.';
        run.endedAt = run.endedAt || clock();
        run.stopRequested = false;
        for (const stage of run.stages) {
          if (stage.status === 'running') {
            stage.status = 'failed';
            stage.error = stage.error || 'Interrupted by app restart.';
            stage.endedAt = dateOrNow(stage.endedAt);
          }
        }
        dirty = true;
      }
      const application = run.extension && run.extension.application;
      if (application && application.state === 'writing') {
        run.extension.application = {
          ...application,
          state: 'uncertain',
          code: application.code || 'APPLY_INTERRUPTED',
          time: clock()
        };
        dirty = true;
      }
      if (dirty) {
        bumpRevision(run);
        try {
          store.saveStrict(run);
        } catch {
          // keep normalized state in memory even if save fails
        }
      }
      runs.set(run.id, run);
    }
  }

  function dateOrNow(value) {
    return value || clock();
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
      throw workflowError('AGENT_UNAVAILABLE', `Unknown agent: ${resolved}`, { agent: resolved });
    }
    return resolved;
  }

  function validateRounds(raw) {
    if (raw === undefined || raw === null || raw === '') {
      return 1;
    }
    let parsed;
    if (typeof raw === 'number') {
      parsed = raw;
    } else if (typeof raw === 'string' && /^\s*\d+\s*$/.test(raw)) {
      parsed = Number(raw);
    } else {
      parsed = NaN;
    }
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 5) {
      throw workflowError(
        'VALIDATION_ERROR',
        'Max fix rounds must be an integer between 0 and 5.',
        { field: 'maxFixRounds' }
      );
    }
    return parsed;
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
      signal: null,
      timedOut: false,
      spawnError: '',
      outputTruncated: false,
      inputTruncated: false,
      checkedPatchHash: '',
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
    stage.startedAt = clock();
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

  async function openSession(run, ctx, stage, agentId, cwd) {
    const session = await gateway.createSession({
      agentId,
      cwd: cwd || run.workspaceDir,
      permissionMode: 'auto',
      onEvent: (event) => {
        emitEvent(run.id, stage, event);
      }
    });
    ctx.sessions.add(session);
    ctx.currentSession = session;
    if (ctx.cancelRequested) {
      await closeSession(ctx, session);
      throw new CancelledError();
    }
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
    let result;
    try {
      result = await session.prompt(prompt);
    } catch (error) {
      if (ctx.cancelRequested) {
        throw new CancelledError();
      }
      throw error;
    }
    if (ctx.cancelRequested || result?.cancelled || result?.stopReason === 'cancelled') {
      throw new CancelledError();
    }
    stage.output = typeof result?.text === 'string' ? result.text : '';
    stage.summary = summarizeOutput(stage.output);
    stage.stopReason = result?.stopReason || '';
    stage.status = 'completed';
    stage.endedAt = clock();
    if (stage.artifact) {
      try {
        store.writeArtifact(run.id, stage.artifact, stage.output);
      } catch {
        // stage output remains in run.json
      }
      run.artifacts[
        stage.kind === 'review'
          ? `review${stage.attempt || ''}`
          : stage.kind === 'fix'
            ? `fix${stage.round || ''}`
            : stage.kind
      ] = stage.artifact;
    }
    updateRun(run);
    emitEvent(run.id, stage, { type: 'stage_completed', stage: publicStage(stage) });
    return result;
  }

  function workspaceSnapshot(probeData) {
    return {
      cwd: probeData.canonicalCwd,
      isGit: Boolean(probeData.isGit),
      root: probeData.root || null,
      head: probeData.head || null,
      ref: probeData.ref ?? null,
      relativeCwd: probeData.relativeCwd || ''
    };
  }

  function previewSnapshotEqual(a, b) {
    if (!a || !b) {
      return false;
    }
    return (
      a.cwd === b.cwd &&
      a.isGit === b.isGit &&
      (a.root || null) === (b.root || null) &&
      (a.head || null) === (b.head || null) &&
      (a.ref ?? null) === (b.ref ?? null) &&
      (a.relativeCwd || '') === (b.relativeCwd || '')
    );
  }

  function prunePreviews(now) {
    for (const [key, preview] of previews) {
      if (preview.expiresAt <= now || preview.consumed) {
        previews.delete(key);
      }
    }
  }

  async function inspectWorkspace(input = {}, context = {}) {
    const now = clock();
    prunePreviews(now);
    const windowId = contextWindowId(context);
    const useWorktree = input.useWorktree !== false;
    const rawCwd = typeof input.cwd === 'string' ? input.cwd.trim() : '';
    const base = {
      requestedCwd: rawCwd,
      cwd: rawCwd ? path.resolve(rawCwd) : '',
      root: null,
      relativeCwd: '',
      ref: null,
      head: null,
      shortHead: '',
      dirty: null,
      changedCount: 0,
      isGit: false,
      requestedUseWorktree: useWorktree,
      useWorktree,
      canWorktree: false,
      canDirect: false,
      modes: { worktree: false, direct: false },
      reason: null,
      probeReason: null,
      previewId: null,
      previewExpiresAt: null,
      previewTtlMs
    };

    if (!rawCwd) {
      return {
        ...base,
        reason: { code: 'CWD_REQUIRED', message: 'Project directory is required.' }
      };
    }

    let probe;
    try {
      probe = await git.probeWorkspace(rawCwd);
    } catch (error) {
      probe = {
        ok: false,
        error: { code: 'GIT_PROBE_FAILED', message: 'Unable to inspect the directory.', detail: error?.message || String(error) }
      };
    }

    if (!probe.ok) {
      const code = probe.error?.code || 'CWD_UNAVAILABLE';
      const message = probe.error?.message || 'Project directory does not exist.';
      return {
        ...base,
        cwd: code === 'CWD_UNAVAILABLE' ? base.cwd : base.cwd,
        reason: { code, message, ...(probe.error?.params ? { params: probe.error.params } : {}) }
      };
    }

    const data = probe.data;
    const canDirect = Boolean(data.canonicalCwd);
    const canWorktree = Boolean(
      data.isGit && data.worktreeAvailable && data.head && !data.reason && canDirect
    );
    const probeReason = data.reason || null;
    const snapshot = workspaceSnapshot(data);

    const result = {
      ...base,
      requestedCwd: data.requestedCwd || base.requestedCwd,
      cwd: data.canonicalCwd,
      root: data.root || null,
      relativeCwd: data.relativeCwd || '',
      ref: data.ref ?? null,
      head: data.head || null,
      shortHead: data.head ? data.head.slice(0, 7) : '',
      dirty: data.dirty,
      changedCount: data.changedCount || 0,
      isGit: Boolean(data.isGit),
      canWorktree,
      canDirect,
      modes: { worktree: canWorktree, direct: canDirect },
      probeReason
    };

    if (useWorktree) {
      if (!canWorktree) {
        const code =
          probeReason?.code ||
          (!data.isGit ? 'NOT_GIT' : !data.head ? 'NO_HEAD' : 'GIT_PROBE_FAILED');
        result.reason = { code, message: probeReason?.detail || '', ...(probeReason?.detail ? { detail: probeReason.detail } : {}) };
        return result;
      }
    } else if (!canDirect) {
      result.reason = { code: 'CWD_UNAVAILABLE', message: 'Project directory does not exist.' };
      return result;
    }

    const previewId = crypto.randomBytes(18).toString('hex');
    previews.set(previewId, {
      previewId,
      windowId,
      cwd: snapshot.cwd,
      requestedCwd: base.requestedCwd,
      useWorktree,
      snapshot,
      issuedAt: now,
      expiresAt: now + previewTtlMs,
      consumed: false
    });
    result.previewId = previewId;
    result.previewExpiresAt = now + previewTtlMs;
    return result;
  }

  function snapshotOf(run) {
    return clone(run);
  }

  function patchStatusFor(run) {
    const ext = run.extension;
    if (!ext || ext.schemaVersion !== 2 || !ext.patch) {
      return null;
    }
    // A patch without a recorded hash cannot be verified against the artifact;
    // the decision layer reports it as read-only history instead of a mismatch.
    if (!ext.patch.sha256) {
      return null;
    }
    const artifact = ext.patch.artifact || 'diff.patch';
    const stat = store.artifactStat
      ? store.artifactStat(run.id, artifact)
      : null;
    if (!stat) {
      return store.artifactExists && store.artifactExists(run.id, artifact) ? 'ok' : 'missing';
    }
    const expectedBytes = Number(ext.patch.bytes);
    if (Number.isFinite(expectedBytes) && expectedBytes > 0 && stat.size !== expectedBytes) {
      return 'changed';
    }
    const key = `${run.id}:${artifact}:${stat.size}:${stat.mtimeMs}`;
    const cached = patchHashCache.get(key);
    if (cached) {
      return cached === ext.patch.sha256 ? 'ok' : 'changed';
    }
    const buffer = store.readArtifactBuffer(run.id, artifact);
    if (!buffer) {
      return 'missing';
    }
    const actual = hashBuffer(git, buffer);
    patchHashCache.set(key, actual);
    if (patchHashCache.size > 500) {
      const firstKey = patchHashCache.keys().next().value;
      patchHashCache.delete(firstKey);
    }
    return actual === ext.patch.sha256 ? 'ok' : 'changed';
  }

  function evaluateRun(run) {
    return evaluateDecision(run, { patchStatus: patchStatusFor(run) });
  }

  function buildSnapshot(run) {
    const copy = clone(run);
    copy.revision = revisionOf(run);
    copy.decision = evaluateRun(run);
    return copy;
  }

  function getInternalRun(runId) {
    return runs.get(runId) || null;
  }

  const applyService = createApplyService({
    store,
    git,
    clock,
    ticketTtlMs,
    getRun: getInternalRun,
    evaluate: evaluateRun,
    publish: (run) => {
      bumpRevision(run);
      emitState(run);
    },
    emitEvent
  });

  async function probeAgentsAvailable() {
    if (typeof options.probeAgents === 'function') {
      return options.probeAgents();
    }
    if (gateway && typeof gateway.probeAgents === 'function') {
      return gateway.probeAgents();
    }
    return null;
  }

  async function validateAgents(roles) {
    const used = [];
    if (roles.planner !== 'none') {
      used.push({ role: 'planner', agent: roles.planner });
    }
    used.push({ role: 'implementer', agent: roles.implementer });
    if (roles.reviewer !== 'none') {
      used.push({ role: 'reviewer', agent: roles.reviewer });
    }
    let probes;
    try {
      probes = await probeAgentsAvailable();
    } catch (error) {
      throw workflowError(
        'AGENT_UNAVAILABLE',
        'Unable to probe agent availability.',
        { agents: used },
        error?.message || String(error)
      );
    }
    if (!Array.isArray(probes)) {
      // Injected gateways in tests may not implement probing.
      return;
    }
    const unavailable = [];
    for (const entry of used) {
      const probe = probes.find((item) => item && item.id === entry.agent);
      if (!probe || !probe.available) {
        unavailable.push({
          role: entry.role,
          agent: entry.agent,
          error: probe?.error || 'Agent is not installed or probe failed.'
        });
      }
    }
    if (unavailable.length > 0) {
      throw workflowError(
        'AGENT_UNAVAILABLE',
        `Agent unavailable: ${unavailable.map((item) => `${item.role}=${item.agent}`).join(', ')}`,
        { agents: unavailable },
        unavailable.map((item) => `${item.agent}: ${item.error}`).join('\n')
      );
    }
  }

  async function start(input = {}, context = {}) {
    const windowId = contextWindowId(context);
    const objective = String(input.objective || '').trim();
    if (!objective) {
      throw workflowError('OBJECTIVE_REQUIRED', 'Objective is required.', { field: 'objective' });
    }
    const rawCwd = String(input.cwd || '').trim();
    if (!rawCwd) {
      throw workflowError('CWD_REQUIRED', 'Project directory is required.', { field: 'cwd' });
    }
    const resolvedCwd = path.resolve(rawCwd);

    const rawRoles = input.roles && typeof input.roles === 'object' ? input.roles : {};
    const planner = normalizeRole(rawRoles.planner, 'none');
    const reviewer = normalizeRole(rawRoles.reviewer, 'none');
    const implementer = normalizeRole(rawRoles.implementer, '');
    if (!implementer || implementer === 'none') {
      throw workflowError('VALIDATION_ERROR', 'Implementer agent is required.', { field: 'implementer' });
    }
    const testCommand = String(input.testCommand || '').trim();
    const requestedRounds = validateRounds(input.maxFixRounds);
    const maxFixRounds = reviewer === 'none' ? 0 : requestedRounds;
    const useWorktree = input.useWorktree !== false;

    if (!useWorktree && input.directConfirmed !== true) {
      throw workflowError(
        'DIRECT_CONFIRM_REQUIRED',
        'Direct mode in the original directory must be explicitly confirmed.',
        { field: 'directConfirmed' }
      );
    }

    const now = clock();
    prunePreviews(now);

    const previewId = typeof input.previewId === 'string' ? input.previewId : '';
    let preview = previewId ? previews.get(previewId) : null;
    if (preview && (preview.windowId !== windowId || preview.consumed)) {
      preview = null;
    }
    if (preview && preview.expiresAt <= now) {
      previews.delete(previewId);
      preview = null;
    }

    if (!preview) {
      // Distinguish environment blockers from a merely stale preview for the
      // isolation path without ever falling back to the original directory.
      if (useWorktree) {
        let probe;
        try {
          probe = await git.probeWorkspace(resolvedCwd);
        } catch {
          probe = { ok: false, error: { code: 'GIT_PROBE_FAILED', message: 'Git probe failed.' } };
        }
        if (!probe.ok) {
          throw workflowError(
            probe.error?.code || 'CWD_UNAVAILABLE',
            probe.error?.message || 'Project directory does not exist.'
          );
        }
        const data = probe.data;
        if (!data.isGit) {
          throw workflowError('NOT_GIT', 'Worktree isolation requires a Git repository.');
        }
        if (!data.head) {
          throw workflowError('NO_HEAD', 'Repository has no commits yet.');
        }
        if (data.reason || !data.worktreeAvailable) {
          throw workflowError(
            data.reason?.code || 'GIT_PROBE_FAILED',
            data.reason?.detail || 'Git probe failed.',
            {},
            data.reason?.detail || ''
          );
        }
      }
      throw workflowError('PREVIEW_STALE', 'The workspace preview is missing or expired. Inspect again.');
    }

    if (preview.useWorktree !== useWorktree) {
      throw workflowError('PREVIEW_STALE', 'The selected run mode changed. Inspect again.');
    }

    let compareCwd;
    try {
      const stat = fs.statSync(resolvedCwd);
      compareCwd = stat.isDirectory() ? git.realPath(resolvedCwd) : resolvedCwd;
    } catch {
      throw workflowError('CWD_UNAVAILABLE', 'Project directory does not exist.');
    }
    if (compareCwd !== preview.cwd) {
      throw workflowError('PREVIEW_STALE', 'The selected directory changed. Inspect again.');
    }

    // Re-probe at start time; any baseline change invalidates the preview.
    let probeNow;
    try {
      probeNow = await git.probeWorkspace(preview.cwd);
    } catch (error) {
      previews.delete(previewId);
      throw workflowError('GIT_PROBE_FAILED', 'Git probe failed.', {}, error?.message || String(error));
    }
    if (!probeNow.ok) {
      previews.delete(previewId);
      throw workflowError(
        probeNow.error?.code || 'CWD_UNAVAILABLE',
        probeNow.error?.message || 'Project directory does not exist.'
      );
    }
    const liveSnapshot = workspaceSnapshot(probeNow.data);
    if (!previewSnapshotEqual(liveSnapshot, preview.snapshot)) {
      previews.delete(previewId);
      throw workflowError(
        'PREVIEW_STALE',
        'The directory or repository baseline changed. Review the preview again.',
        {},
        `Expected ${preview.snapshot.head || 'no HEAD'} / ${preview.snapshot.ref || 'detached'}, found ${liveSnapshot.head || 'no HEAD'} / ${liveSnapshot.ref || 'detached'}.`
      );
    }
    if (useWorktree && !(probeNow.data.isGit && probeNow.data.worktreeAvailable && probeNow.data.head && !probeNow.data.reason)) {
      previews.delete(previewId);
      const reasonCode =
        probeNow.data.reason?.code || (!probeNow.data.isGit ? 'NOT_GIT' : 'NO_HEAD');
      throw workflowError(reasonCode, probeNow.data.reason?.detail || 'Worktree isolation is unavailable.');
    }

    const roles = { planner, implementer, reviewer };
    await validateAgents(roles);

    // Consume the preview atomically after all validation has passed. Two
    // concurrent starts sharing a preview can only have one winner.
    const currentPreview = previews.get(previewId);
    if (!currentPreview || currentPreview !== preview || currentPreview.consumed || currentPreview.expiresAt <= clock()) {
      throw workflowError('PREVIEW_STALE', 'The workspace preview was already used. Inspect again.');
    }
    currentPreview.consumed = true;
    previews.delete(previewId);

    const startedAt = clock();
    let runId;
    do {
      runCounter += 1;
      runId = `run-${startedAt.toString(36)}-${crypto.randomBytes(2).toString('hex')}${runCounter.toString(36)}`;
    } while (runs.has(runId));

    const source = {
      cwd: liveSnapshot.cwd,
      isGit: liveSnapshot.isGit,
      root: liveSnapshot.root,
      relativeCwd: liveSnapshot.relativeCwd,
      head: liveSnapshot.head,
      ref: liveSnapshot.ref,
      worktreeRoot: null
    };
    const run = normalizeRun({
      id: runId,
      objective,
      cwd: preview.cwd,
      workspaceDir: preview.cwd,
      repoRoot: liveSnapshot.root || null,
      branch: '',
      worktreePath: '',
      useWorktree,
      isolation: useWorktree ? 'worktree' : 'none',
      roles,
      testCommand,
      maxFixRounds,
      status: 'running',
      phase: 'prepare',
      startedAt,
      endedAt: null,
      stages: [],
      nextStageNumber: 1,
      stopRequested: false,
      extension: {
        schemaVersion: 2,
        revision: 1,
        source,
        checks: {
          review: reviewer === 'none' ? 'skipped' : 'required',
          test: testCommand ? 'required' : 'skipped'
        }
      }
    });
    run.revision = 1;
    runs.set(run.id, run);
    const ctx = {
      cancelRequested: false,
      sessions: new Set(),
      currentStage: null,
      currentSession: null,
      implementerSession: null,
      testChild: null,
      previewSnapshot: clone(liveSnapshot),
      worktreeRoot: null,
      currentDiffText: '',
      currentPatchHash: ''
    };
    activeRuns.set(run.id, ctx);
    persist(run);
    emitState(run);
    runWorkflow(run, ctx).catch((error) => {
      const current = runs.get(run.id);
      if (current && current.status === 'running') {
        current.status = error instanceof CancelledError || ctx.cancelRequested ? 'cancelled' : 'failed';
        current.error = current.status === 'failed' ? error?.message || String(error) : '';
        current.phase = 'done';
        current.endedAt = clock();
        updateRun(current);
      }
      activeRuns.delete(run.id);
    });
    return buildSnapshot(run);
  }

  async function prepareWorkspace(run, ctx) {
    const ext = run.extension;
    const source = ext.source;
    if (run.useWorktree) {
      const confirmed = ctx.previewSnapshot;
      if (!confirmed || !confirmed.root || !confirmed.head) {
        throw workflowError('ISOLATION_FAILED', 'Confirmed repository baseline is unavailable.');
      }
      const worktreeRoot = path.join(store.worktreesDir, run.id);
      const branch = `cli-deck/${run.id}`;
      run.repoRoot = confirmed.root;
      run.branch = branch;
      run.worktreePath = worktreeRoot;
      run.isolation = 'worktree';
      run.workspaceDir = worktreeRoot;
      source.root = confirmed.root;
      source.head = confirmed.head;
      source.ref = confirmed.ref;
      source.relativeCwd = confirmed.relativeCwd;
      updateRun(run);

      try {
        await git.createWorktree(confirmed.root, worktreeRoot, branch, confirmed.head);
      } catch (error) {
        throw workflowError(
          'ISOLATION_FAILED',
          `Failed to create the isolated worktree: ${error?.message || String(error)}`,
          { worktreePath: worktreeRoot },
          error?.detail || error?.message || String(error)
        );
      }
      checkCancelled(ctx);

      let verification;
      try {
        verification = await git.verifyWorktree({
          repoRoot: confirmed.root,
          worktreePath: worktreeRoot,
          branch,
          head: confirmed.head,
          relativeCwd: confirmed.relativeCwd
        });
      } catch (error) {
        throw workflowError(
          'ISOLATION_FAILED',
          `Failed to verify the isolated worktree: ${error?.message || String(error)}`,
          { worktreePath: worktreeRoot },
          error?.detail || error?.message || String(error)
        );
      }
      checkCancelled(ctx);
      if (!verification || !verification.ok) {
        throw workflowError(
          'ISOLATION_FAILED',
          verification?.error?.detail || 'The isolated worktree could not be verified.',
          { worktreePath: worktreeRoot },
          verification?.error?.detail || ''
        );
      }
      const worktreeRootReal = verification.workspaceDir;
      ctx.worktreeRoot = worktreeRootReal;
      run.worktreePath = worktreeRootReal;
      run.workspaceDir = verification.executionDir;
      source.worktreeRoot = worktreeRootReal;
      run.phase = 'workspace';
      updateRun(run);
      emitEvent(run.id, null, {
        type: 'workspace_ready',
        isolation: 'worktree',
        workspaceDir: run.workspaceDir,
        executionDir: verification.executionDir,
        worktreeRoot: worktreeRootReal,
        worktreePath: worktreeRootReal,
        branch
      });
      return;
    }

    run.isolation = 'none';
    run.workspaceDir = run.cwd;
    run.repoRoot = source.isGit ? source.root : null;
    source.worktreeRoot = null;
    ctx.worktreeRoot = null;
    run.phase = 'workspace';
    updateRun(run);
    emitEvent(run.id, null, {
      type: 'workspace_ready',
      isolation: 'none',
      direct: true,
      workspaceDir: run.workspaceDir,
      worktreePath: '',
      branch: ''
    });
  }

  async function captureDiffForRun(run, ctx) {
    const ext = run.extension;
    if (run.isolation !== 'worktree') {
      // Direct mode: reference only, never touches the original index.
      if (!ext.source.isGit || !ext.source.root) {
        run.diffStat = '';
        run.hasDiff = false;
        ctx.currentDiffText = '';
        ctx.currentPatchHash = '';
        updateRun(run);
        emitEvent(run.id, null, { type: 'diff_updated', stat: '', hasDiff: false, reference: true, direct: true });
        return;
      }
      let reference;
      try {
        reference = await git.captureDirectReference(ext.source.root);
      } catch (error) {
        reference = { ok: false, error: error?.message || String(error) };
      }
      if (!reference.ok) {
        run.diffStat = '';
        run.hasDiff = false;
        ctx.currentDiffText = '';
        ctx.currentPatchHash = '';
        ext.directDiff = { error: reference.error || 'Unable to capture reference diff.', complete: false };
        updateRun(run);
        emitEvent(run.id, null, { type: 'diff_updated', stat: '', hasDiff: false, reference: true, direct: true, error: reference.error || '' });
        return;
      }
      ctx.currentDiffText = reference.diff || '';
      ctx.currentPatchHash = reference.sha256 || '';
      if (reference.hasDiff && reference.buffer) {
        try {
          store.writeArtifactBytes(run.id, 'diff.patch', reference.buffer);
          run.artifacts.diff = 'diff.patch';
        } catch {
          // reference artifact failure does not block direct execution
        }
        run.diffStat = reference.diffStat || '';
        run.hasDiff = true;
        ext.directDiff = {
          sha256: reference.sha256,
          bytes: reference.bytes,
          baseHead: reference.baseHead,
          paths: reference.paths || [],
          stats: reference.stats || null,
          complete: true
        };
      } else {
        run.diffStat = '';
        run.hasDiff = false;
        ext.directDiff = { sha256: reference.sha256 || '', bytes: 0, baseHead: reference.baseHead || null, paths: [], stats: reference.stats || null, complete: true };
      }
      updateRun(run);
      emitEvent(run.id, null, { type: 'diff_updated', stat: run.diffStat, hasDiff: run.hasDiff, reference: true, direct: true });
      return;
    }

    let result;
    try {
      result = await git.captureDiff(ctx.worktreeRoot || run.worktreePath, { allowIntentAdd: true });
    } catch (error) {
      throw workflowError('DIFF_CAPTURE_FAILED', `Failed to capture git diff: ${error?.message || String(error)}`, {}, error?.message || String(error));
    }
    if (!result.ok) {
      const code = result.code || 'DIFF_CAPTURE_FAILED';
      throw workflowError(code, `Failed to capture git diff: ${result.error || 'unknown error'}`, {}, result.error || '');
    }
    try {
      store.writeArtifactBytes(run.id, 'diff.patch', result.buffer);
    } catch (error) {
      throw workflowError('DIFF_CAPTURE_FAILED', `Failed to save the captured patch: ${error?.message || String(error)}`);
    }
    run.artifacts.diff = 'diff.patch';
    run.diffStat = result.diffStat || '';
    run.hasDiff = result.bytes > 0;
    ext.patch = {
      sha256: result.sha256,
      bytes: result.bytes,
      complete: result.complete === true,
      baseHead: result.baseHead,
      paths: result.paths || [],
      stats: result.stats || null,
      artifact: 'diff.patch'
    };
    ctx.currentDiffText = result.diff || '';
    ctx.currentPatchHash = result.sha256;
    updateRun(run);
    emitEvent(run.id, null, { type: 'diff_updated', stat: run.diffStat, hasDiff: run.hasDiff });
  }

  function runTestCommand(run, ctx, command) {
    return new Promise((resolve) => {
      let child;
      try {
        child = spawnTest(command, {
          cwd: run.workspaceDir,
          env: process.env,
          shell: true,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        });
        if (!child || !child.stdout || !child.stderr || typeof child.on !== 'function') {
          throw new Error('Test process could not be started.');
        }
      } catch (error) {
        resolve({
          exitCode: null,
          signal: null,
          output: '',
          outputTruncated: false,
          timedOut: false,
          spawnError: error.message,
          cancelled: false,
          error: error.message
        });
        return;
      }
      ctx.testChild = child;
      let output = '';
      let outputTruncated = false;
      let settled = false;
      let timedOut = false;
      let safetyTimer = null;
      const append = (chunk) => {
        const text = chunk.toString('utf8');
        if (output.length >= MAX_TEST_OUTPUT_CHARS) {
          outputTruncated = true;
          return;
        }
        const remaining = MAX_TEST_OUTPUT_CHARS - output.length;
        if (text.length > remaining) {
          output += text.slice(0, remaining);
          outputTruncated = true;
        } else {
          output += text;
        }
      };
      child.stdout.on('data', append);
      child.stderr.on('data', append);
      let timer = null;
      timer = setTimeout(() => {
        timedOut = true;
        killProcessTree(child);
        // A process tree that ignores termination (or a fake child in tests)
        // must not leave the workflow hanging forever.
        safetyTimer = setTimeout(() => {
          finish({
            exitCode: null,
            signal: null,
            output,
            outputTruncated,
            timedOut,
            spawnError: '',
            cancelled: ctx.cancelRequested,
            error: `Test command timed out after ${testTimeoutLabel}.`
          });
        }, 2000);
      }, testTimeoutMs);
      const finish = (result) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (safetyTimer) {
          clearTimeout(safetyTimer);
        }
        if (ctx.testChild === child) {
          ctx.testChild = null;
        }
        resolve(result);
      };
      child.on('error', (error) => {
        finish({
          exitCode: null,
          signal: null,
          output,
          outputTruncated,
          timedOut,
          spawnError: error.message,
          cancelled: ctx.cancelRequested,
          error: error.message
        });
      });
      child.on('exit', (code, signal) => {
        // Ensure streams flush via 'close'; guard against a lingering handle.
        if (safetyTimer) {
          clearTimeout(safetyTimer);
        }
        safetyTimer = setTimeout(() => {
          finish({
            exitCode: code,
            signal: signal || null,
            output,
            outputTruncated,
            timedOut,
            spawnError: '',
            cancelled: ctx.cancelRequested,
            error: timedOut ? `Test command timed out after ${testTimeoutLabel}.` : ''
          });
        }, 1500);
      });
      child.on('close', (code, signal) => {
        finish({
          exitCode: code,
          signal: signal || null,
          output,
          outputTruncated,
          timedOut,
          spawnError: '',
          cancelled: ctx.cancelRequested,
          error: timedOut ? `Test command timed out after ${testTimeoutLabel}.` : ''
        });
      });
      if (ctx.cancelRequested) {
        killProcessTree(child);
      }
    });
  }

  async function finalizeVerification(run, ctx) {
    const ext = run.extension;
    if (run.isolation !== 'worktree' || !ext.patch) {
      return { ok: true };
    }
    if (typeof git.verifyWorktreePatch !== 'function') {
      return { ok: true };
    }
    let result;
    try {
      result = await git.verifyWorktreePatch(
        ctx.worktreeRoot || ext.source.worktreeRoot || run.worktreePath,
        ext.patch.baseHead,
        ext.patch.paths || [],
        ext.patch.sha256
      );
    } catch (error) {
      result = { ok: false, match: false, reason: 'VERIFY_FAILED', detail: error?.message || String(error) };
    }
    if (!result || !result.ok) {
      return {
        ok: false,
        reason: result?.reason || 'VERIFY_FAILED',
        detail: result?.detail || 'Unable to verify the final worktree diff.'
      };
    }
    if (!result.match) {
      return {
        ok: false,
        reason: result.reason || 'DIFF_CHANGED',
        detail:
          result.reason === 'HEAD_CHANGED'
            ? `Worktree HEAD changed from ${result.expectedHead} to ${result.actualHead}.`
            : 'Worktree changes no longer match the reviewed and tested patch. Run the workflow again.',
        actualHash: result.actualHash,
        expectedHash: result.expectedHash
      };
    }
    return { ok: true };
  }

  async function finishRun(run, ctx) {
    const verification = await finalizeVerification(run, ctx);
    if (ctx.cancelRequested) {
      throw new CancelledError();
    }
    if (!verification.ok) {
      run.extension.finalization = {
        ok: false,
        reason: verification.reason,
        detail: verification.detail || '',
        actualHash: verification.actualHash || '',
        expectedHash: verification.expectedHash || '',
        time: clock()
      };
      run.status = 'failed';
      run.phase = 'done';
      run.stopRequested = false;
      run.error =
        verification.reason === 'HEAD_CHANGED'
          ? 'The worktree HEAD changed after completion. Review and run again.'
          : 'The worktree diff changed after review or tests. Review and run again.';
      run.endedAt = clock();
      updateRun(run);
      emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
      return;
    }
    run.extension.finalization = { ok: true, patchHash: run.extension.patch?.sha256 || '', time: clock() };
    run.status = 'completed';
    run.phase = 'done';
    run.stopRequested = false;
    run.error = '';
    run.endedAt = clock();
    updateRun(run);
    emitEvent(run.id, null, { type: 'run_completed', status: 'completed', error: '' });
  }

  async function runWorkflow(run, ctx) {
    try {
      checkCancelled(ctx);
      await prepareWorkspace(run, ctx);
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
      ctx.implementerSession = implementer;
      try {
        checkCancelled(ctx);
        await promptStage(run, ctx, implStage, implementer, implPrompt);
        checkCancelled(ctx);
        await captureDiffForRun(run, ctx);
        checkCancelled(ctx);

        if (run.roles.reviewer !== 'none') {
          let round = 0;
          for (;;) {
            checkCancelled(ctx);
            const reviewAttempt = round + 1;
            const reviewStage = addStage(run, 'review', run.roles.reviewer, {
              attempt: reviewAttempt,
              artifact: `review-${reviewAttempt}.md`
            });
            const { prompt: reviewPrompt, truncated } = buildReviewPrompt(
              run,
              planText,
              ctx.currentDiffText
            );
            reviewStage.inputTruncated = Boolean(truncated);
            reviewStage.checkedPatchHash = run.extension.patch?.sha256 || ctx.currentPatchHash || '';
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
            checkCancelled(ctx);
            const verdict = parseVerdict(reviewText);
            reviewStage.verdict = verdict || 'missing';
            bumpRevision(run);
            persist(run);
            emitState(run);

            if (verdict === 'PASS') {
              break;
            }
            if (verdict !== 'FAIL') {
              run.status = 'needs_review';
              run.phase = 'done';
              run.error = 'Reviewer did not end with VERDICT: PASS or VERDICT: FAIL.';
              run.endedAt = clock();
              updateRun(run);
              emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
              return;
            }
            if (round >= run.maxFixRounds) {
              run.status = 'needs_review';
              run.phase = 'done';
              run.error = `Reviewer requested changes after ${reviewAttempt} review round(s).`;
              run.endedAt = clock();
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
            await captureDiffForRun(run, ctx);
          }
        }

        checkCancelled(ctx);
        if (run.testCommand) {
          const testStage = addStage(run, 'test', 'shell', { artifact: 'test.log' });
          startStage(run, testStage, run.testCommand);
          ctx.currentStage = testStage;
          const result = await runTestCommand(run, ctx, run.testCommand);
          testStage.output = result.output;
          testStage.outputTruncated = Boolean(result.outputTruncated);
          testStage.exitCode = result.exitCode;
          testStage.signal = result.signal || null;
          testStage.timedOut = Boolean(result.timedOut);
          testStage.spawnError = result.spawnError || '';
          testStage.checkedPatchHash = run.extension.patch?.sha256 || ctx.currentPatchHash || '';
          if (ctx.cancelRequested || result.cancelled) {
            run.testOutput = result.output;
            throw new CancelledError();
          }
          run.testOutput = result.output;
          try {
            store.writeArtifact(run.id, 'test.log', result.output);
            run.artifacts.test = 'test.log';
          } catch {
            // test output still kept in run.json
          }
          if (result.spawnError) {
            testStage.status = 'failed';
            testStage.error = `Test command failed to start: ${result.spawnError}`;
            testStage.endedAt = clock();
            run.status = 'failed';
            run.phase = 'done';
            run.error = testStage.error;
            run.endedAt = clock();
            updateRun(run);
            emitEvent(run.id, testStage, { type: 'stage_failed', stage: publicStage(testStage) });
            emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
            return;
          }
          if (result.timedOut) {
            testStage.status = 'failed';
            testStage.error = `Test command timed out after ${testTimeoutLabel}.`;
            testStage.endedAt = clock();
            run.status = 'failed';
            run.phase = 'done';
            run.error = testStage.error;
            run.endedAt = clock();
            updateRun(run);
            emitEvent(run.id, testStage, { type: 'stage_failed', stage: publicStage(testStage) });
            emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
            return;
          }
          if (result.signal && result.exitCode === null) {
            testStage.status = 'failed';
            testStage.error = `Test command was terminated by signal ${result.signal}.`;
            testStage.endedAt = clock();
            run.status = 'failed';
            run.phase = 'done';
            run.error = testStage.error;
            run.endedAt = clock();
            updateRun(run);
            emitEvent(run.id, testStage, { type: 'stage_failed', stage: publicStage(testStage) });
            emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
            return;
          }
          const ok = result.exitCode === 0 && !result.signal;
          testStage.status = ok ? 'completed' : 'failed';
          testStage.endedAt = clock();
          if (!ok) {
            testStage.error =
              result.exitCode !== null
                ? `Test command exited with code ${result.exitCode}.`
                : 'Test command failed.';
          }
          updateRun(run);
          emitEvent(run.id, testStage, {
            type: ok ? 'stage_completed' : 'stage_failed',
            stage: publicStage(testStage)
          });
          if (!ok) {
            run.status = 'failed';
            run.phase = 'done';
            run.error = testStage.error;
            run.endedAt = clock();
            updateRun(run);
            emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
            return;
          }
        }

        checkCancelled(ctx);
        await finishRun(run, ctx);
      } finally {
        ctx.implementerSession = null;
        await closeSession(ctx, implementer);
      }
    } catch (error) {
      const cancelled = error instanceof CancelledError || ctx.cancelRequested;
      const stage = ctx.currentStage;
      if (stage && ['running', 'pending'].includes(stage.status)) {
        stage.status = cancelled ? 'cancelled' : 'failed';
        stage.endedAt = clock();
        if (!cancelled) {
          stage.error = error?.message || String(error);
        }
        emitEvent(run.id, stage, {
          type: cancelled ? 'stage_cancelled' : 'stage_failed',
          stage: publicStage(stage)
        });
      }
      if (!cancelled && error?.code) {
        run.extension = run.extension && run.extension.schemaVersion === 2 ? run.extension : undefined;
        if (run.extension) {
          run.extension.failure = { code: error.code, detail: error.detail || '', time: clock() };
        }
      }
      run.status = cancelled ? 'cancelled' : 'failed';
      run.stopRequested = false;
      run.error = cancelled ? '' : error?.message || String(error);
      run.phase = 'done';
      run.endedAt = clock();
      updateRun(run);
      emitEvent(run.id, null, { type: 'run_completed', status: run.status, error: run.error });
    } finally {
      for (const session of Array.from(ctx.sessions)) {
        await closeSession(ctx, session);
      }
      activeRuns.delete(run.id);
    }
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
    run.stopRequested = true;
    bumpRevision(run);
    persist(run);
    emitState(run);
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

  async function apply(runId, payload, context = {}) {
    const result = await applyService.applyApply(runId, payload, {
      windowId: contextWindowId(context)
    });
    if (result && result.run) {
      const internal = runs.get(runId);
      result.run = internal ? buildSnapshot(internal) : result.run;
    }
    return result;
  }

  async function prepareApply(runId, context = {}) {
    return applyService.prepareApply(runId, { windowId: contextWindowId(context) });
  }

  function getState() {
    const list = Array.from(runs.values()).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    return { runs: list.map((run) => buildSnapshot(run)) };
  }

  function getDiff(runId) {
    if (!runs.has(runId)) {
      return '';
    }
    return store.readArtifact(runId, 'diff.patch');
  }

  function getDiffInfo(runId) {
    const run = runs.get(runId);
    if (!run) {
      throw workflowError('RUN_NOT_FOUND', 'Run not found.');
    }
    const ext = run.extension && run.extension.schemaVersion === 2 ? run.extension : null;
    const artifact = 'diff.patch';
    const buffer = store.readArtifactBuffer(run.id, artifact);
    const base = {
      runId: run.id,
      available: false,
      reason: '',
      text: '',
      bytes: 0,
      sha256: '',
      stats: null,
      paths: [],
      reference: false,
      direct: run.isolation === 'none',
      legacy: !ext,
      readOnly: !ext || run.isolation === 'none',
      notes: []
    };

    if (run.isolation === 'none' || ext?.directDiff) {
      base.reference = true;
      base.notes.push('direct_reference');
      if (run.isolation === 'none' && ext && !ext.directDiff) {
        // direct run finished without capturing a reference yet
        return { ...base, reason: 'EMPTY' };
      }
      if (ext && ext.directDiff) {
        if (ext.directDiff.complete !== true) {
          return { ...base, reason: 'INCOMPLETE' };
        }
        // A completed direct reference with zero bytes writes no artifact.
        if (!buffer && !Number(ext.directDiff.bytes)) {
          return { ...base, reason: 'EMPTY' };
        }
      }
    }

    if (!buffer) {
      return { ...base, reason: 'MISSING' };
    }
    if (buffer.length === 0) {
      return { ...base, reason: 'EMPTY' };
    }

    const sha256 = hashBuffer(git, buffer);
    if (ext && ext.directDiff) {
      if (ext.directDiff.sha256 && ext.directDiff.sha256 !== sha256) {
        return { ...base, reason: 'CORRUPTED', bytes: buffer.length };
      }
      return {
        ...base,
        available: true,
        reason: 'OK',
        text: buffer.toString('utf8'),
        bytes: buffer.length,
        sha256,
        stats: ext.directDiff.stats || null,
        paths: ext.directDiff.paths || []
      };
    }

    if (ext && ext.patch) {
      if (ext.patch.complete !== true) {
        return { ...base, reason: 'INCOMPLETE', bytes: buffer.length, sha256 };
      }
      if (!ext.patch.sha256) {
        // Historical record without a reliable hash: show the artifact as
        // read-only evidence and never treat it as verifiable.
        return {
          ...base,
          available: true,
          reason: 'OK',
          text: buffer.toString('utf8'),
          bytes: buffer.length,
          sha256,
          stats: ext.patch.stats || null,
          paths: ext.patch.paths || [],
          legacy: true,
          readOnly: true,
          notes: [...base.notes, 'unverified_patch', 'legacy_diff_readonly']
        };
      }
      if (ext.patch.sha256 !== sha256) {
        return { ...base, reason: 'CORRUPTED', bytes: buffer.length, sha256 };
      }
      return {
        ...base,
        available: true,
        reason: 'OK',
        text: buffer.toString('utf8'),
        bytes: buffer.length,
        sha256,
        stats: ext.patch.stats || null,
        paths: ext.patch.paths || []
      };
    }

    // Legacy run: read-only raw diff.
    base.notes.push('legacy_diff_readonly');
    return {
      ...base,
      available: true,
      reason: 'OK',
      text: buffer.toString('utf8'),
      bytes: buffer.length,
      sha256,
      readOnly: true
    };
  }

  function clearWindow(windowId) {
    const id = windowId || defaultWindowId;
    for (const [key, preview] of previews) {
      if (preview.windowId === id) {
        previews.delete(key);
      }
    }
    applyService.clearWindow(id);
  }

  async function shutdown() {
    previews.clear();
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
          stage.endedAt = clock();
        }
        run.status = 'failed';
        run.error = 'App closed before completion.';
        run.phase = 'done';
        run.endedAt = clock();
        run.stopRequested = false;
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
    prepareApply,
    inspectWorkspace,
    getState,
    getDiff,
    getDiffInfo,
    getRun: (runId) => {
      const run = runs.get(runId);
      return run ? buildSnapshot(run) : null;
    },
    getInternalRun,
    clearWindow,
    shutdown,
    parseVerdict,
    AGENT_IDS
  };
}

module.exports = { createWorkflowEngine, parseVerdict, AGENT_IDS };