(() => {
  'use strict';

  const MAX_FEED_EVENTS = 800;
  const MAX_DIFF_LINES = 6000;
  const AGENT_IDS = ['claude', 'codex', 'kimi', 'opencode'];
  const ROLE_KEYS = ['planner', 'implementer', 'reviewer'];
  const AGENT_ORDER = ['claude', 'codex', 'kimi', 'opencode'];
  const IMPLEMENT_ORDER = ['codex', 'claude', 'kimi', 'opencode'];
  const AGENT_SHORT = {
    claude: 'Claude',
    codex: 'Codex',
    kimi: 'Kimi',
    opencode: 'OpenCode',
    shell: 'Shell'
  };
  const TABS = ['diff', 'output', 'test', 'events', 'summary'];
  const PENDING_STATUSES = new Set(['ready', 'manual', 'failed', 'testFailed', 'needsReview', 'uncertain']);
  const RUNNING_STATUSES = new Set(['running', 'stopping']);

  const STATUS_KEYS = {
    running: 'workflow.status.running',
    completed: 'workflow.status.completed',
    failed: 'workflow.status.failed',
    cancelled: 'workflow.status.cancelled',
    needs_review: 'workflow.status.needs_review',
    pending: 'workflow.status.pending',
    skipped: 'workflow.status.skipped'
  };
  const KIND_KEYS = {
    plan: 'workflow.kind.plan',
    implement: 'workflow.kind.implement',
    review: 'workflow.kind.review',
    fix: 'workflow.kind.fix',
    test: 'workflow.kind.test',
    shell: 'workflow.kind.shell',
    workspace: 'workflow.kind.workspace',
    diff: 'workflow.kind.diff',
    apply: 'workflow.kind.apply',
    stage: 'workflow.kind.stage'
  };
  const TOOL_STATUS_KEYS = {
    pending: 'workflow.events.toolPending',
    in_progress: 'workflow.events.toolRunning',
    running: 'workflow.events.toolRunning',
    completed: 'workflow.events.toolDone',
    failed: 'workflow.events.toolFailed'
  };
  const PLAN_STATUS_KEYS = {
    pending: 'workflow.events.planStatusPending',
    in_progress: 'workflow.events.planStatusInProgress',
    completed: 'workflow.events.planStatusCompleted'
  };
  const ACK_KEYS = {
    REVIEW_SKIPPED: 'workflow.apply.ackLabelReview',
    TEST_SKIPPED: 'workflow.apply.ackLabelTest',
    REVIEW_INPUT_TRUNCATED: 'workflow.apply.ackLabelTruncated'
  };
  const MISSING_KEYS = {
    review_missing: 'workflow.summary.reasonReviewMissing',
    review_failed: 'workflow.summary.reasonReviewFailed',
    review_no_verdict: 'workflow.summary.reasonReviewNoVerdict',
    review_patch_mismatch: 'workflow.summary.reasonReviewMismatch',
    test_missing: 'workflow.summary.reasonTestMissing',
    test_failed: 'workflow.summary.reasonTestFailed',
    test_patch_mismatch: 'workflow.summary.reasonTestMismatch'
  };
  const DECISION_REASON_KEYS = {
    APPLY_WRITING: 'workflow.summary.reasonAlreadyWriting',
    APPLY_UNCERTAIN: 'workflow.summary.reasonUncertain',
    APPLIED: 'workflow.summary.reasonApplied',
    HISTORY_UNAVAILABLE: 'workflow.summary.reasonHistory',
    STOPPING: 'workflow.summary.reasonStopping',
    RUNNING: 'workflow.summary.reasonRunning',
    RUN_FAILED: 'workflow.summary.reasonFailed',
    CANCELLED: 'workflow.summary.reasonCancelled',
    NEEDS_REVIEW: 'workflow.summary.reasonNeedsReview',
    UNKNOWN_STATUS: 'workflow.summary.reasonUnknownStatus',
    DIRECT_RUN: 'workflow.summary.reasonDirectRun',
    NO_PATCH: 'workflow.summary.reasonNoPatch',
    PATCH_MISSING: 'workflow.summary.reasonPatchMissing',
    PATCH_CHANGED: 'workflow.summary.reasonPatchChanged',
    PATCH_INCOMPLETE: 'workflow.summary.reasonPatchIncomplete',
    CHECK_EVIDENCE_MISSING: 'workflow.summary.reasonEvidence',
    READY: 'workflow.summary.reasonReady',
    REVIEW_SKIPPED: 'workflow.summary.reasonManual',
    TEST_SKIPPED: 'workflow.summary.reasonManual',
    REVIEW_INPUT_TRUNCATED: 'workflow.summary.reasonManual'
  };
  const APPLY_ERROR_TITLES = {
    TARGET_CHANGED: 'workflow.apply.targetChangedTitle',
    PATCH_CHANGED: 'workflow.apply.patchChangedTitle',
    PATCH_CONFLICT: 'workflow.apply.conflictTitle',
    APPLY_UNCERTAIN: 'workflow.apply.uncertainTitle',
    GIT_TIMEOUT: 'workflow.apply.uncertainTitle',
    GIT_SIGNAL: 'workflow.apply.uncertainTitle',
    GIT_SPAWN_FAILED: 'workflow.apply.uncertainTitle',
    GIT_UNKNOWN: 'workflow.apply.uncertainTitle',
    APPLY_INTERRUPTED: 'workflow.apply.uncertainTitle'
  };
  const APPLY_ERROR_BANNER_KEYS = {
    PATCH_INCOMPLETE: 'error.patchIncomplete',
    PATCH_MISSING: 'error.patchMissing',
    NO_PATCH: 'error.noPatch',
    HISTORY_UNAVAILABLE: 'error.historyUnavailable',
    CHECK_EVIDENCE_MISSING: 'workflow.apply.reasonCheckMissing',
    NOT_ELIGIBLE: 'workflow.apply.notEligible',
    ALREADY_APPLIED: 'workflow.apply.alreadyApplied',
    APPLY_BUSY: 'workflow.apply.busy',
    SAVE_FAILED: 'workflow.apply.saveFailed',
    RESULT_SAVE_FAILED: 'workflow.apply.saveFailed',
    TICKET_INVALID: 'workflow.apply.ticketExpired',
    ACK_REQUIRED: 'workflow.apply.ackRequired',
    CWD_UNAVAILABLE: 'error.cwdUnavailable',
    RUN_NOT_FOUND: 'error.runNotFound',
    PATCH_INCOMPLETE_APPLY: 'error.patchIncomplete'
  };
  const GENERIC_ERROR_KEYS = {
    OBJECTIVE_REQUIRED: 'error.objectiveRequired',
    CWD_REQUIRED: 'error.cwdRequired',
    CWD_UNAVAILABLE: 'error.cwdUnavailable',
    PREVIEW_STALE: 'error.previewStale',
    DIRECT_CONFIRM_REQUIRED: 'error.directConfirm',
    NOT_GIT: 'error.notGit',
    NO_HEAD: 'error.noHead',
    GIT_PROBE_FAILED: 'error.gitProbeFailed',
    GIT_TIMEOUT: 'error.gitTimeout',
    GIT_SIGNAL: 'error.gitSignal',
    GIT_SPAWN_FAILED: 'error.gitSpawnFailed',
    AGENT_UNAVAILABLE: 'error.agentUnavailable',
    ISOLATION_FAILED: 'error.isolationFailed',
    TICKET_INVALID: 'error.ticketInvalid',
    ACK_REQUIRED: 'error.ackRequired',
    APPLY_BUSY: 'error.applyBusy',
    APPLY_UNCERTAIN: 'error.applyUncertain',
    SAVE_FAILED: 'error.saveFailed',
    RESULT_SAVE_FAILED: 'error.saveFailed',
    RUN_NOT_FOUND: 'error.runNotFound',
    ALREADY_APPLIED: 'error.alreadyApplied',
    FORBIDDEN_SENDER: 'error.forbiddenSender',
    PATH_NOT_FOUND: 'error.pathNotFound',
    OPEN_PATH_FAILED: 'error.openPathFailed',
    NO_PATCH: 'error.noPatch',
    HISTORY_UNAVAILABLE: 'error.historyUnavailable',
    CHECK_EVIDENCE_MISSING: 'error.checkEvidenceMissing',
    PATCH_CONFLICT: 'error.patchConflict',
    TARGET_CHANGED: 'error.targetChanged',
    PATCH_CHANGED: 'error.patchChanged',
    PATCH_INCOMPLETE: 'error.patchIncomplete',
    PATCH_MISSING: 'error.patchMissing',
    NOT_ELIGIBLE: 'error.notEligible',
    COMMAND_REQUIRED: 'error.commandRequired'
  };

  const wf = {
    initialized: false,
    ui: null,
    api: null,
    runs: new Map(),
    selectedRunId: null,
    runUi: new Map(),
    events: new Map(),
    diffCache: new Map(),
    probes: [],
    probesError: '',
    probing: false,
    probeToken: 0,
    activeForm: null,
    renderTimer: null,
    renderDelay: 0,
    clockTimer: null,
    pendingFocus: null,
    renderedRunId: null,
    applyFlow: null,
    page: null,
    stateLoaded: false,
    draft: null,
    composer: null,
    composerMounted: false,
    composerView: null,
    focusGoalNext: false,
    composerForceRebuild: false,
    draftSeq: 0
  };

  /* ------------------------------------------------------------------ */
  /* Basic helpers                                                       */
  /* ------------------------------------------------------------------ */

  function tr(key, vars) {
    return wf.ui ? wf.ui.tr(key, vars) : key;
  }

  function h(tag, props, ...children) {
    return wf.ui.h(tag, props, ...children);
  }

  function icon(name, cls) {
    return wf.ui.icon(name, cls);
  }

  function iconButton(iconName, label, opts = {}) {
    return wf.ui.iconButton(iconName, label, opts);
  }

  function rawErrorText(error) {
    if (!error) return '';
    const raw = wf.ui ? wf.ui.rawErrorText(error) : error.message || String(error);
    return raw || '';
  }

  function wfErrorText(error) {
    if (!error) return tr('common.unknown');
    if (typeof error === 'string') {
      const translated = window.i18n && window.i18n.translateError ? window.i18n.translateError(error) : error;
      return translated || tr('common.unknown');
    }
    const code = error.code || '';
    if (code === 'VALIDATION_ERROR' && /implementer/i.test(error.message || '')) {
      return tr('error.implementerRequired');
    }
    if (code === 'VALIDATION_ERROR') {
      return tr('error.validation');
    }
    if (code === 'AGENT_UNAVAILABLE') {
      return tr('error.agentUnavailable');
    }
    if (GENERIC_ERROR_KEYS[code]) {
      return tr(GENERIC_ERROR_KEYS[code]);
    }
    const message = error.message || '';
    if (message) {
      const translated = window.i18n && window.i18n.translateError ? window.i18n.translateError(message) : message;
      if (translated) return translated;
    }
    return tr('common.unknown');
  }

  function nowMs() {
    return Date.now();
  }

  function deepClone(value) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch {
      return value;
    }
  }

  function truncateText(text, max) {
    const value = String(text || '');
    if (value.length <= max) return value;
    return `${value.slice(0, max)}…`;
  }

  function shortVersion(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    const match = text.match(/\d+\.\d+(?:\.\d+)?/);
    return match ? match[0] : text.slice(0, 18);
  }

  function agentLabel(id) {
    if (!id) return tr('common.unknown');
    if (id === 'shell') return AGENT_SHORT.shell;
    return wf.ui ? wf.ui.agentLabel(id) : String(id);
  }

  function agentShort(id) {
    if (!id) return '';
    if (AGENT_SHORT[id]) return AGENT_SHORT[id];
    return agentLabel(id);
  }

  function kindLabel(kind) {
    if (!kind) return tr('workflow.kind.stage');
    const key = KIND_KEYS[kind];
    return key ? tr(key) : String(kind);
  }

  function statusLabel(status) {
    const key = STATUS_KEYS[status];
    return key ? tr(key) : status || tr('workflow.status.unknown');
  }

  function toolStatusLabel(status) {
    const key = TOOL_STATUS_KEYS[status];
    return key ? tr(key) : status || tr('workflow.events.toolPending');
  }

  function verdictLabel(verdict) {
    const value = String(verdict || 'missing').toLowerCase();
    if (value === 'pass') return tr('workflow.verdict.pass');
    if (value === 'fail') return tr('workflow.verdict.fail');
    return tr('workflow.verdict.missing');
  }

  function stageLabel(stage) {
    if (!stage) return '';
    const kind = stage.kind || '';
    if (kind === 'plan') return tr('workflow.stage.plan');
    if (kind === 'implement') return tr('workflow.stage.implement');
    if (kind === 'test') return tr('workflow.stage.test');
    if (kind === 'review') {
      const n = Number(stage.attempt) || 1;
      if (n <= 1) return tr('workflow.stage.reviewFirst');
      if (n === 2) return tr('workflow.stage.reviewAgain');
      return tr('workflow.stage.reviewN', { n });
    }
    if (kind === 'fix') {
      const n = Number(stage.round) || 1;
      if (n <= 1) return tr('workflow.stage.fix');
      return tr('workflow.stage.fixN', { n });
    }
    return kindLabel(kind);
  }

  function roleChainShort(run) {
    const roles = (run && run.roles) || {};
    const parts = [];
    if (roles.planner && roles.planner !== 'none') {
      parts.push(tr('workflow.roleChainItem', { role: tr('workflow.roleChainPlan'), agent: agentShort(roles.planner) }));
    }
    if (roles.implementer) {
      parts.push(
        tr('workflow.roleChainItem', { role: tr('workflow.roleChainImplement'), agent: agentShort(roles.implementer) })
      );
    }
    if (roles.reviewer && roles.reviewer !== 'none') {
      parts.push(tr('workflow.roleChainItem', { role: tr('workflow.roleChainReview'), agent: agentShort(roles.reviewer) }));
    }
    return parts.join(' → ');
  }

  function rolesSummary(run) {
    const roles = (run && run.roles) || {};
    const skipped = tr('workflow.status.skipped');
    return [
      tr('workflow.roleChainItem', {
        role: tr('workflow.roleChainPlan'),
        agent: roles.planner && roles.planner !== 'none' ? agentLabel(roles.planner) : skipped
      }),
      tr('workflow.roleChainItem', {
        role: tr('workflow.roleChainImplement'),
        agent: roles.implementer ? agentLabel(roles.implementer) : skipped
      }),
      tr('workflow.roleChainItem', {
        role: tr('workflow.roleChainReview'),
        agent: roles.reviewer && roles.reviewer !== 'none' ? agentLabel(roles.reviewer) : skipped
      })
    ].join(' · ');
  }

  function runTitle(run) {
    const objective = String((run && run.objective) || '').trim();
    if (!objective) return tr('workflow.run.noObjective');
    const firstLine = objective.split(/\r?\n/)[0].trim();
    return firstLine || tr('workflow.run.noObjective');
  }

  function pathDisplay(item) {
    if (!item) return '';
    if (typeof item === 'string') return item;
    if (typeof item === 'object') {
      const oldPath = item.oldPath || '';
      const newPath = item.newPath || '';
      if (oldPath && newPath && oldPath !== newPath) return `${oldPath} → ${newPath}`;
      return newPath || oldPath || '';
    }
    return String(item);
  }

  function formatClock(value) {
    return wf.ui ? wf.ui.formatClock(value) : '';
  }

  function formatShortTime(value) {
    return wf.ui ? wf.ui.formatShortTime(value) : '';
  }

  function formatDateTime(value) {
    return wf.ui ? wf.ui.formatDateTime(value) : '';
  }

  function formatDurationBetween(start, end) {
    return wf.ui ? wf.ui.formatDurationBetween(start, end) : '';
  }

  /* ------------------------------------------------------------------ */
  /* Run status & decision helpers                                       */
  /* ------------------------------------------------------------------ */

  function stagesOf(run) {
    return Array.isArray(run && run.stages) ? run.stages : [];
  }

  function lastStageOfKind(run, kind) {
    const stages = stagesOf(run);
    for (let i = stages.length - 1; i >= 0; i -= 1) {
      if (stages[i] && stages[i].kind === kind) return stages[i];
    }
    return null;
  }

  function isRunningStatus(run) {
    return Boolean(run && run.status === 'running');
  }

  function isTestFailure(run) {
    if (!run || run.status !== 'failed') return false;
    const testStage = lastStageOfKind(run, 'test');
    if (testStage && testStage.status === 'failed') return true;
    return /^Test command/i.test(String(run.error || ''));
  }

  function decisionOf(run) {
    if (run && run.decision && typeof run.decision === 'object') return run.decision;
    // Defensive fallback for snapshots without a derived decision.
    if (run && run.appliedAt) return { kind: 'applied', reasons: ['APPLIED'], requiredAcks: [], skipped: [], missing: [] };
    return null;
  }

  function runStatusInfo(run) {
    const decision = decisionOf(run);
    const kind = decision ? decision.kind : null;
    if (kind === 'writing') {
      return { key: 'applying', label: tr('workflow.summary.decisionWriting'), pill: 'on', icon: 'pulse', pending: false, running: true };
    }
    if (kind === 'uncertain') {
      return { key: 'uncertain', label: tr('workflow.status.uncertain'), pill: 'warn', icon: '', pending: true, running: false };
    }
    if (kind === 'applied') {
      return { key: 'applied', label: tr('workflow.status.applied'), pill: 'ok', icon: '', pending: false, running: false };
    }
    if (run.status === 'running') {
      if (run.stopRequested) {
        return { key: 'stopping', label: tr('workflow.status.stopping'), pill: 'on', icon: 'pulse', pending: false, running: true };
      }
      return { key: 'running', label: tr('workflow.status.running'), pill: 'on', icon: 'pulse', pending: false, running: true };
    }
    if (run.status === 'failed') {
      if (isTestFailure(run)) {
        return { key: 'testFailed', label: tr('workflow.status.testFailed'), pill: 'bad', icon: '', pending: true, running: false };
      }
      return { key: 'failed', label: tr('workflow.status.failed'), pill: 'bad', icon: '', pending: true, running: false };
    }
    if (run.status === 'needs_review') {
      return { key: 'needsReview', label: tr('workflow.status.needsReview'), pill: 'warn', icon: '', pending: true, running: false };
    }
    if (run.status === 'cancelled') {
      return { key: 'cancelled', label: tr('workflow.status.cancelled'), pill: '', icon: '', pending: false, running: false };
    }
    if (run.status === 'completed') {
      if (kind === 'ready') {
        return { key: 'ready', label: tr('workflow.status.ready'), pill: 'info', icon: '', pending: true, running: false };
      }
      if (kind === 'manual') {
        return { key: 'manual', label: tr('workflow.status.manual'), pill: 'info', icon: '', pending: true, running: false };
      }
      return { key: 'completed', label: tr('workflow.status.completed'), pill: '', icon: '', pending: false, running: false };
    }
    if (run.status === 'pending') {
      return { key: 'pending', label: tr('workflow.status.pending'), pill: '', icon: '', pending: false, running: false };
    }
    return { key: 'unknown', label: tr('workflow.status.unknown'), pill: '', icon: '', pending: false, running: false };
  }

  function decisionLabel(decision) {
    const kind = decision && decision.kind;
    if (kind === 'writing') return tr('workflow.summary.decisionWriting');
    if (kind === 'uncertain') return tr('workflow.summary.decisionUncertain');
    if (kind === 'applied') return tr('workflow.summary.decisionApplied');
    if (kind === 'ready') return tr('workflow.summary.decisionReady');
    if (kind === 'manual') return tr('workflow.summary.decisionManual');
    return tr('workflow.summary.decisionBlocked');
  }

  function decisionMessage(run, decision) {
    const kind = decision && decision.kind;
    if (kind === 'ready') return tr('workflow.summary.reasonReady');
    if (kind === 'manual') return tr('workflow.summary.reasonManual');
    if (kind === 'applied') return tr('workflow.summary.reasonApplied');
    if (kind === 'uncertain') return tr('workflow.summary.reasonUncertain');
    if (kind === 'writing') return tr('workflow.summary.reasonAlreadyWriting');
    const reasons = Array.isArray(decision && decision.reasons) ? decision.reasons : [];
    for (const reason of reasons) {
      if (DECISION_REASON_KEYS[reason]) {
        if (reason === 'HISTORY_UNAVAILABLE' && decision && decision.legacy) return tr('workflow.summary.reasonLegacy');
        return tr(DECISION_REASON_KEYS[reason]);
      }
    }
    return tr('workflow.summary.reasonUnknown');
  }

  function ackLabel(code) {
    return ACK_KEYS[code] ? tr(ACK_KEYS[code]) : String(code);
  }

  function skippedLabel(code) {
    if (code === 'review') return tr('workflow.summary.skippedReview');
    if (code === 'test') return tr('workflow.summary.skippedTest');
    return String(code);
  }

  function missingLabel(code) {
    return MISSING_KEYS[code] ? tr(MISSING_KEYS[code]) : String(code);
  }

  function runStatusPill(info, extraClass) {
    const nodes = [];
    if (info.icon === 'pulse') nodes.push(icon('pulse'));
    nodes.push(h('span', { text: info.label }));
    return h('span', { class: `pill${info.pill ? ` ${info.pill}` : ''}${extraClass ? ` ${extraClass}` : ''}` }, ...nodes);
  }

  /* ------------------------------------------------------------------ */
  /* Run registry & UI state                                             */
  /* ------------------------------------------------------------------ */

  function getRunUi(runId) {
    let ui = wf.runUi.get(runId);
    if (!ui) {
      ui = {
        tab: null,
        manualTab: false,
        stageId: null,
        manualStage: false,
        filePath: null,
        manualFile: false,
        rawMode: false,
        followTail: true,
        scrollTops: {},
        unreadEvents: 0,
        promptOpen: {},
        followGuardUntil: 0
      };
      wf.runUi.set(runId, ui);
    }
    return ui;
  }

  function sortedRuns() {
    return Array.from(wf.runs.values()).sort((a, b) => {
      const diff = (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0);
      if (diff !== 0) return diff;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
  }

  function selectedRun() {
    return wf.selectedRunId ? wf.runs.get(wf.selectedRunId) || null : null;
  }

  function ensureSelection() {
    if (wf.selectedRunId && wf.runs.has(wf.selectedRunId)) return;
    const list = sortedRuns();
    wf.selectedRunId = list.length ? list[0].id : null;
  }

  function diffKey(run) {
    const ext = run && run.extension && typeof run.extension === 'object' ? run.extension : {};
    const patch = ext.patch || {};
    const direct = ext.directDiff || {};
    return [
      run.id,
      run.status || '',
      run.endedAt || 0,
      run.hasDiff ? 1 : 0,
      run.diffStat || '',
      patch.sha256 || '',
      patch.bytes || '',
      patch.complete === true ? 1 : 0,
      direct.sha256 || '',
      direct.bytes || '',
      direct.complete === true ? 1 : 0,
      stagesOf(run).length
    ].join('|');
  }

  function mergeRun(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || typeof snapshot.id !== 'string' || !snapshot.id) return false;
    const prev = wf.runs.get(snapshot.id);
    if (
      prev &&
      Number.isFinite(Number(prev.revision)) &&
      Number.isFinite(Number(snapshot.revision)) &&
      Number(snapshot.revision) < Number(prev.revision)
    ) {
      return false;
    }
    if (prev && diffKey(prev) !== diffKey(snapshot)) {
      wf.diffCache.delete(snapshot.id);
    }
    wf.runs.set(snapshot.id, snapshot);
    return true;
  }

  function scheduleRender(delay) {
    const wait = Math.max(0, Number(delay) || 0);
    if (wf.renderTimer) {
      if (wait >= wf.renderDelay) return;
      clearTimeout(wf.renderTimer);
      wf.renderTimer = null;
    }
    wf.renderDelay = wait;
    wf.renderTimer = window.setTimeout(() => {
      const run = wf.renderTimer;
      wf.renderTimer = null;
      wf.renderDelay = 0;
      if (!run) return;
      renderAll();
    }, wait);
  }

  function renderAll() {
    renderView();
    if (wf.ui) {
      try {
        wf.ui.renderChrome();
      } catch (error) {
        console.error(error);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Diff parsing                                                        */
  /* ------------------------------------------------------------------ */

  function bytesFromString(text) {
    try {
      return new TextEncoder().encode(text);
    } catch {
      return null;
    }
  }

  function decodeUtf8Bytes(bytes) {
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
    } catch {
      let out = '';
      for (const b of bytes) out += String.fromCharCode(b);
      return out;
    }
  }

  function unquoteGitPath(raw) {
    const value = String(raw == null ? '' : raw).trim();
    if (!value.startsWith('"') || !value.endsWith('"') || value.length < 2) return value;
    const body = value.slice(1, -1);
    const bytes = [];
    const pushText = (ch) => {
      const encoded = bytesFromString(ch);
      if (encoded) {
        for (const b of encoded) bytes.push(b);
      } else {
        bytes.push(ch.charCodeAt(0) & 0xff);
      }
    };
    for (let i = 0; i < body.length; i += 1) {
      const ch = body[i];
      if (ch !== '\\' || i + 1 >= body.length) {
        pushText(ch);
        continue;
      }
      const next = body[i + 1];
      if (/[0-7]/.test(next)) {
        let oct = next;
        let j = i + 2;
        while (oct.length < 3 && j < body.length && /[0-7]/.test(body[j])) {
          oct += body[j];
          j += 1;
        }
        bytes.push(parseInt(oct, 8) & 0xff);
        i = j - 1;
        continue;
      }
      const escapes = {
        n: 0x0a,
        t: 0x09,
        r: 0x0d,
        '"': 0x22,
        '\\': 0x5c,
        a: 0x07,
        b: 0x08,
        f: 0x0c,
        v: 0x0b
      };
      if (escapes[next] !== undefined) {
        bytes.push(escapes[next]);
      } else {
        pushText(next);
      }
      i += 1;
    }
    return decodeUtf8Bytes(bytes);
  }

  function stripDiffPrefix(pathValue) {
    const value = String(pathValue || '');
    if (value.startsWith('a/') || value.startsWith('b/')) return value.slice(2);
    return value;
  }

  function findClosingQuote(text, startIndex) {
    for (let i = startIndex + 1; i < text.length; i += 1) {
      if (text[i] === '\\') {
        i += 1;
        continue;
      }
      if (text[i] === '"') return i;
    }
    return -1;
  }

  function parseDiffHeaderPaths(rest) {
    const value = String(rest || '');
    if (value.startsWith('"')) {
      const close = findClosingQuote(value, 0);
      if (close > 0) {
        const oldPath = stripDiffPrefix(unquoteGitPath(value.slice(0, close + 1)));
        const remainder = value.slice(close + 1).trim();
        const newPath = remainder.startsWith('"')
          ? stripDiffPrefix(unquoteGitPath(remainder))
          : stripDiffPrefix(unquoteGitPath(remainder));
        return { oldPath, newPath };
      }
    }
    const split = value.lastIndexOf(' b/');
    if (split > 1 && value.startsWith('a/')) {
      return {
        oldPath: stripDiffPrefix(unquoteGitPath(value.slice(0, split))),
        newPath: stripDiffPrefix(unquoteGitPath(value.slice(split + 1)))
      };
    }
    const space = value.indexOf(' ');
    if (space > 0) {
      return {
        oldPath: stripDiffPrefix(unquoteGitPath(value.slice(0, space))),
        newPath: stripDiffPrefix(unquoteGitPath(value.slice(space + 1)))
      };
    }
    return { oldPath: '', newPath: stripDiffPrefix(unquoteGitPath(value)) };
  }

  function parseMarkerPath(rest, prefix) {
    let value = String(rest || '');
    const tab = value.indexOf('\t');
    if (tab !== -1) value = value.slice(0, tab);
    value = unquoteGitPath(value.trim());
    if (value === '/dev/null') return '/dev/null';
    if (prefix === 'a' && value.startsWith('a/')) return value.slice(2);
    if (prefix === 'b' && value.startsWith('b/')) return value.slice(2);
    return value;
  }

  function makeDiffFile(oldPath, newPath) {
    return {
      oldPath: oldPath || '',
      newPath: newPath || '',
      path: newPath || oldPath || '',
      status: 'M',
      adds: 0,
      dels: 0,
      binary: false,
      isNew: false,
      isDeleted: false,
      isRename: false,
      isCopy: false,
      renameFrom: '',
      renameTo: '',
      copyFrom: '',
      copyTo: '',
      modeChanged: false,
      sawMinus: false,
      sawPlus: false,
      lines: []
    };
  }

  function parseUnifiedDiff(text) {
    const rawLines = String(text || '').split(/\r?\n/);
    if (rawLines.length && rawLines[rawLines.length - 1] === '') rawLines.pop();
    const files = [];
    let current = null;
    let inHunk = false;
    let oldNo = 0;
    let newNo = 0;

    const pushMeta = (line) => {
      current.lines.push({ kind: 'meta', text: line });
    };

    for (const line of rawLines) {
      if (line.startsWith('diff --git ')) {
        const paths = parseDiffHeaderPaths(line.slice('diff --git '.length));
        current = makeDiffFile(paths.oldPath, paths.newPath);
        current.lines.push({ kind: 'meta', text: line });
        files.push(current);
        inHunk = false;
        continue;
      }
      if (!current) {
        if (line.startsWith('--- ')) {
          const oldPath = parseMarkerPath(line.slice(4), 'a');
          current = makeDiffFile(oldPath === '/dev/null' ? '' : oldPath, '');
          if (oldPath === '/dev/null') current.isNew = true;
          current.sawMinus = true;
          current.lines.push({ kind: 'meta', text: line });
          files.push(current);
          inHunk = false;
        }
        continue;
      }
      if (!inHunk && line.startsWith('--- ') && !current.sawMinus) {
        current.sawMinus = true;
        const oldPath = parseMarkerPath(line.slice(4), 'a');
        if (oldPath === '/dev/null') {
          current.isNew = true;
          current.oldPath = '';
        } else {
          current.oldPath = oldPath;
        }
        current.lines.push({ kind: 'meta', text: line });
        continue;
      }
      if (!inHunk && line.startsWith('+++ ')) {
        current.sawPlus = true;
        const newPath = parseMarkerPath(line.slice(4), 'b');
        if (newPath === '/dev/null') {
          current.isDeleted = true;
          current.newPath = '';
        } else {
          current.newPath = newPath;
        }
        current.lines.push({ kind: 'meta', text: line });
        continue;
      }
      if (line.startsWith('@@')) {
        const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
        if (match) {
          oldNo = parseInt(match[1], 10);
          newNo = parseInt(match[2], 10);
        }
        inHunk = true;
        current.lines.push({ kind: 'hunk', text: line });
        continue;
      }
      if (inHunk) {
        if (line.startsWith('+')) {
          current.adds += 1;
          current.lines.push({ kind: 'add', text: line.slice(1), sign: '+', oldNo: '', newNo: newNo });
          newNo += 1;
          continue;
        }
        if (line.startsWith('-')) {
          current.dels += 1;
          current.lines.push({ kind: 'del', text: line.slice(1), sign: '-', oldNo: oldNo, newNo: '' });
          oldNo += 1;
          continue;
        }
        if (line.startsWith(' ')) {
          current.lines.push({ kind: 'ctx', text: line.slice(1), sign: ' ', oldNo: oldNo, newNo: newNo });
          oldNo += 1;
          newNo += 1;
          continue;
        }
        if (line.startsWith('\\')) {
          current.lines.push({ kind: 'meta', text: tr('workflow.diff.noNewline') });
          continue;
        }
        if (line === '') {
          current.lines.push({ kind: 'ctx', text: '', sign: ' ', oldNo: oldNo, newNo: newNo });
          oldNo += 1;
          newNo += 1;
          continue;
        }
        current.lines.push({ kind: 'ctx', text: line, sign: ' ', oldNo: oldNo, newNo: newNo });
        oldNo += 1;
        newNo += 1;
        continue;
      }
      // Metadata before the first hunk.
      if (line.startsWith('new file mode')) {
        current.isNew = true;
        pushMeta(line);
        continue;
      }
      if (line.startsWith('deleted file mode')) {
        current.isDeleted = true;
        pushMeta(line);
        continue;
      }
      if (line.startsWith('old mode') || line.startsWith('new mode')) {
        current.modeChanged = true;
        pushMeta(line);
        continue;
      }
      if (line.startsWith('rename from ')) {
        current.isRename = true;
        current.renameFrom = unquoteGitPath(line.slice('rename from '.length));
        pushMeta(line);
        continue;
      }
      if (line.startsWith('rename to ')) {
        current.isRename = true;
        current.renameTo = unquoteGitPath(line.slice('rename to '.length));
        pushMeta(line);
        continue;
      }
      if (line.startsWith('copy from ')) {
        current.isCopy = true;
        current.copyFrom = unquoteGitPath(line.slice('copy from '.length));
        pushMeta(line);
        continue;
      }
      if (line.startsWith('copy to ')) {
        current.isCopy = true;
        current.copyTo = unquoteGitPath(line.slice('copy to '.length));
        pushMeta(line);
        continue;
      }
      if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
        current.binary = true;
        pushMeta(line);
        continue;
      }
      if (line.startsWith('\\')) {
        current.lines.push({ kind: 'meta', text: tr('workflow.diff.noNewline') });
        continue;
      }
      if (
        line.startsWith('index ') ||
        line.startsWith('similarity index') ||
        line.startsWith('dissimilarity index') ||
        line.startsWith('--- ') ||
        line.startsWith('+++ ')
      ) {
        pushMeta(line);
        continue;
      }
      if (line.trim() !== '') {
        pushMeta(line);
      }
    }

    const result = [];
    for (const file of files) {
      if (!file.lines.length) continue;
      let path = file.newPath || file.oldPath || '';
      if (file.copyTo) path = file.copyTo;
      else if (file.renameTo) path = file.renameTo;
      file.path = path || tr('workflow.diff.fileFallback');
      if (file.isCopy) file.status = 'C';
      else if (file.isRename || (file.oldPath && file.newPath && file.oldPath !== file.newPath)) file.status = 'R';
      else if (file.isNew || file.sawMinus && !file.oldPath) file.status = 'A';
      else if (file.isDeleted || !file.newPath && file.sawPlus) file.status = 'D';
      else file.status = 'M';
      if (file.status === 'A' && !file.newPath) file.newPath = file.path;
      if (file.status === 'D') file.path = file.oldPath || file.path;
      result.push(file);
    }
    return result;
  }

  function diffFileStatusLabel(status) {
    switch (status) {
      case 'A':
        return tr('workflow.diff.statusAdded');
      case 'D':
        return tr('workflow.diff.statusDeleted');
      case 'R':
        return tr('workflow.diff.statusRenamed');
      case 'C':
        return tr('workflow.diff.statusCopied');
      default:
        return tr('workflow.diff.statusModified');
    }
  }

  function diffFileDisplayLabel(files, file, index) {
    const path = file.path || tr('workflow.diff.fileFallback');
    const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
    const base = slash >= 0 ? path.slice(slash + 1) : path;
    if (!base) return path;
    const duplicates = files.filter((entry) => {
      const p = entry.path || '';
      const s = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
      const b = s >= 0 ? p.slice(s + 1) : p;
      return b === base;
    }).length;
    if (duplicates <= 1) return base;
    return path;
  }

  /* ------------------------------------------------------------------ */
  /* Sidebar runs list & nav badge                                       */
  /* ------------------------------------------------------------------ */

  function sidebarCounts() {
    let pending = 0;
    let running = 0;
    for (const run of wf.runs.values()) {
      const info = runStatusInfo(run);
      if (info.pending) pending += 1;
      else if (info.running) running += 1;
    }
    return { pending, running };
  }

  function getNavBadge() {
    const { pending, running } = sidebarCounts();
    if (pending > 0) return { count: pending, kind: 'pending', pending, running };
    if (running > 0) return { count: running, kind: 'running', pending, running };
    return { count: 0, kind: 'pending', pending, running };
  }

  function selectRun(id) {
    if (!id || !wf.runs.has(id)) return;
    if (wf.selectedRunId === id && wf.page === 'detail') return;
    saveComposerViewState();
    wf.page = 'detail';
    wf.selectedRunId = id;
    const run = wf.runs.get(id);
    const ui = getRunUi(id);
    const viewState = wf.ui ? wf.ui.getState() : null;
    if (viewState && viewState.view === 'workflows' && effectiveTab(run, ui) === 'events') {
      ui.unreadEvents = 0;
    }
    renderAll();
  }

  function renderSidebarContext(host) {
    if (!host || !wf.ui) return;
    const active = document.activeElement;
    const hadFocus = Boolean(active && host.contains(active));
    host.replaceChildren();
    if (wf.draft) {
      const draftTitle = String(wf.draft.objective || '').trim().split(/\r?\n/)[0] || tr('sidebar.draftUntitled');
      const draftCwd = String(wf.draft.cwd || '').trim();
      const draftSelected = wf.page === 'compose';
      host.append(h('div', { class: 'context-head' }, h('span', { text: tr('sidebar.workflowDraft') })));
      host.append(
        h(
          'button',
          {
            type: 'button',
            class: `context-item context-draft${draftSelected ? ' selected' : ''}`,
            dataset: { wfDraft: 'true' },
            attrs: {
              'aria-current': draftSelected ? 'true' : undefined,
              title: `${String(wf.draft.objective || '').trim() || tr('sidebar.draftUntitled')}\n${draftCwd}`.trim()
            },
            on: { click: () => showComposerPage({ focusGoal: false }) }
          },
          h('span', { class: 'context-item-title', text: draftTitle }),
          h(
            'div',
            { class: 'context-item-meta' },
            h('span', { class: 'meta-left', text: folderName(draftCwd) || '—' }),
            h('span', { class: 'context-item-time', text: tr('sidebar.draftEditing') })
          )
        )
      );
    }
    const head = h(
      'div',
      { class: 'context-head' },
      h('span', { text: tr('sidebar.recentRuns') }),
      h('span', { class: 'context-item-time', text: tr('sidebar.sortByTime') })
    );
    host.append(head);
    const counts = sidebarCounts();
    if (counts.running > 0 || counts.pending > 0) {
      const parts = [];
      if (counts.running > 0) parts.push(tr('workflow.badge.running', { count: counts.running }));
      if (counts.pending > 0) parts.push(tr('workflow.badge.pending', { count: counts.pending }));
      host.append(
        h('div', {
          class: 'context-empty',
          style: 'padding:0 10px 8px;font-size:11.5px;line-height:1.45',
          text: parts.join(' · ')
        })
      );
    }
    const runs = sortedRuns();
    if (!runs.length) {
      if (!wf.draft) host.append(h('p', { class: 'context-empty', text: tr('sidebar.noRuns') }));
      return;
    }
    const list = h('div', { class: 'context-list' });
    let selectedBtn = null;
    for (const run of runs) {
      const selected = wf.page === 'detail' && run.id === wf.selectedRunId;
      const info = runStatusInfo(run);
      const titleText = runTitle(run);
      const fullObjective = String(run.objective || '').trim() || tr('workflow.detail.noObjective');
      const btn = h(
        'button',
        {
          type: 'button',
          class: `context-item${selected ? ' selected' : ''}`,
          dataset: { runId: run.id },
          attrs: {
            'aria-current': selected ? 'true' : undefined,
            title: `${fullObjective}\n${run.cwd || ''}`.trim()
          },
          on: { click: () => selectRun(run.id) }
        },
        h('span', { class: 'context-item-title', text: titleText }),
        h(
          'div',
          { class: 'context-item-meta' },
          h('span', { class: 'meta-left' }, runStatusPill(info)),
          h('span', { class: 'context-item-time', text: formatShortTime(run.startedAt) })
        )
      );
      if (selected) selectedBtn = btn;
      list.append(btn);
    }
    host.append(list);
    if (hadFocus) {
      const target = selectedBtn || list.querySelector('button');
      if (target) {
        try {
          target.focus({ preventScroll: true });
        } catch {
          /* ignore */
        }
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Empty state & run view                                              */
  /* ------------------------------------------------------------------ */

  function buildEmptyView() {
    const steps = [
      { title: tr('workflow.empty.step1Title'), text: tr('workflow.empty.step1Text') },
      { title: tr('workflow.empty.step2Title'), text: tr('workflow.empty.step2Text') },
      { title: tr('workflow.empty.step3Title'), text: tr('workflow.empty.step3Text') }
    ];
    const card = h(
      'div',
      { class: 'wf-empty-card card' },
      h('h1', { text: tr('workflow.empty.title') }),
      h('p', { text: tr('workflow.empty.lead') }),
      h(
        'div',
        { class: 'wf-empty-steps' },
        ...steps.map((step) => h('div', { class: 'wf-empty-step' }, h('b', { text: step.title }), h('small', { text: step.text })))
      ),
      h('p', { style: 'margin:0', text: tr('workflow.empty.hint') }),
      h(
        'div',
        { style: 'display:flex;justify-content:flex-start;padding-top:2px' },
        h(
          'button',
          {
            type: 'button',
            class: 'primary',
            attrs: { 'data-wf-action': 'new' },
            on: { click: () => openNewDialog() }
          },
          icon('plus'),
          h('span', { text: tr('workflow.form.newButton') })
        )
      )
    );
    return h('div', { class: 'wf-scroll' }, h('div', { class: 'wf-empty' }, card));
  }

  function effectiveTab(run, ui) {
    if (ui && ui.manualTab && TABS.includes(ui.tab)) return ui.tab;
    return defaultTab(run);
  }

  function defaultTab(run) {
    const decision = decisionOf(run);
    const kind = decision ? decision.kind : '';
    if (isRunningStatus(run) || kind === 'writing') return 'events';
    if (kind === 'applied') return run.hasDiff ? 'diff' : 'summary';
    if (run.status === 'failed') {
      if (isTestFailure(run)) return 'test';
      const stages = stagesOf(run);
      for (let i = stages.length - 1; i >= 0; i -= 1) {
        if (stages[i] && stages[i].status === 'failed') return 'output';
      }
      return 'summary';
    }
    if (run.status === 'needs_review') return 'output';
    if (run.status === 'completed') {
      if (kind === 'ready' || kind === 'manual') return run.hasDiff ? 'diff' : 'summary';
      if (kind === 'blocked') {
        const reasons = decision && Array.isArray(decision.reasons) ? decision.reasons : [];
        if (
          reasons.includes('DIRECT_RUN') ||
          reasons.includes('CHECK_EVIDENCE_MISSING') ||
          reasons.includes('PATCH_CHANGED') ||
          reasons.includes('PATCH_INCOMPLETE') ||
          reasons.includes('PATCH_MISSING')
        ) {
          return run.hasDiff ? 'diff' : 'summary';
        }
        return 'summary';
      }
      if (kind === 'uncertain') return 'summary';
      return run.hasDiff ? 'diff' : 'summary';
    }
    if (run.status === 'cancelled') return 'summary';
    return 'events';
  }

  function selectedStage(run, ui) {
    const stages = stagesOf(run);
    if (!stages.length) return null;
    if (ui && ui.manualStage && ui.stageId) {
      const found = stages.find((stage) => stage.id === ui.stageId);
      if (found) return found;
    }
    for (let i = stages.length - 1; i >= 0; i -= 1) {
      if (stages[i] && stages[i].status === 'running') return stages[i];
    }
    for (let i = stages.length - 1; i >= 0; i -= 1) {
      if (stages[i] && stages[i].status === 'failed') return stages[i];
    }
    return stages[stages.length - 1];
  }

  function runIsWorktree(run) {
    return run.isolation === 'worktree' || run.useWorktree === true || Boolean(run.worktreePath);
  }

  function workspacePathOf(run) {
    return run.workspaceDir || run.worktreePath || run.cwd || '';
  }

  function repoPathOf(run) {
    return (
      (run.extension && run.extension.source && run.extension.source.root) || run.repoRoot || ''
    );
  }

  function actionButton(opts) {
    const btn = h(
      'button',
      {
        type: 'button',
        class: opts.cls || 'outline',
        disabled: Boolean(opts.disabled),
        title: opts.title || undefined,
        dataset: opts.dataset || undefined,
        attrs: opts.attrs || undefined,
        on: { click: opts.onClick }
      },
      opts.iconName ? icon(opts.iconName) : null,
      opts.label !== undefined ? h('span', { class: opts.labelClass || 'btn-label', text: opts.label }) : null
    );
    return btn;
  }

  function buildHeader(run, ui) {
    const info = runStatusInfo(run);
    const isWorktree = runIsWorktree(run);
    const titleText = runTitle(run);
    const fullObjective = String(run.objective || '').trim() || tr('workflow.detail.noObjective');
    const titleRow = h(
      'div',
      { class: 'wf-title-row' },
      h('h1', { class: 'wf-title', text: titleText, title: fullObjective }),
      runStatusPill(info)
    );
    const meta = h('div', { class: 'wf-meta' });
    const isolationText = isWorktree
      ? tr('workflow.detail.worktreeShort')
      : run.repoRoot
        ? tr('workflow.detail.directRepoShort')
        : tr('workflow.detail.directShort');
    meta.append(
      h(
        'span',
        { class: 'wf-meta-item' },
        icon(isWorktree ? 'lock' : 'terminal'),
        h('span', { class: 'meta-value', text: isolationText })
      )
    );
    if (isWorktree && run.branch) {
      meta.append(
        h(
          'span',
          { class: 'wf-meta-item mono', title: run.branch },
          icon('branch'),
          h('span', { class: 'meta-value', text: run.branch })
        )
      );
    } else if (!isWorktree) {
      const ref = run.extension && run.extension.source ? run.extension.source.ref : null;
      if (ref) {
        meta.append(
          h(
            'span',
            { class: 'wf-meta-item mono', title: ref },
            icon('branch'),
            h('span', { class: 'meta-value', text: ref })
          )
        );
      }
    }
    if (run.startedAt) {
      const elapsed = formatDurationBetween(run.startedAt, run.endedAt || nowMs());
      meta.append(
        h(
          'span',
          { class: 'wf-meta-item mono', title: tr('workflow.detail.started', { time: formatDateTime(run.startedAt) }) },
          icon('clock'),
          h('span', {
            class: 'meta-value',
            text: elapsed,
            attrs: {
              'data-elapsed-from': String(run.startedAt),
              'data-elapsed-to': run.endedAt ? String(run.endedAt) : ''
            }
          })
        )
      );
    }
    if (run.testCommand) {
      const testText = tr('workflow.detail.testChip', { command: run.testCommand });
      meta.append(
        h(
          'span',
          { class: 'wf-meta-item mono', title: testText },
          icon('test'),
          h('span', { class: 'meta-value', text: testText })
        )
      );
    }

    const actions = h('div', { class: 'wf-actions' });
    const decision = decisionOf(run);
    if (isRunningStatus(run)) {
      if (run.stopRequested) {
        actions.append(
          actionButton({
            iconName: 'stop',
            label: tr('workflow.detail.stoppingButton'),
            cls: 'outline',
            disabled: true,
            dataset: { wfAction: 'stopping' }
          })
        );
      } else {
        actions.append(
          actionButton({
            iconName: 'x',
            label: tr('workflow.detail.stopConfirmAction'),
            cls: 'outline',
            dataset: { wfAction: 'stop' },
            onClick: () => openStopConfirm(run)
          })
        );
      }
    }
    if (decision && (decision.kind === 'ready' || decision.kind === 'manual')) {
      actions.append(
        actionButton({
          iconName: 'download',
          label: tr('workflow.apply.button'),
          cls: 'primary',
          dataset: { wfAction: 'apply' },
          onClick: () => openApplyFlow(run.id)
        })
      );
    }
    actions.append(
      actionButton({
        iconName: 'back',
        label: tr('workflow.runs.reuse'),
        cls: 'outline',
        title: tr('workflow.runs.reuseTip'),
        dataset: { wfAction: 'reuse' },
        onClick: () => openNewDialog({ reuseFrom: run })
      })
    );
    const moreBtn = iconButton('more', tr('workflow.detail.openMore'), {
      cls: 'ghost',
      onClick: (event) => openRunMenu(event && event.currentTarget, run)
    });
    moreBtn.dataset.wfAction = 'more';
    moreBtn.setAttribute('aria-haspopup', 'menu');
    actions.append(moreBtn);
    actions.querySelectorAll('button').forEach((btn) => btn.setAttribute('type', 'button'));

    return h(
      'header',
      { class: 'wf-header' },
      h('div', { class: 'wf-title-wrap' }, titleRow, meta),
      actions
    );
  }

  function openRunMenu(trigger, run) {
    if (!trigger) return;
    const workspacePath = workspacePathOf(run);
    const repoPath = repoPathOf(run);
    const copyMsg = tr('common.copied');
    wf.ui.openPopover(trigger, {
      heading: tr('workflow.detail.openMore'),
      items: [
        {
          label: tr('workflow.detail.openWorkspace'),
          icon: 'folder',
          disabled: !workspacePath,
          title: workspacePath ? tr('workflow.detail.openTip', { path: workspacePath }) : '',
          onSelect: () => wf.ui.openPathSafely(workspacePath)
        },
        {
          label: tr('workflow.detail.openRepo'),
          icon: 'repo',
          disabled: !repoPath,
          title: repoPath ? tr('workflow.detail.openTip', { path: repoPath }) : '',
          onSelect: () => wf.ui.openPathSafely(repoPath)
        },
        { separator: true },
        {
          label: tr('workflow.detail.copyRunId'),
          icon: 'copy',
          onSelect: () => wf.ui.copyText(run.id, copyMsg)
        },
        {
          label: tr('workflow.detail.copyWorkspacePath'),
          icon: 'copy',
          disabled: !workspacePath,
          onSelect: () => wf.ui.copyText(workspacePath, copyMsg)
        },
        {
          label: tr('workflow.detail.copyRepoPath'),
          icon: 'copy',
          disabled: !repoPath,
          onSelect: () => wf.ui.copyText(repoPath, copyMsg)
        },
        { separator: true },
        {
          label: tr('workflow.runs.reuse'),
          icon: 'back',
          title: tr('workflow.runs.reuseTip'),
          onSelect: () => openNewDialog({ reuseFrom: run })
        }
      ]
    });
  }

  function openStopConfirm(run) {
    const target = run.worktreePath || run.workspaceDir || run.cwd || '';
    const direct = !runIsWorktree(run);
    let working = false;
    const cancelBtn = h(
      'button',
      {
        type: 'button',
        class: 'outline',
        attrs: { 'data-wf-stop-cancel': 'true' },
        on: { click: () => wf.ui.closeModal('cancel') }
      },
      tr('common.cancel')
    );
    const confirmBtn = h(
      'button',
      {
        type: 'button',
        class: 'danger-fill',
        attrs: { 'data-wf-stop-confirm': 'true' },
        on: {
          click: async () => {
            if (working) return;
            working = true;
            cancelBtn.disabled = true;
            confirmBtn.disabled = true;
            let res;
            try {
              res = await wf.api.cancelWorkflow(run.id);
            } catch (error) {
              res = { ok: false, error: error };
            }
            working = false;
            wf.ui.closeModal('confirm');
            if (res && res.ok) {
              const current = wf.runs.get(run.id);
              if (current) {
                current.stopRequested = true;
                const info = decisionOf(current);
                if (info && info.kind === 'blocked' && Array.isArray(info.reasons)) {
                  if (info.reasons.includes('RUNNING')) {
                    info.reasons = info.reasons.map((r) => (r === 'RUNNING' ? 'STOPPING' : r));
                  }
                }
              }
              wf.ui.showToast(tr('workflow.detail.toastStopRequested'));
              scheduleRender(0);
            } else {
              const err = res && res.error ? res.error : '';
              const errText = typeof err === 'string' ? wfErrorText(err) || err : wfErrorText(err);
              wf.ui.showToast(tr('workflow.detail.toastStopFailed', { error: errText }), 'bad');
            }
          }
        }
      },
      icon('stop'),
      h('span', { text: tr('workflow.detail.stopConfirmAction') })
    );
    const content = [
      h('p', { style: 'margin:0;font-weight:600', text: tr('workflow.detail.stopConfirmBody', { objective: runTitle(run) }) }),
      h('div', { class: 'wf-meta-line', text: tr('workflow.detail.stopConfirmTarget', { target: target || '—' }) }),
      h('div', {
        class: 'notice warn',
        text: tr(direct ? 'workflow.detail.stopConfirmImpactDirect' : 'workflow.detail.stopConfirmImpact')
      })
    ];
    wf.ui.openModal({
      title: tr('workflow.detail.stopConfirmTitle'),
      size: 'small',
      content,
      footer: [cancelBtn, confirmBtn],
      initialFocus: () => cancelBtn
    });
  }

  function buildBanners(run, ui) {
    void ui;
    const decision = decisionOf(run);
    const kind = decision ? decision.kind : '';
    const banners = [];
    if (kind === 'applied' || (run.appliedAt && kind !== 'uncertain')) {
      const appliedAt = (decision && decision.appliedAt) || run.appliedAt;
      const text = appliedAt
        ? `${tr('workflow.state.applied')} · ${tr('workflow.state.appliedAt', { time: formatDateTime(appliedAt) })}`
        : tr('workflow.state.applied');
      banners.push(h('div', { class: 'wf-error-banner ok', attrs: { role: 'status' }, text }));
    }
    if (kind === 'uncertain') {
      banners.push(
        h('div', {
          class: 'wf-error-banner warn',
          attrs: { role: 'status' },
          text: `${tr('workflow.apply.uncertainTitle')} — ${tr('workflow.apply.uncertainGuide')}`
        })
      );
    }
    if (run.status === 'running' && run.stopRequested) {
      banners.push(h('div', { class: 'wf-error-banner warn', attrs: { role: 'status' }, text: tr('workflow.detail.stopRequested') }));
    }
    if (run.status === 'completed' && !runIsWorktree(run) && kind === 'blocked') {
      const reasons = decision && Array.isArray(decision.reasons) ? decision.reasons : [];
      if (reasons.includes('DIRECT_RUN')) {
        banners.push(h('div', { class: 'wf-error-banner info', text: tr('workflow.summary.reasonDirect') }));
      }
    }
    return banners;
  }

  /* ------------------------------------------------------------------ */
  /* Pipeline                                                            */
  /* ------------------------------------------------------------------ */

  function stageVisualState(stage) {
    if (!stage) return 'planned';
    if (stage.status === 'completed') {
      if (stage.kind === 'review') return stage.verdict === 'PASS' ? 'done' : 'warn';
      if (stage.kind === 'test') {
        if (stage.timedOut || stage.signal || (stage.exitCode !== null && stage.exitCode !== undefined && Number(stage.exitCode) !== 0)) {
          return 'failed';
        }
        return 'done';
      }
      return 'done';
    }
    if (stage.status === 'failed') return 'failed';
    if (stage.status === 'running') return 'running';
    if (stage.status === 'cancelled') return 'cancelled';
    return 'planned';
  }

  function stageKindIcon(kind) {
    if (kind === 'plan') return 'plan';
    if (kind === 'implement') return 'code';
    if (kind === 'review') return 'review';
    if (kind === 'fix') return 'fix';
    if (kind === 'test') return 'test';
    return 'workflow';
  }

  function plannedSteps(run) {
    if (!isRunningStatus(run)) return [];
    const roles = run.roles || {};
    const stages = stagesOf(run);
    const has = (kind) => stages.some((stage) => stage.kind === kind);
    const planned = [];
    if (roles.planner && roles.planner !== 'none' && !has('plan')) {
      planned.push({ kind: 'plan', label: stageLabel({ kind: 'plan' }), small: tr('workflow.stage.waiting') });
    }
    if (!has('implement')) {
      planned.push({ kind: 'implement', label: stageLabel({ kind: 'implement' }), small: tr('workflow.stage.waiting') });
    }
    const reviewerOn = roles.reviewer && roles.reviewer !== 'none';
    if (reviewerOn) {
      const reviews = stages.filter((stage) => stage.kind === 'review');
      const fixes = stages.filter((stage) => stage.kind === 'fix');
      let nextReviewAttempt = null;
      let nextFixRound = null;
      if (reviews.length === 0) {
        nextReviewAttempt = 1;
      } else {
        const last = reviews[reviews.length - 1];
        if (last.status === 'completed' && last.verdict === 'FAIL') {
          const attempt = Number(last.attempt) || 1;
          const fixExists = fixes.some((fix) => Number(fix.round) === attempt);
          const maxRounds = Number(run.maxFixRounds) || 0;
          if (!fixExists && attempt <= maxRounds) {
            nextFixRound = attempt;
            nextReviewAttempt = attempt + 1;
          } else if (fixExists) {
            nextReviewAttempt = attempt + 1;
          }
        }
      }
      if (nextFixRound !== null) {
        planned.push({
          kind: 'fix',
          label: stageLabel({ kind: 'fix', round: nextFixRound }),
          small: tr('workflow.stage.waiting')
        });
      }
      if (nextReviewAttempt !== null && !reviews.some((r) => (Number(r.attempt) || 1) === nextReviewAttempt)) {
        planned.push({
          kind: 'review',
          label: stageLabel({ kind: 'review', attempt: nextReviewAttempt }),
          small: tr('workflow.stage.waitingFix')
        });
      }
    }
    if (run.testCommand && !has('test')) {
      planned.push({ kind: 'test', label: stageLabel({ kind: 'test' }), small: tr('workflow.stage.waitingPass') });
    }
    return planned;
  }

  function buildPipeline(run, ui, activeTab) {
    const pipeline = h('div', { class: 'wf-pipeline' });
    const stages = stagesOf(run);
    const current = selectedStage(run, ui);
    const stageFocus = activeTab === 'output' || activeTab === 'test';
    for (const stage of stages) {
      const visual = stageVisualState(stage);
      const selected = stageFocus && current && current.id === stage.id;
      const btn = h('button', {
        type: 'button',
        class: `wf-step ${visual}${selected ? ' selected' : ''}`,
        dataset: { wfStep: stage.id },
        title: tr('workflow.stage.openTip'),
        attrs: { 'aria-current': selected ? 'true' : undefined },
        on: { click: () => selectStage(run, ui, stage) }
      });
      btn.append(buildPipelineNode(stage, visual));
      let labelText = stageLabel(stage);
      if (stage.kind === 'review' && stage.status === 'completed' && stage.verdict !== 'PASS') {
        const suffix = stage.verdict === 'FAIL' ? tr('workflow.stage.verdictFail') : tr('workflow.stage.verdictMissing');
        labelText = `${labelText} · ${suffix}`;
      }
      btn.append(h('strong', { text: labelText }));
      const small = h('small');
      const agentText = stage.agent ? agentShort(stage.agent) : '';
      if (stage.status === 'running' && stage.startedAt) {
        if (agentText) small.append(document.createTextNode(`${agentText} · `));
        small.append(
          h('span', {
            text: formatDurationBetween(stage.startedAt, nowMs()),
            attrs: { 'data-elapsed-from': String(stage.startedAt) }
          })
        );
      } else {
        const duration = stage.startedAt && stage.endedAt ? formatDurationBetween(stage.startedAt, stage.endedAt) : '';
        const parts = [agentText, duration].filter(Boolean);
        if (parts.length) small.textContent = parts.join(' ');
        else small.textContent = stage.status === 'pending' ? tr('workflow.stage.waiting') : stageVisualStateLabel(visual);
      }
      btn.append(small);
      pipeline.append(btn);
    }
    for (const item of plannedSteps(run)) {
      const step = h('div', { class: 'wf-step planned', attrs: { 'aria-disabled': 'true' } });
      const node = h('span', { class: 'wf-node' }, icon(stageKindIcon(item.kind)));
      step.append(node, h('strong', { text: item.label }), h('small', { text: item.small }));
      pipeline.append(step);
    }
    return h('div', { class: 'wf-pipeline-card card' }, pipeline);
  }

  function stageVisualStateLabel(visual) {
    if (visual === 'cancelled') return tr('workflow.stage.cancelled');
    if (visual === 'failed') return tr('workflow.stage.failed');
    if (visual === 'running') return tr('workflow.stage.running');
    return tr('workflow.stage.waiting');
  }

  function buildPipelineNode(stage, visual) {
    const node = h('span', { class: 'wf-node' }, icon(stageKindIcon(stage.kind)));
    if (visual === 'done' || visual === 'warn' || visual === 'failed' || visual === 'cancelled') {
      const tickIcon = visual === 'done' ? 'check' : visual === 'warn' ? 'alert' : visual === 'failed' ? 'x' : 'minus';
      node.append(h('span', { class: 'wf-tick' }, icon(tickIcon)));
    }
    return node;
  }

  function selectStage(run, ui, stage, focusKind) {
    ui.manualStage = true;
    ui.stageId = stage.id;
    ui.manualTab = true;
    ui.tab = stage.kind === 'test' ? 'test' : 'output';
    wf.pendingFocus = { kind: focusKind || 'stage', value: stage.id };
    renderView();
  }

  /* ------------------------------------------------------------------ */
  /* Tabs bar                                                            */
  /* ------------------------------------------------------------------ */

  function statsForRun(run) {
    const ext = run && run.extension && typeof run.extension === 'object' ? run.extension : {};
    const cached = wf.diffCache.get(run.id);
    if (cached && cached.info && cached.info.stats) return cached.info.stats;
    if (ext.patch && ext.patch.stats) return ext.patch.stats;
    if (ext.directDiff && ext.directDiff.stats) return ext.directDiff.stats;
    return null;
  }

  function pathsForRun(run) {
    const ext = run && run.extension && typeof run.extension === 'object' ? run.extension : {};
    const cached = wf.diffCache.get(run.id);
    if (cached && cached.info && Array.isArray(cached.info.paths) && cached.info.paths.length) return cached.info.paths;
    if (ext.patch && Array.isArray(ext.patch.paths)) return ext.patch.paths;
    if (ext.directDiff && Array.isArray(ext.directDiff.paths)) return ext.directDiff.paths;
    return [];
  }

  function buildTabsBar(run, ui, activeTab) {
    const bar = h('div', {
      class: 'wf-tabs',
      attrs: { role: 'tablist', 'aria-label': tr('workflow.tabs.label') }
    });
    const defs = [
      { id: 'diff', iconName: 'diff', label: tr('workflow.tabs.diff') },
      { id: 'output', iconName: 'file', label: tr('workflow.tabs.output') },
      { id: 'test', iconName: 'test', label: tr('workflow.tabs.test') },
      { id: 'events', iconName: 'pulse', label: tr('workflow.tabs.events') },
      { id: 'summary', iconName: 'info', label: tr('workflow.tabs.summary') }
    ];
    const tabButtons = [];
    for (const def of defs) {
      const active = def.id === activeTab;
      const btn = h(
        'button',
        {
          type: 'button',
          class: `wf-tab${active ? ' active' : ''}`,
          dataset: { wfTab: def.id },
          attrs: {
            role: 'tab',
            id: `wf-tab-${def.id}`,
            'aria-selected': active ? 'true' : 'false',
            'aria-controls': 'wf-tabpanel',
            tabindex: active ? '0' : '-1'
          },
          on: {
            click: () => selectTab(run, ui, def.id),
            keydown: (event) => {
              const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
              if (!keys.includes(event.key)) return;
              event.preventDefault();
              const index = TABS.indexOf(def.id);
              let nextIndex = index;
              if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
              else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
              else if (event.key === 'Home') nextIndex = 0;
              else if (event.key === 'End') nextIndex = TABS.length - 1;
              selectTab(run, ui, TABS[nextIndex]);
            }
          }
        },
        icon(def.iconName),
        h('span', { text: def.label })
      );
      if (def.id === 'events' && ui.unreadEvents > 0) {
        btn.append(h('span', { class: 'tab-badge', text: ui.unreadEvents > 99 ? '99+' : String(ui.unreadEvents) }));
      }
      tabButtons.push(btn);
      bar.append(btn);
    }
    const statsNodes = [];
    const stats = statsForRun(run);
    const paths = pathsForRun(run);
    if (run.hasDiff || stats) {
      const files = stats && Number.isFinite(Number(stats.files)) ? Number(stats.files) : paths.length;
      if (files > 0 || stats) {
        statsNodes.push(h('span', { class: 'hide-compact', text: tr('workflow.tabs.statsFiles', { count: files }) }));
        const adds = stats ? Number(stats.adds) || 0 : 0;
        const dels = stats ? Number(stats.dels) || 0 : 0;
        statsNodes.push(h('span', { class: 'add', text: `+${adds}` }));
        statsNodes.push(h('span', { class: 'del', text: `-${dels}` }));
      }
    }
    const testStage = lastStageOfKind(run, 'test');
    if (testStage) {
      if (testStage.status === 'running') {
        statsNodes.push(h('span', { class: 'pill on', text: tr('workflow.status.running') }));
      } else if (testStage.status === 'completed') {
        statsNodes.push(h('span', { class: 'pill ok', text: tr('workflow.tabs.exitCode', { code: 0 }) }));
      } else if (testStage.status === 'failed') {
        if (testStage.timedOut) {
          statsNodes.push(h('span', { class: 'pill bad', text: tr('workflow.tabs.timedOut') }));
        } else if (testStage.signal && (testStage.exitCode === null || testStage.exitCode === undefined)) {
          statsNodes.push(h('span', { class: 'pill bad', text: tr('workflow.tabs.exitSignal', { signal: testStage.signal }) }));
        } else if (testStage.exitCode !== null && testStage.exitCode !== undefined && Number.isFinite(Number(testStage.exitCode))) {
          statsNodes.push(h('span', { class: 'pill bad', text: tr('workflow.tabs.exitCode', { code: testStage.exitCode }) }));
        } else {
          statsNodes.push(h('span', { class: 'pill bad', text: tr('workflow.tabs.testFailed') }));
        }
      } else if (testStage.status === 'cancelled') {
        statsNodes.push(h('span', { class: 'pill', text: tr('workflow.status.cancelled') }));
      }
    }
    if (statsNodes.length) {
      bar.append(h('span', { class: 'wf-tabs-stats', attrs: { role: 'presentation' } }, ...statsNodes));
    }
    return bar;
  }

  function selectTab(run, ui, tab) {
    if (!TABS.includes(tab)) return;
    ui.tab = tab;
    ui.manualTab = true;
    if (tab === 'events') {
      ui.followTail = true;
      ui.unreadEvents = 0;
    }
    wf.pendingFocus = { kind: 'tab', value: tab };
    renderView();
  }

  function buildPanel(run, ui, activeTab) {
    const panel = h('section', { class: 'wf-panel card' });
    panel.append(buildTabsBar(run, ui, activeTab));
    const body = h('div', {
      class: 'wf-tab-body',
      attrs: { id: 'wf-tabpanel', role: 'tabpanel', 'aria-labelledby': `wf-tab-${activeTab}` }
    });
    let content;
    if (activeTab === 'diff') content = buildDiffTab(run, ui);
    else if (activeTab === 'output') content = buildOutputTab(run, ui);
    else if (activeTab === 'test') content = buildTestTab(run, ui);
    else if (activeTab === 'events') content = buildEventsTab(run, ui);
    else content = buildSummaryTab(run, ui);
    if (content) body.append(content);
    panel.append(body);
    return panel;
  }

  /* ------------------------------------------------------------------ */
  /* Diff tab                                                            */
  /* ------------------------------------------------------------------ */

  function ensureDiff(run) {
    const key = diffKey(run);
    const cached = wf.diffCache.get(run.id);
    if (cached && cached.key === key) return;
    const entry = { key, loading: true, error: null, info: null };
    wf.diffCache.set(run.id, entry);
    Promise.resolve()
      .then(() => wf.api.getWorkflowDiffInfo(run.id))
      .then((res) => {
        if (wf.diffCache.get(run.id) !== entry) return;
        entry.loading = false;
        if (res && res.ok) {
          entry.info = res.data && typeof res.data === 'object' ? res.data : {};
        } else {
          entry.error = (res && res.error) || { code: 'DIFF_LOAD_FAILED', message: '' };
        }
        scheduleRender();
      })
      .catch((error) => {
        if (wf.diffCache.get(run.id) !== entry) return;
        entry.loading = false;
        entry.error = { code: 'DIFF_LOAD_FAILED', message: rawErrorText(error) };
        scheduleRender();
      });
  }

  function diffEmptyState(opts) {
    const nodes = [icon(opts.iconName || 'diff')];
    nodes.push(h('h3', { text: opts.title }));
    if (opts.message) nodes.push(h('p', { text: opts.message }));
    if (opts.retry) {
      nodes.push(
        h(
          'button',
          {
            type: 'button',
            class: 'outline',
            attrs: { 'data-wf-diff-retry': 'true' },
            on: { click: opts.retry }
          },
          icon('back'),
          h('span', { text: tr('workflow.diff.retry') })
        )
      );
    }
    return h('div', { class: 'wf-diff-empty' }, ...nodes);
  }

  function diffReasonText(reason) {
    switch (reason) {
      case 'EMPTY':
        return tr('workflow.diff.reasonEmpty');
      case 'MISSING':
        return tr('workflow.diff.reasonMissing');
      case 'INCOMPLETE':
        return tr('workflow.diff.reasonIncomplete');
      case 'CORRUPTED':
        return tr('workflow.diff.reasonCorrupted');
      default:
        return tr('workflow.diff.reasonEmpty');
    }
  }

  function diffNoticeBanners(info) {
    const notes = info && Array.isArray(info.notes) ? info.notes : [];
    const nodes = [];
    if (info && (info.reference || notes.includes('direct_reference'))) {
      nodes.push(h('div', { class: 'notice info', text: tr('workflow.diff.reasonDirectReference') }));
    }
    if (notes.includes('unverified_patch')) {
      nodes.push(h('div', { class: 'notice warn', text: tr('workflow.diff.reasonUnverified') }));
    } else if (info && (info.legacy || notes.includes('legacy_diff_readonly'))) {
      nodes.push(h('div', { class: 'notice warn', text: tr('workflow.diff.reasonLegacy') }));
    }
    if (!nodes.length) return null;
    return h('div', { class: 'wf-diff-banners' }, ...nodes);
  }

  function renderDiffLine(line) {
    if (line.kind === 'hunk') {
      return h('div', { class: 'wf-line hunk' }, h('span', { class: 'code-text', text: line.text }));
    }
    if (line.kind === 'meta') {
      return h('div', { class: 'wf-line meta' }, h('span', { class: 'code-text', text: line.text }));
    }
    const cls = `wf-line${line.kind === 'add' ? ' add' : line.kind === 'del' ? ' del' : ''}`;
    return h(
      'div',
      { class: cls },
      h('span', { class: 'ln', text: line.oldNo === '' || line.oldNo === undefined ? '' : String(line.oldNo) }),
      h('span', { class: 'ln', text: line.newNo === '' || line.newNo === undefined ? '' : String(line.newNo) }),
      h('span', { class: 'mark', text: line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' ' }),
      h('span', { class: 'code-text', text: line.text === '' ? ' ' : line.text })
    );
  }

  function buildDiffFileHead(file) {
    const head = h('div', { class: 'wf-diff-filehead' });
    const pathText =
      file.status === 'R' && file.oldPath && file.newPath && file.oldPath !== file.newPath
        ? `${file.oldPath} → ${file.newPath}`
        : file.path;
    head.append(h('span', { class: 'path', text: pathText, title: pathText }));
    if (file.modeChanged) {
      head.append(h('span', { class: 'tag', text: tr('workflow.diff.modeChanged') }));
    }
    head.append(h('span', { class: 'tag', text: diffFileStatusLabel(file.status) }));
    head.append(
      iconButton('copy', tr('workflow.diff.copyPath'), {
        cls: 'ghost',
        onClick: () => wf.ui.copyText(file.path, tr('workflow.diff.pathCopied'))
      })
    );
    return head;
  }

  function buildDiffTab(run, ui) {
    const key = diffKey(run);
    const cached = wf.diffCache.get(run.id);
    if (!cached || cached.key !== key || cached.loading) {
      ensureDiff(run);
      return h(
        'div',
        { class: 'wf-loading', style: 'flex:1', attrs: { role: 'status' } },
        h('span', { class: 'spinner' }),
        h('span', { text: tr('workflow.diff.loading') })
      );
    }
    if (cached.error) {
      return diffEmptyState({
        iconName: 'alert',
        title: tr('workflow.diff.reasonLoadFailed'),
        message: wfErrorText(cached.error),
        retry: () => {
          wf.diffCache.delete(run.id);
          wf.pendingFocus = { kind: 'tab', value: 'diff' };
          renderView();
        }
      });
    }
    const info = cached.info || {};
    if (!info.available) {
      const reason = info.reason || 'EMPTY';
      const retryable = reason === 'MISSING' || reason === 'CORRUPTED';
      const staleCache = cached;
      return diffEmptyState({
        iconName: reason === 'CORRUPTED' || reason === 'MISSING' ? 'alert' : 'diff',
        title: tr('workflow.diff.emptyTitle'),
        message: diffReasonText(reason),
        retry: retryable
          ? () => {
              if (wf.diffCache.get(run.id) === staleCache) wf.diffCache.delete(run.id);
              wf.pendingFocus = { kind: 'tab', value: 'diff' };
              renderView();
            }
          : null
      });
    }
    const text = String(info.text || '');
    if (!text.trim()) {
      return diffEmptyState({
        iconName: 'diff',
        title: tr('workflow.diff.emptyTitle'),
        message: tr('workflow.diff.reasonEmpty')
      });
    }
    const files = parseUnifiedDiff(text);
    const banners = diffNoticeBanners(info);
    if (!files.length) {
      const main = h('div', { class: 'wf-diff-main' });
      if (banners) main.append(banners);
      main.append(h('div', { class: 'wf-diff-banners' }, h('div', { class: 'notice warn', text: tr('workflow.diff.rawFallback') })));
      main.append(h('pre', { class: 'wf-raw-diff', text, attrs: { tabindex: '0', 'aria-label': tr('workflow.diff.raw') } }));
      return h('div', { class: 'wf-diff-layout', style: 'grid-template-columns:minmax(0,1fr)' }, main);
    }

    let selectedIndex = 0;
    if (ui.manualFile && ui.filePath) {
      const idx = files.findIndex((file) => file.path === ui.filePath);
      if (idx >= 0) selectedIndex = idx;
    }
    const selectedFile = files[selectedIndex] || files[0];
    const totalAdds = files.reduce((sum, file) => sum + file.adds, 0);
    const totalDels = files.reduce((sum, file) => sum + file.dels, 0);
    const fileStats = info.stats && typeof info.stats === 'object' ? info.stats : null;
    const adds = fileStats && Number.isFinite(Number(fileStats.adds)) ? Number(fileStats.adds) : totalAdds;
    const dels = fileStats && Number.isFinite(Number(fileStats.dels)) ? Number(fileStats.dels) : totalDels;

    const filesPanel = h('div', { class: 'wf-files' });
    filesPanel.append(
      h(
        'div',
        { class: 'wf-files-head' },
        h('span', { text: tr('workflow.diff.files') }),
        h('span', { text: String(files.length) })
      )
    );
    files.forEach((file, index) => {
      const active = index === selectedIndex && !ui.rawMode;
      const label = diffFileDisplayLabel(files, file, index);
      const btn = h(
        'button',
        {
          type: 'button',
          class: `wf-file-btn${active ? ' active' : ''}`,
          dataset: { wfFile: file.path, wfFileIndex: String(index) },
          title: file.path,
          attrs: { 'aria-current': active ? 'true' : undefined },
          on: {
            click: () => {
              ui.filePath = file.path;
              ui.manualFile = true;
              ui.rawMode = false;
              ui.scrollTops.diff = 0;
              wf.pendingFocus = { kind: 'file', value: file.path };
              renderView();
            }
          }
        },
        h('span', { class: `wf-file-status st-${file.status}`, text: file.status }),
        h('span', { class: 'wf-file-path', text: label })
      );
      if (file.adds || file.dels) {
        const counts = h('span', { class: 'wf-file-counts' });
        if (file.adds) counts.append(h('span', { class: 'add', text: `+${file.adds}` }));
        if (file.dels) counts.append(h('span', { class: 'del', text: `-${file.dels}` }));
        btn.append(counts);
      }
      filesPanel.append(btn);
    });

    const main = h('div', { class: 'wf-diff-main' });
    if (banners) main.append(banners);
    const bar = h('div', { class: 'wf-diff-bar' });
    const barLeft = h('div', { style: 'display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap' });
    barLeft.append(h('span', { text: tr('workflow.tabs.statsFiles', { count: files.length }) }));
    barLeft.append(h('span', { style: 'color:var(--green);font-weight:600', text: `+${adds}` }));
    barLeft.append(h('span', { style: 'color:var(--red);font-weight:600', text: `-${dels}` }));
    if (info.bytes) barLeft.append(h('span', { class: 'hide-compact', text: tr('workflow.diff.bytes', { bytes: info.bytes }) }));
    bar.append(barLeft);
    const barActions = h('div', { class: 'bar-actions' });
    barActions.append(
      h(
        'button',
        {
          type: 'button',
          title: tr('workflow.diff.copyPatch'),
          on: { click: () => wf.ui.copyText(text, tr('workflow.diff.copied')) }
        },
        icon('copy'),
        h('span', { text: tr('workflow.diff.copyPatch') })
      )
    );
    barActions.append(
      h(
        'button',
        {
          type: 'button',
          dataset: { wfDiffMode: ui.rawMode ? 'unified' : 'raw' },
          attrs: { 'aria-pressed': ui.rawMode ? 'true' : 'false' },
          on: {
            click: () => {
              ui.rawMode = !ui.rawMode;
              ui.scrollTops[ui.rawMode ? 'diff-raw' : 'diff'] = 0;
              wf.pendingFocus = { kind: 'diffMode', value: '' };
              renderView();
            }
          }
        },
        icon(ui.rawMode ? 'diff' : 'code'),
        h('span', { text: ui.rawMode ? tr('workflow.diff.showUnified') : tr('workflow.diff.showRaw') })
      )
    );
    bar.append(barActions);
    main.append(bar);

    if (ui.rawMode) {
      main.append(
        h('pre', {
          class: 'wf-raw-diff',
          text,
          dataset: { wfScroll: 'diff-raw' },
          attrs: { tabindex: '0', 'aria-label': tr('workflow.diff.raw') }
        })
      );
    } else if (selectedFile) {
      main.append(buildDiffFileHead(selectedFile));
      if (selectedFile.binary) {
        main.append(
          h('div', { class: 'wf-binary-notice' }, icon('info'), h('span', { text: tr('workflow.diff.binary') }))
        );
      } else {
        const scroll = h('div', { class: 'wf-diff-scroll', dataset: { wfScroll: 'diff' } });
        if (selectedFile.lines.length > MAX_DIFF_LINES) {
          scroll.append(
            h(
              'div',
              { style: 'padding:12px 16px 0' },
              h('div', { class: 'notice warn', text: tr('workflow.diff.sizeWarning', { count: MAX_DIFF_LINES }) })
            )
          );
        }
        const code = h('div', { class: 'wf-code' });
        const limit = Math.min(selectedFile.lines.length, MAX_DIFF_LINES);
        for (let i = 0; i < limit; i += 1) {
          code.append(renderDiffLine(selectedFile.lines[i]));
        }
        scroll.append(code);
        main.append(scroll);
      }
    } else {
      main.append(
        h('div', { class: 'wf-diff-empty' }, icon('diff'), h('h3', { text: tr('workflow.diff.emptyTitle') }), h('p', { text: tr('workflow.diff.reasonEmpty') }))
      );
    }

    return h('div', { class: 'wf-diff-layout' }, filesPanel, main);
  }

  /* ------------------------------------------------------------------ */
  /* View rendering & scroll/focus restoration                           */
  /* ------------------------------------------------------------------ */

  function currentView() {
    try {
      const viewState = wf.ui ? wf.ui.getState() : null;
      return viewState ? viewState.view : null;
    } catch {
      return null;
    }
  }

  function saveRenderedDetailScrolls(host) {
    const oldUi = wf.renderedRunId ? wf.runUi.get(wf.renderedRunId) : null;
    if (!oldUi || !host) return;
    const detailRoot = host.querySelector('.wf-view:not(.wf-composer-view)');
    if (!detailRoot) return;
    detailRoot.querySelectorAll('[data-wf-scroll]').forEach((node) => {
      const key = node.dataset.wfScroll;
      if (key) oldUi.scrollTops[key] = node.scrollTop;
    });
  }

  function renderView() {
    const host = document.getElementById('view-workflows');
    if (!host || !wf.ui) return;
    if (wf.page === 'detail') saveRenderedDetailScrolls(host);
    if (!wf.stateLoaded && wf.page === null) {
      wf.renderedRunId = null;
      if (!host.querySelector('[data-wf-loading]')) {
        host.replaceChildren(
          h('div', { class: 'wf-view', dataset: { wfLoading: 'true' } }, h('div', { class: 'wf-scroll' }, h('p', { class: 'wf-meta-line', text: tr('memory.loading') })))
        );
      }
      return;
    }
    if (wf.page === 'compose' || (!wf.page && !selectedRun())) {
      wf.page = 'compose';
      wf.renderedRunId = null;
      if (wf.composerMounted && wf.composer && wf.composer.root && host.contains(wf.composer.root) && !wf.composerForceRebuild) {
        return;
      }
      wf.composerForceRebuild = false;
      mountComposer(host);
      return;
    }
    const run = selectedRun();
    if (!run) {
      wf.renderedRunId = null;
      wf.page = 'compose';
      ensureDraft();
      wf.composerForceRebuild = false;
      mountComposer(host);
      return;
    }
    if (wf.composer) saveComposerViewState();
    wf.composer = null;
    wf.composerMounted = false;
    const ui = getRunUi(run.id);
    const activeTab = effectiveTab(run, ui);
    const visible = currentView() === 'workflows';
    if (visible && activeTab === 'events' && ui.unreadEvents) ui.unreadEvents = 0;
    const scroll = h('div', { class: 'wf-scroll' });
    scroll.append(buildHeader(run, ui));
    for (const banner of buildBanners(run, ui)) scroll.append(banner);
    scroll.append(buildPipeline(run, ui, activeTab));
    scroll.append(buildPanel(run, ui, activeTab));
    host.replaceChildren(h('div', { class: 'wf-view' }, scroll));
    wf.renderedRunId = run.id;
    restoreScrollAndBind(host, run, ui);
    restoreFocus(host);
  }

  function restoreFocus(host) {
    const pf = wf.pendingFocus;
    wf.pendingFocus = null;
    if (!pf || !host) return;
    let target = null;
    if (pf.kind === 'tab') target = host.querySelector(`[data-wf-tab="${pf.value}"]`);
    else if (pf.kind === 'stage') target = host.querySelector(`[data-wf-step="${pf.value}"]`);
    else if (pf.kind === 'stageChip') target = host.querySelector(`[data-wf-stage-chip="${pf.value}"]`);
    else if (pf.kind === 'file') {
      target = Array.from(host.querySelectorAll('[data-wf-file]')).find((el) => el.dataset.wfFile === pf.value) || null;
    } else if (pf.kind === 'diffMode') target = host.querySelector('[data-wf-diff-mode]');
    else if (pf.kind === 'feed') target = host.querySelector('[data-wf-scroll="events-feed"]');
    else if (pf.kind === 'action') target = host.querySelector(`[data-wf-action="${pf.value}"]`);
    else if (pf.kind === 'selector') target = host.querySelector(pf.value);
    if (target && typeof target.focus === 'function') {
      try {
        target.focus({ preventScroll: true });
      } catch {
        try {
          target.focus();
        } catch {
          /* ignore */
        }
      }
    }
  }

  function syncEventsFollowUi(wrap, ui, follow) {
    if (!wrap) return;
    const stateEl = wrap.querySelector('[data-wf-events-state]');
    if (stateEl) {
      stateEl.textContent = tr(follow ? 'workflow.events.following' : 'workflow.events.paused');
      stateEl.className = `pill${follow ? ' info' : ''}`;
    }
    const ret = wrap.querySelector('[data-wf-events-return]');
    if (ret) ret.hidden = follow;
  }

  function restoreScrollAndBind(host, run, ui) {
    void run;
    const nodes = host.querySelectorAll('[data-wf-scroll]');
    nodes.forEach((node) => {
      const key = node.dataset.wfScroll || '';
      if (key === 'events-feed') {
        const wrap = node.closest('.wf-events-wrap');
        const stick = () => {
          node.scrollTop = node.scrollHeight;
          syncEventsFollowUi(wrap, ui, true);
        };
        node.addEventListener(
          'scroll',
          () => {
            if (!node.isConnected) return;
            ui.scrollTops[key] = node.scrollTop;
            if (nowMs() < ui.followGuardUntil) return;
            const gap = node.scrollHeight - node.scrollTop - node.clientHeight;
            if (gap <= 24) {
              if (!ui.followTail) {
                ui.followTail = true;
                syncEventsFollowUi(wrap, ui, true);
              }
            } else if (gap >= 80) {
              if (ui.followTail) {
                ui.followTail = false;
                syncEventsFollowUi(wrap, ui, false);
              }
            }
          },
          { passive: true }
        );
        if (ui.followTail) {
          stick();
          if (typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(() => {
              if (node.isConnected && ui.followTail) stick();
            });
          }
        } else {
          const saved = ui.scrollTops[key];
          if (typeof saved === 'number') {
            const maxTop = Math.max(0, node.scrollHeight - node.clientHeight);
            node.scrollTop = Math.min(Math.max(0, saved), maxTop);
          }
          syncEventsFollowUi(wrap, ui, false);
        }
        return;
      }
      const saved = ui.scrollTops[key];
      if (typeof saved === 'number' && saved > 0) node.scrollTop = saved;
      node.addEventListener(
        'scroll',
        () => {
          if (node.isConnected) ui.scrollTops[key] = node.scrollTop;
        },
        { passive: true }
      );
    });
  }

  /* ------------------------------------------------------------------ */
  /* Output tab                                                          */
  /* ------------------------------------------------------------------ */

  function liveStageText(run, stage) {
    if (!stage || stage.status !== 'running') return '';
    const events = wf.events.get(run.id) || [];
    let text = '';
    for (const payload of events) {
      const event = payload.event || {};
      if (payload.stageId === stage.id && event.type === 'message_delta') {
        text += event.text || '';
      }
    }
    return text;
  }

  function stageStatusPillNode(stage) {
    if (stage.status === 'completed') return h('span', { class: 'pill ok', text: statusLabel('completed') });
    if (stage.status === 'failed') return h('span', { class: 'pill bad', text: statusLabel('failed') });
    if (stage.status === 'running') {
      return h('span', { class: 'pill on' }, icon('pulse'), h('span', { text: statusLabel('running') }));
    }
    if (stage.status === 'cancelled') return h('span', { class: 'pill', text: statusLabel('cancelled') });
    if (stage.status === 'skipped') return h('span', { class: 'pill', text: statusLabel('skipped') });
    return h('span', { class: 'pill', text: statusLabel(stage.status || 'pending') });
  }

  function stageVerdictPill(stage) {
    if (!stage || stage.kind !== 'review' || stage.status !== 'completed') return null;
    const verdict = String(stage.verdict || '').toUpperCase();
    const cls = verdict === 'PASS' ? 'ok' : 'warn';
    const tipVerdict = verdict || 'MISSING';
    return h('span', {
      class: `pill ${cls}`,
      title: tr('workflow.verdict.tip', { verdict: tipVerdict }),
      text: verdictLabel(stage.verdict)
    });
  }

  function buildOutputTab(run, ui) {
    const stages = stagesOf(run);
    const scroll = h('div', { class: 'wf-tab-scroll', dataset: { wfScroll: 'output' } });
    if (!stages.length) {
      scroll.append(
        h('p', {
          class: 'wf-empty-inline',
          text: tr(isRunningStatus(run) ? 'workflow.output.preparing' : 'workflow.output.noStages')
        })
      );
      return scroll;
    }
    const stage = selectedStage(run, ui);
    const chips = h('div', {
      class: 'wf-stage-tabs',
      attrs: { role: 'tablist', 'aria-label': tr('workflow.output.stage') }
    });
    for (const item of stages) {
      const active = Boolean(stage && item.id === stage.id);
      const cls = ['wf-stage-chip', `status-${item.status || 'pending'}`];
      if (active) cls.push('active');
      if (item.kind === 'review' && item.status === 'completed' && item.verdict !== 'PASS') cls.push('verdict-fail');
      const glyph = h('span', { class: 'status-glyph' });
      if (item.status === 'completed') {
        glyph.append(icon(item.kind === 'review' && item.verdict !== 'PASS' ? 'alert' : 'check'));
      } else if (item.status === 'failed') glyph.append(icon('x'));
      else if (item.status === 'running') glyph.append(icon('pulse'));
      else if (item.status === 'cancelled') glyph.append(icon('minus'));
      chips.append(
        h(
          'button',
          {
            type: 'button',
            class: cls.join(' '),
            dataset: { wfStageChip: item.id },
            attrs: { role: 'tab', 'aria-selected': active ? 'true' : 'false' },
            on: { click: () => selectStage(run, ui, item, 'stageChip') }
          },
          glyph,
          h('span', { text: stageLabel(item) })
        )
      );
    }
    scroll.append(chips);
    if (!stage) {
      scroll.append(h('p', { class: 'wf-empty-inline', text: tr('workflow.output.stageMissing') }));
      return scroll;
    }
    const head = h('div', { class: 'wf-output-head' });
    head.append(h('h3', { text: stageLabel(stage) }));
    if (stage.agent) {
      head.append(h('span', { class: `pill wf-agent-pill agent-${stage.agent}`, text: agentLabel(stage.agent) }));
    }
    head.append(stageStatusPillNode(stage));
    const verdictPill = stageVerdictPill(stage);
    if (verdictPill) head.append(verdictPill);
    if (stage.startedAt) {
      const dur = formatDurationBetween(stage.startedAt, stage.endedAt || nowMs());
      const elapsedAttrs =
        stage.status === 'running' && !stage.endedAt ? { 'data-elapsed-from': String(stage.startedAt) } : undefined;
      head.append(
        h(
          'span',
          { class: 'wf-meta-item mono' },
          icon('clock'),
          h('span', { class: 'meta-value', text: dur, attrs: elapsedAttrs })
        )
      );
    }
    scroll.append(head);
    if (stage.error) {
      scroll.append(h('div', { class: 'wf-error-banner', attrs: { role: 'alert' }, text: wfErrorText(stage.error) }));
    }
    if (stage.prompt) {
      const details = h('details', { class: 'wf-prompt-details' });
      details.open = Boolean(ui.promptOpen && ui.promptOpen[stage.id]);
      details.append(
        h('summary', { text: stage.kind === 'test' ? tr('workflow.output.command') : tr('workflow.output.prompt') }),
        h('pre', { class: 'wf-pre', text: stage.prompt })
      );
      details.addEventListener('toggle', () => {
        if (!ui.promptOpen) ui.promptOpen = {};
        ui.promptOpen[stage.id] = details.open;
      });
      scroll.append(details);
    }
    scroll.append(h('div', { class: 'wf-output-section-label', text: tr('workflow.output.output') }));
    const output = stage.output || liveStageText(run, stage);
    if (output) {
      scroll.append(h('pre', { class: 'wf-pre', text: output }));
      if (!stage.output && stage.status === 'running') {
        scroll.append(h('p', { class: 'wf-empty-inline', text: tr('workflow.output.liveHint') }));
      }
    } else if (stage.kind === 'test' && stage.status === 'completed') {
      scroll.append(h('pre', { class: 'wf-pre', text: tr('workflow.output.noOutput') }));
    } else {
      scroll.append(
        h('p', {
          class: 'wf-empty-inline',
          text: tr(stage.status === 'running' ? 'workflow.output.waitingLive' : 'workflow.output.noOutputCaptured')
        })
      );
    }
    if (stage.artifact) {
      scroll.append(h('p', { class: 'wf-meta-line', text: tr('workflow.output.artifactNote', { name: stage.artifact }) }));
    }
    return scroll;
  }

  /* ------------------------------------------------------------------ */
  /* Test tab                                                            */
  /* ------------------------------------------------------------------ */

  function testHasFailureSignal(stage) {
    if (!stage) return false;
    if (stage.timedOut || stage.spawnError) return true;
    if (stage.exitCode !== null && stage.exitCode !== undefined && Number.isFinite(Number(stage.exitCode))) {
      return Number(stage.exitCode) !== 0;
    }
    return false;
  }

  function testResultPill(stage) {
    if (stage.status === 'running') {
      return h('span', { class: 'pill on' }, icon('pulse'), h('span', { text: tr('workflow.test.running') }));
    }
    if (stage.status === 'cancelled') return h('span', { class: 'pill', text: statusLabel('cancelled') });
    if (stage.status === 'failed') {
      if (stage.timedOut) return h('span', { class: 'pill bad', text: tr('workflow.test.completedTimeout') });
      if (stage.signal && (stage.exitCode === null || stage.exitCode === undefined)) {
        return h('span', { class: 'pill bad', text: tr('workflow.test.completedSignal', { signal: stage.signal }) });
      }
      if (stage.spawnError) return h('span', { class: 'pill bad', text: tr('workflow.test.completedSpawn') });
      if (stage.exitCode !== null && stage.exitCode !== undefined && Number.isFinite(Number(stage.exitCode))) {
        return h('span', { class: 'pill bad', text: tr('workflow.test.completedFailed', { code: stage.exitCode }) });
      }
      return h('span', { class: 'pill bad', text: tr('workflow.tabs.testFailed') });
    }
    if (stage.status === 'completed') {
      if (stage.timedOut) return h('span', { class: 'pill bad', text: tr('workflow.test.completedTimeout') });
      if (stage.signal && (stage.exitCode === null || stage.exitCode === undefined) && !stage.spawnError) {
        return h('span', { class: 'pill bad', text: tr('workflow.test.completedSignal', { signal: stage.signal }) });
      }
      if (testHasFailureSignal(stage)) {
        const code = stage.exitCode !== null && stage.exitCode !== undefined ? stage.exitCode : 1;
        return h('span', { class: 'pill bad', text: tr('workflow.test.completedFailed', { code }) });
      }
      return h('span', { class: 'pill ok', text: tr('workflow.test.completedOk') });
    }
    return h('span', { class: 'pill', text: statusLabel(stage.status || 'pending') });
  }

  function buildTestTab(run, ui) {
    void ui;
    const scroll = h('div', { class: 'wf-tab-scroll', dataset: { wfScroll: 'test' } });
    const stage = lastStageOfKind(run, 'test');
    const decision = decisionOf(run);
    const skippedTest = Boolean(
      decision &&
        ((Array.isArray(decision.skipped) && decision.skipped.includes('test')) ||
          (Array.isArray(decision.reasons) && decision.reasons.includes('TEST_SKIPPED')))
    );
    if (!run.testCommand && !stage) {
      scroll.append(h('p', { class: 'wf-empty-inline', text: tr('workflow.test.noCommand') }));
      if (skippedTest) scroll.append(h('p', { class: 'wf-meta-line', text: tr('workflow.test.notConfiguredChecksSkipped') }));
      return scroll;
    }
    if (!stage) {
      scroll.append(
        h(
          'div',
          { class: 'wf-test-command' },
          icon('test'),
          h('span', { text: tr('workflow.test.command') }),
          h('code', { text: run.testCommand || '' })
        )
      );
      scroll.append(h('p', { class: 'wf-empty-inline', text: tr('workflow.test.notRun') }));
      if (skippedTest) scroll.append(h('p', { class: 'wf-meta-line', text: tr('workflow.test.notRunChecksSkipped') }));
      return scroll;
    }
    const summary = h('div', { class: 'wf-test-summary' });
    summary.append(testResultPill(stage));
    if (stage.status !== 'running' && !(stage.status === 'completed' && !testHasFailureSignal(stage))) {
      if (stage.timedOut) {
        summary.append(h('span', { class: 'pill bad', text: tr('workflow.test.timedOut') }));
      }
      if (stage.signal) {
        summary.append(
          h('span', { class: 'pill default', text: tr('workflow.test.signalValue') + ': ' + stage.signal })
        );
      }
    }
    const exitLabel =
      stage.exitCode === null || stage.exitCode === undefined
        ? tr('workflow.test.exitCodeNA')
        : String(stage.exitCode);
    const metaBits = [];
    metaBits.push(`${tr('workflow.test.exitCodeValue')}: ${exitLabel}`);
    if (stage.signal) metaBits.push(`${tr('workflow.test.signalValue')}: ${stage.signal}`);
    if (stage.startedAt) {
      const dur = formatDurationBetween(stage.startedAt, stage.endedAt || nowMs());
      metaBits.push(`${tr('workflow.output.duration')}: ${dur}`);
    }
    summary.append(h('span', { class: 'wf-meta-line mono', text: metaBits.join(' · ') }));
    scroll.append(summary);
    scroll.append(
      h(
        'div',
        { class: 'wf-test-command' },
        icon('test'),
        h('span', { text: tr('workflow.test.command') }),
        h('code', { text: stage.prompt || run.testCommand || '' })
      )
    );
    if (stage.error) {
      scroll.append(h('div', { class: 'wf-error-banner', attrs: { role: 'alert' }, text: wfErrorText(stage.error) }));
    }
    const consoleBox = h('div', { class: 'wf-test-console', attrs: { role: 'log', 'aria-label': tr('workflow.test.outputLabel') } });
    consoleBox.append(h('div', { class: 'cmd-line', text: `$ ${stage.prompt || run.testCommand || ''}` }));
    const body = run.testOutput || stage.output || '';
    if (body) {
      const bodyNode = h('div', { text: body });
      consoleBox.append(bodyNode);
      if (stage.outputTruncated) {
        scroll.append(h('p', { class: 'wf-test-note', text: tr('workflow.test.truncated') }));
      }
    } else {
      consoleBox.append(h('div', { class: 'wf-meta-line', text: tr(stage.status === 'running' ? 'workflow.test.running' : 'workflow.test.noOutput') }));
    }
    scroll.append(consoleBox);
    scroll.append(h('p', { class: 'wf-test-note', text: tr('workflow.test.noTestCounts') }));
    return scroll;
  }

  /* ------------------------------------------------------------------ */
  /* Events tab                                                          */
  /* ------------------------------------------------------------------ */

  function buildFeedEntries(events) {
    const entries = [];
    const tools = new Map();
    for (const payload of events) {
      const event = payload && payload.event ? payload.event : {};
      const base = {
        stageId: payload.stageId || null,
        stageKind: payload.stageKind || null,
        agent: payload.agent || payload.stageAgent || null,
        time: payload.receivedAt || null
      };
      const type = event.type || '';
      if (type === 'message_delta') {
        const text = event.text || '';
        if (!text) continue;
        const last = entries[entries.length - 1];
        if (last && last.type === 'message' && last.stageId === base.stageId) last.text += text;
        else entries.push({ ...base, type: 'message', text });
      } else if (type === 'thought_delta') {
        const text = event.text || '';
        if (!text) continue;
        const last = entries[entries.length - 1];
        if (last && last.type === 'thought' && last.stageId === base.stageId) last.text += text;
        else entries.push({ ...base, type: 'thought', text });
      } else if (type === 'tool_call') {
        const entry = {
          ...base,
          type: 'tool',
          toolCallId: event.toolCallId || '',
          title: event.title || tr('workflow.events.toolCall'),
          toolKind: event.kind || '',
          status: event.status || 'pending',
          locations: Array.isArray(event.locations) ? event.locations : [],
          rawInputPreview: event.rawInputPreview || '',
          contentText: ''
        };
        if (entry.toolCallId) tools.set(entry.toolCallId, entry);
        entries.push(entry);
      } else if (type === 'tool_call_update') {
        const id = event.toolCallId || '';
        let entry = id ? tools.get(id) : null;
        if (!entry) {
          entry = {
            ...base,
            type: 'tool',
            toolCallId: id,
            title: event.title || tr('workflow.events.toolCall'),
            toolKind: event.kind || '',
            status: event.status || 'pending',
            locations: [],
            rawInputPreview: '',
            contentText: ''
          };
          if (id) tools.set(id, entry);
          entries.push(entry);
        }
        if (event.title) entry.title = event.title;
        if (event.kind) entry.toolKind = event.kind;
        if (event.status) entry.status = event.status;
        if (Array.isArray(event.locations) && event.locations.length) entry.locations = event.locations;
        if (event.rawInputPreview) entry.rawInputPreview = event.rawInputPreview;
        if (event.contentText) entry.contentText = event.contentText;
      } else if (type === 'permission') {
        entries.push({
          ...base,
          type: 'permission',
          decision: event.decision || 'allow',
          title: event.title || '',
          optionKind: event.optionKind || ''
        });
      } else if (type === 'plan') {
        entries.push({
          ...base,
          type: 'plan',
          planEntries: Array.isArray(event.entries) ? event.entries : []
        });
      } else if (type === 'error') {
        entries.push({
          ...base,
          type: 'error',
          text: event.message ? wfErrorText(event.message) : tr('workflow.events.unknownError')
        });
      } else if (type === 'stage_started' || type === 'stage_completed' || type === 'stage_failed' || type === 'stage_cancelled') {
        const rawStage = event.stage || {};
        const stage = {
          kind: rawStage.kind || base.stageKind,
          attempt: rawStage.attempt,
          round: rawStage.round,
          id: rawStage.id || base.stageId,
          agent: rawStage.agent || base.agent
        };
        const statusMap = {
          stage_started: 'running',
          stage_completed: 'completed',
          stage_failed: 'failed',
          stage_cancelled: 'cancelled'
        };
        const keyMap = {
          stage_started: 'workflow.events.stageStarted',
          stage_completed: 'workflow.events.stageCompleted',
          stage_failed: 'workflow.events.stageFailed',
          stage_cancelled: 'workflow.events.stageCancelled'
        };
        entries.push({
          ...base,
          type: 'stage',
          status: statusMap[type],
          text: tr(keyMap[type], { stage: stageLabel(stage) }),
          stageId: stage.id,
          stageKind: stage.kind || base.stageKind,
          agent: stage.agent || base.agent
        });
      } else if (type === 'workspace_ready') {
        const text =
          event.isolation === 'worktree'
            ? tr('workflow.events.workspaceReadyWorktree', {
                branch: event.branch || '—',
                dir: event.workspaceDir || ''
              })
            : tr('workflow.events.workspaceReadyDirect', { dir: event.workspaceDir || '' });
        entries.push({
          ...base,
          type: 'stage',
          status: 'completed',
          text,
          stageKind: 'workspace',
          agent: null
        });
      } else if (type === 'diff_updated') {
        const text = event.hasDiff
          ? event.stat
            ? tr('workflow.events.diffCapturedStat', { stat: event.stat })
            : tr('workflow.events.diffCaptured')
          : tr('workflow.events.noGitChanges');
        entries.push({
          ...base,
          type: 'stage',
          status: event.hasDiff ? 'completed' : 'skipped',
          text,
          stageKind: 'diff',
          agent: null,
          level: event.error ? 'warn' : ''
        });
        if (event.error) {
          entries.push({ ...base, type: 'meta', text: wfErrorText(event.error), level: 'warn' });
        }
      } else if (type === 'run_completed') {
        const status = event.status || 'completed';
        const label = statusLabel(status);
        const text = event.error
          ? tr('workflow.events.workflowStatusWithError', { status: label, error: wfErrorText(event.error) })
          : tr('workflow.events.workflowStatus', { status: label });
        entries.push({
          ...base,
          type: 'run',
          status,
          text,
          stageKind: null,
          agent: null
        });
      } else if (type === 'run_applied') {
        entries.push({
          ...base,
          type: 'stage',
          status: 'completed',
          text: tr('workflow.events.patchApplied'),
          stageKind: 'apply',
          agent: null
        });
      } else if (type === 'log') {
        entries.push({
          ...base,
          type: 'meta',
          text: event.message ? wfErrorText(event.message) : '',
          level: event.level || ''
        });
      } else if (type === 'turn_completed' && event.cancelled) {
        entries.push({ ...base, type: 'meta', text: tr('workflow.events.turnCancelled'), level: 'warn' });
      }
    }
    return entries;
  }

  function renderFeedEntry(entry) {
    const row = h('div', { class: `wf-entry wf-entry-${entry.type}` });
    const head = h('div', { class: 'wf-entry-head' });
    if (entry.stageKind) {
      head.append(h('span', { class: 'wf-entry-tag', text: kindLabel(entry.stageKind) }));
    }
    if (entry.agent) {
      head.append(
        h('span', { class: `wf-entry-agent agent-${entry.agent}`, text: agentShort(entry.agent) })
      );
    }
    if (entry.time) head.append(h('span', { class: 'wf-entry-time', text: formatClock(entry.time) }));
    if (head.childNodes.length) row.append(head);
    switch (entry.type) {
      case 'message':
        row.append(h('div', { class: 'wf-bubble', text: entry.text }));
        break;
      case 'thought': {
        const box = h('div', { class: 'wf-thought' });
        box.append(h('span', { class: 'wf-thought-label', text: tr('workflow.events.thinking') }));
        box.append(h('div', { text: entry.text }));
        row.append(box);
        break;
      }
      case 'tool': {
        const card = h('div', { class: 'wf-tool' });
        const toolHead = h('div', { class: 'wf-tool-head' });
        if (entry.toolKind) toolHead.append(h('span', { class: 'wf-tool-kind', text: entry.toolKind }));
        toolHead.append(h('span', { class: 'wf-tool-title', text: entry.title || tr('workflow.events.toolCall') }));
        toolHead.append(
          h('span', {
            class: `wf-tool-status status-${entry.status || 'pending'}`,
            text: toolStatusLabel(entry.status)
          })
        );
        card.append(toolHead);
        if (entry.locations && entry.locations.length) {
          const locations = h('div', { class: 'wf-tool-locations' });
          for (const location of entry.locations) {
            locations.append(h('span', { class: 'wf-location', text: String(location) }));
          }
          card.append(locations);
        }
        if (entry.rawInputPreview && entry.rawInputPreview !== entry.title) {
          card.append(h('pre', { class: 'wf-tool-input', text: entry.rawInputPreview }));
        }
        if (entry.contentText) card.append(h('pre', { class: 'wf-tool-output', text: entry.contentText }));
        row.append(card);
        break;
      }
      case 'permission': {
        const title = entry.title || tr('workflow.events.toolCall');
        let text;
        if (entry.decision === 'deny') text = tr('workflow.events.permissionDenied', { title });
        else if (entry.optionKind) text = tr('workflow.events.permissionAllowedOption', { option: entry.optionKind, title });
        else text = tr('workflow.events.permissionAllowed', { title });
        row.append(h('div', { class: 'wf-meta-line', text }));
        break;
      }
      case 'plan': {
        const plan = h('div', { class: 'wf-plan' });
        plan.append(h('div', { class: 'wf-plan-title', text: tr('workflow.events.planTitle') }));
        const list = h('ul', { class: 'wf-plan-list' });
        for (const item of entry.planEntries) {
          const key = PLAN_STATUS_KEYS[item.status];
          list.append(
            h(
              'li',
              { class: `plan-${item.status || 'pending'}` },
              h('span', { class: 'wf-plan-status', text: key ? tr(key) : item.status || '' }),
              h('span', { text: item.content || '' })
            )
          );
        }
        plan.append(list);
        row.append(plan);
        break;
      }
      case 'error':
        row.append(h('div', { class: 'wf-error-line', text: entry.text }));
        break;
      case 'stage':
      case 'run': {
        const line = h('div', { class: `wf-stage-event wf-${entry.type}-event status-${entry.status || 'running'}` });
        line.append(h('span', { class: 'wf-stage-event-dot' }), h('span', { text: entry.text }));
        row.append(line);
        if (entry.type === 'stage' && entry.level === 'warn' && entry.text) {
          /* warning handled by diff meta entry */
        }
        break;
      }
      case 'meta':
        row.append(h('div', { class: `wf-meta-line${entry.level === 'warn' ? ' is-warn' : ''}`, text: entry.text }));
        break;
      default:
        break;
    }
    return row;
  }

  function buildStageRecord(run, stage) {
    void run;
    const rec = h('div', { class: 'wf-record' });
    rec.append(h('span', { class: 'wf-record-time', text: stage.startedAt ? formatClock(stage.startedAt) : '' }));
    const body = h('div', { class: 'wf-record-body' });
    const head = h('div', { class: 'wf-record-head' });
    head.append(h('span', { class: 'wf-entry-tag', text: kindLabel(stage.kind) }));
    head.append(h('strong', { text: stageLabel(stage) }));
    head.append(stageStatusPillNode(stage));
    const verdictPill = stageVerdictPill(stage);
    if (verdictPill) head.append(verdictPill);
    const metaParts = [];
    if (stage.agent) metaParts.push(agentLabel(stage.agent));
    if (stage.startedAt) metaParts.push(formatDurationBetween(stage.startedAt, stage.endedAt || nowMs()));
    if (stage.exitCode !== null && stage.exitCode !== undefined) {
      metaParts.push(tr('workflow.tabs.exitCode', { code: stage.exitCode }));
    }
    if (metaParts.length) head.append(h('span', { class: 'wf-meta-line', text: metaParts.join(' · ') }));
    body.append(head);
    if (stage.error) body.append(h('div', { class: 'wf-error-line', text: wfErrorText(stage.error) }));
    const text = stage.summary || stage.output || '';
    if (text) body.append(h('div', { class: 'wf-record-text', text: truncateText(String(text), 4000) }));
    else if (stage.kind === 'test' && stage.status === 'completed') {
      body.append(h('div', { class: 'wf-record-text', text: tr('workflow.test.noOutput') }));
    }
    rec.append(body);
    return rec;
  }

  function buildRunErrorRecord(run) {
    const rec = h('div', { class: 'wf-record' });
    const time = run.endedAt || run.updatedAt || run.startedAt;
    rec.append(h('span', { class: 'wf-record-time', text: time ? formatClock(time) : '' }));
    const body = h('div', { class: 'wf-record-body' });
    const head = h('div', { class: 'wf-record-head' });
    head.append(h('span', { class: 'pill bad', text: tr('workflow.events.failureTitle') }));
    body.append(head);
    body.append(h('div', { class: 'wf-error-line', text: wfErrorText(run.error) }));
    rec.append(body);
    return rec;
  }

  function buildAppliedRecord(run) {
    const decision = decisionOf(run);
    const appliedAt = (decision && decision.appliedAt) || run.appliedAt;
    const rec = h('div', { class: 'wf-record' });
    rec.append(h('span', { class: 'wf-record-time', text: appliedAt ? formatClock(appliedAt) : '' }));
    const body = h('div', { class: 'wf-record-body' });
    const head = h('div', { class: 'wf-record-head' });
    head.append(h('span', { class: 'pill ok', text: tr('workflow.events.appliedEvent') }));
    body.append(head);
    body.append(h('div', { class: 'wf-record-text', text: tr('workflow.apply.success') }));
    rec.append(body);
    return rec;
  }

  function buildEventsTab(run, ui) {
    const list = wf.events.get(run.id) || [];
    const wrap = h('div', { class: 'wf-events-wrap' });
    if (list.length) {
      const bar = h('div', { class: 'wf-events-bar' });
      bar.append(
        h('span', { class: 'pill info' }, icon('pulse'), h('span', { text: tr('workflow.events.live') })),
        h('span', { text: tr('workflow.events.title') }),
        h('span', {
          class: `pill${ui.followTail ? ' info' : ''}`,
          style: 'margin-left:auto',
          dataset: { wfEventsState: 'true' },
          text: ui.followTail ? tr('workflow.events.following') : tr('workflow.events.paused')
        })
      );
      wrap.append(bar);
      const feed = h('div', {
        class: 'wf-events-feed',
        dataset: { wfScroll: 'events-feed' },
        attrs: { tabindex: '0', 'aria-label': tr('workflow.events.title') }
      });
      const entries = buildFeedEntries(list);
      if (!entries.length) {
        feed.append(
          h('p', {
            class: 'wf-empty-inline',
            text: tr(isRunningStatus(run) ? 'workflow.events.waiting' : 'workflow.events.noneRenderable')
          })
        );
      } else {
        for (const entry of entries) feed.append(renderFeedEntry(entry));
      }
      wrap.append(feed);
      const ret = h(
        'button',
        {
          type: 'button',
          class: 'wf-events-return',
          hidden: ui.followTail,
          dataset: { wfEventsReturn: 'true' },
          on: {
            click: () => {
              ui.followTail = true;
              ui.followGuardUntil = nowMs() + 650;
              wf.pendingFocus = { kind: 'feed' };
              renderView();
            }
          }
        },
        icon('chevron-down'),
        h('span', { text: tr('workflow.events.returnLatest') })
      );
      wrap.append(ret);
      return wrap;
    }
    const bar = h('div', { class: 'wf-events-bar' });
    bar.append(icon('file'), h('span', { text: tr('workflow.events.recordsTitle') }));
    wrap.append(bar);
    const feed = h('div', {
      class: 'wf-events-feed',
      dataset: { wfScroll: 'events-feed' },
      attrs: { tabindex: '0', 'aria-label': tr('workflow.events.recordsTitle') }
    });
    const stages = stagesOf(run);
    const decision = decisionOf(run);
    const hasRecords =
      stages.length > 0 ||
      Boolean(run.error) ||
      Boolean(run.appliedAt) ||
      Boolean(decision && decision.kind === 'applied');
    if (!hasRecords) {
      feed.append(h('p', { class: 'wf-empty-inline', text: tr('workflow.events.noRecords') }));
    } else {
      feed.append(h('div', { class: 'notice info', text: tr('workflow.events.recordsHint') }));
      for (const stage of stages) feed.append(buildStageRecord(run, stage));
      if (run.error) feed.append(buildRunErrorRecord(run));
      if (run.appliedAt) feed.append(buildAppliedRecord(run));
    }
    wrap.append(feed);
    return wrap;
  }

  function handleEvent(payload) {
    if (!payload || !payload.runId) return;
    const runId = payload.runId;
    let list = wf.events.get(runId);
    if (!list) {
      list = [];
      wf.events.set(runId, list);
    }
    list.push({ ...payload, receivedAt: payload.receivedAt || Date.now() });
    if (list.length > MAX_FEED_EVENTS) list.splice(0, list.length - MAX_FEED_EVENTS);
    const event = payload.event || {};
    if (
      event.type === 'diff_updated' ||
      event.type === 'run_completed' ||
      event.type === 'run_applied'
    ) {
      wf.diffCache.delete(runId);
    }
    const run = wf.runs.get(runId);
    if (!run) {
      if (runId === wf.selectedRunId) scheduleRender(0);
      return;
    }
    const ui = getRunUi(runId);
    const visible =
      wf.selectedRunId === runId && currentView() === 'workflows' && effectiveTab(run, ui) === 'events';
    if (!visible && wf.selectedRunId === runId) {
      ui.unreadEvents = Math.min((ui.unreadEvents || 0) + 1, 999);
    }
    if (runId === wf.selectedRunId) scheduleRender(visible ? 60 : 0);
  }

  /* ------------------------------------------------------------------ */
  /* Summary tab                                                         */
  /* ------------------------------------------------------------------ */

  const CHECK_STATE_PILL = {
    passed: 'ok',
    failed: 'bad',
    skipped: '',
    not_configured: '',
    required: 'info',
    missing: 'warn'
  };
  const CHECK_STATE_KEYS = {
    passed: 'workflow.summary.checkStatePassed',
    failed: 'workflow.summary.checkStateFailed',
    skipped: 'workflow.summary.checkStateSkipped',
    not_configured: 'workflow.summary.checkStateNotConfigured',
    required: 'workflow.summary.checkStateRequired',
    missing: 'workflow.summary.checkStateMissing'
  };

  function summaryChecks(run) {
    const roles = run.roles || {};
    const stages = stagesOf(run);
    const decision = decisionOf(run) || {};
    const skipped = Array.isArray(decision.skipped) ? decision.skipped : [];
    const missing = Array.isArray(decision.missing) ? decision.missing : [];
    const running = isRunningStatus(run);
    const settled = !running && run.status !== 'pending';

    let plan = 'required';
    if (!roles.planner || roles.planner === 'none') {
      plan = 'skipped';
    } else {
      const planStages = stages.filter((stage) => stage.kind === 'plan');
      if (planStages.some((stage) => stage.status === 'completed')) plan = 'passed';
      else if (planStages.some((stage) => stage.status === 'failed')) plan = 'failed';
      else plan = settled ? 'missing' : 'required';
    }

    let review = 'required';
    if (!roles.reviewer || roles.reviewer === 'none' || skipped.includes('review')) {
      review = 'skipped';
    } else {
      const reviews = stages.filter((stage) => stage.kind === 'review');
      const lastReview = reviews[reviews.length - 1];
      const reviewMissing = missing.filter((code) => String(code).startsWith('review_'));
      if (reviewMissing.length) {
        review = reviewMissing.some((code) => code !== 'review_missing') ? 'failed' : 'missing';
      } else if (lastReview) {
        if (lastReview.status === 'completed') review = lastReview.verdict === 'PASS' ? 'passed' : 'failed';
        else if (lastReview.status === 'failed') review = 'failed';
        else if (lastReview.status === 'cancelled') review = settled ? 'missing' : 'required';
        else review = 'required';
      } else {
        review = settled ? 'missing' : 'required';
      }
    }

    let test = 'required';
    const testStage = lastStageOfKind(run, 'test');
    const hasTestConfig = Boolean(run.testCommand) || Boolean(testStage);
    const testMissing = missing.filter((code) => String(code).startsWith('test_'));
    if (!hasTestConfig || skipped.includes('test')) {
      test = 'skipped';
    } else if (testMissing.length) {
      test = testMissing.some((code) => code !== 'test_missing') ? 'failed' : 'missing';
    } else if (testStage) {
      if (testStage.status === 'completed') test = testHasFailureSignal(testStage) ? 'failed' : 'passed';
      else if (testStage.status === 'failed') test = 'failed';
      else if (testStage.status === 'cancelled') test = settled ? 'missing' : 'required';
      else test = 'required';
    } else {
      test = settled ? 'missing' : 'required';
    }
    return { plan, review, test };
  }

  function buildCheckLine(label, state) {
    const pillCls = CHECK_STATE_PILL[state] !== undefined ? CHECK_STATE_PILL[state] : '';
    return h(
      'div',
      { class: 'wf-check-line' },
      icon(state === 'passed' ? 'check' : state === 'failed' ? 'x' : state === 'missing' ? 'alert' : 'minus'),
      h('span', { text: label }),
      h('span', {
        class: `pill${pillCls ? ` ${pillCls}` : ''}`,
        style: 'margin-left:auto',
        text: tr(CHECK_STATE_KEYS[state] || 'workflow.summary.checkStateRequired')
      })
    );
  }

  function kvLine(label, value) {
    return h('div', { class: 'wf-kv-line' }, h('span', { class: 'k', text: label }), h('span', { class: 'v', text: value }));
  }

  function decisionReasonList(run, decision) {
    const reasons = decision && Array.isArray(decision.reasons) ? decision.reasons.filter(Boolean) : [];
    if (!reasons.length) return [];
    const items = [];
    for (const reason of reasons) {
      if (reason === 'HISTORY_UNAVAILABLE' && decision && decision.legacy) items.push(tr('workflow.summary.reasonLegacy'));
      else if (DECISION_REASON_KEYS[reason]) items.push(tr(DECISION_REASON_KEYS[reason]));
      else items.push(String(reason));
    }
    const message = decisionMessage(run, decision);
    const filtered = items.filter((text) => text !== message);
    return Array.from(new Set(filtered));
  }

  function buildSummaryTab(run, ui) {
    void ui;
    const decision = decisionOf(run);
    if (run.hasDiff) {
      const cached = wf.diffCache.get(run.id);
      if (!cached || cached.key !== diffKey(run)) ensureDiff(run);
    }
    const scroll = h('div', { class: 'wf-tab-scroll', dataset: { wfScroll: 'summary' } });
    const grid = h('div', { class: 'wf-summary-grid' });

    const decCard = h('div', { class: 'wf-summary-card full' });
    decCard.append(h('h3', { text: tr('workflow.summary.decision') }));
    decCard.append(h('div', { class: 'summary-headline', text: decisionLabel(decision) }));
    decCard.append(h('div', { class: 'summary-message', text: decisionMessage(run, decision) }));
    const reasonLines = decisionReasonList(run, decision);
    if (reasonLines.length) {
      decCard.append(
        h('div', { class: 'wf-output-section-label', style: 'margin:2px 0 0', text: tr('workflow.summary.reasons') }),
        h('ul', { class: 'wf-reason-list' }, ...reasonLines.map((text) => h('li', { text })))
      );
    }
    const decisionMissing = decision && Array.isArray(decision.missing) ? decision.missing : [];
    if (decisionMissing.length) {
      decCard.append(
        h('div', { class: 'wf-output-section-label', style: 'margin:2px 0 0', text: tr('workflow.summary.missing') }),
        h('ul', { class: 'wf-reason-list' }, ...decisionMissing.map((code) => h('li', { text: missingLabel(code) })))
      );
    }
    const requiredAcks = decision && Array.isArray(decision.requiredAcks) ? decision.requiredAcks : [];
    if (requiredAcks.length) {
      decCard.append(
        h('div', { class: 'wf-output-section-label', style: 'margin:2px 0 0', text: tr('workflow.summary.requiredAcks') }),
        h('ul', { class: 'wf-reason-list' }, ...requiredAcks.map((code) => h('li', { text: ackLabel(code) })))
      );
    }
    const skipped = decision && Array.isArray(decision.skipped) ? decision.skipped : [];
    if (skipped.length) {
      decCard.append(
        h('div', { class: 'wf-output-section-label', style: 'margin:2px 0 0', text: tr('workflow.summary.skipped') }),
        h('ul', { class: 'wf-reason-list' }, ...skipped.map((code) => h('li', { text: skippedLabel(code) })))
      );
    }
    grid.append(decCard);

    // Checks
    const checks = summaryChecks(run);
    const checksCard = h('div', { class: 'wf-summary-card' });
    checksCard.append(h('h3', { text: tr('workflow.summary.checks') }));
    checksCard.append(buildCheckLine(tr('workflow.summary.checkPlan'), checks.plan));
    checksCard.append(buildCheckLine(tr('workflow.summary.checkReview'), checks.review));
    const reviews = stagesOf(run).filter((stage) => stage.kind === 'review');
    const lastReview = reviews[reviews.length - 1] || null;
    if (lastReview && lastReview.verdict) {
      checksCard.append(
        h('div', {
          class: 'wf-meta-line',
          text: tr('workflow.summary.verdictLine', { verdict: verdictLabel(lastReview.verdict) })
        })
      );
    } else if (checks.review !== 'skipped') {
      checksCard.append(h('div', { class: 'wf-meta-line', text: tr('workflow.summary.verdictNone') }));
    }
    const truncated =
      Boolean(lastReview && lastReview.inputTruncated) ||
      requiredAcks.includes('REVIEW_INPUT_TRUNCATED');
    if (truncated) {
      checksCard.append(h('div', { class: 'wf-meta-line is-warn', text: tr('workflow.summary.truncatedReview') }));
    }
    checksCard.append(buildCheckLine(tr('workflow.summary.checkTest'), checks.test));
    grid.append(checksCard);

    // Facts
    const factsCard = h('div', { class: 'wf-summary-card' });
    factsCard.append(h('h3', { text: tr('workflow.summary.title') }));
    const kv = h('div', { class: 'wf-kv-list' });
    kv.append(kvLine(tr('workflow.summary.roles'), rolesSummary(run)));
    const isWorktree = runIsWorktree(run);
    const modeText = isWorktree
      ? run.branch
        ? `${tr('workflow.run.modeWorktree')} · ${run.branch}`
        : tr('workflow.run.modeWorktree')
      : run.repoRoot
        ? tr('workflow.detail.directRepoShort')
        : tr('workflow.run.modeDirect');
    kv.append(kvLine(tr('workflow.summary.mode'), modeText));
    kv.append(kvLine(tr('workflow.summary.startedAt'), run.startedAt ? formatDateTime(run.startedAt) : '—'));
    kv.append(kvLine(tr('workflow.summary.endedAt'), run.endedAt ? formatDateTime(run.endedAt) : '—'));
    if (run.startedAt) {
      kv.append(kvLine(tr('workflow.output.duration'), formatDurationBetween(run.startedAt, run.endedAt || nowMs())));
    }
    kv.append(kvLine(tr('workflow.summary.reviewRounds'), String(reviews.length)));
    const fixCount = stagesOf(run).filter((stage) => stage.kind === 'fix').length;
    kv.append(kvLine(tr('workflow.summary.fixRounds'), String(fixCount)));
    const testStage = lastStageOfKind(run, 'test');
    if (testStage) {
      let testExitText;
      if (testStage.timedOut) testExitText = tr('workflow.test.timedOut');
      else if (testStage.signal && (testStage.exitCode === null || testStage.exitCode === undefined)) {
        testExitText = tr('workflow.test.completedSignal', { signal: testStage.signal });
      } else {
        const code =
          testStage.exitCode === null || testStage.exitCode === undefined
            ? tr('workflow.test.exitCodeNA')
            : testStage.exitCode;
        testExitText = tr('workflow.test.exitCode', { code, status: statusLabel(testStage.status) });
      }
      kv.append(kvLine(tr('workflow.summary.testExit'), testExitText));
    } else {
      kv.append(kvLine(tr('workflow.summary.testExit'), tr('workflow.summary.notRun')));
    }
    if (run.error) kv.append(kvLine(tr('workflow.summary.error'), wfErrorText(run.error)));
    const artifactValues = run.artifacts && typeof run.artifacts === 'object' ? Object.values(run.artifacts).filter(Boolean) : [];
    kv.append(kvLine(tr('workflow.summary.artifacts'), artifactValues.length ? artifactValues.join(', ') : tr('workflow.summary.noArtifacts')));
    factsCard.append(kv);

    // Changes
    const changesCard = h('div', { class: 'wf-summary-card' });
    changesCard.append(h('h3', { text: tr('workflow.summary.diffStats') }));
    const cached = wf.diffCache.get(run.id);
    const info = cached && cached.key === diffKey(run) && cached.info ? cached.info : null;
    const stats = (info && info.stats) || statsForRun(run);
    const pathItems = (info && Array.isArray(info.paths) && info.paths.length ? info.paths : null) || pathsForRun(run);
    if (stats) {
      const changesKv = h('div', { class: 'wf-kv-list' });
      changesKv.append(kvLine(tr('workflow.summary.filesChanged', { count: Number(stats.files) || 0 }), ''));
      changesKv.append(kvLine(tr('workflow.summary.adds', { count: Number(stats.adds) || 0 }), ''));
      changesKv.append(kvLine(tr('workflow.summary.dels', { count: Number(stats.dels) || 0 }), ''));
      changesCard.append(changesKv);
    }
    if (pathItems && pathItems.length) {
      const pathList = h('div', { class: 'wf-path-list' });
      for (const item of pathItems) {
        const text = pathDisplay(item);
        if (!text) continue;
        pathList.append(h('span', { class: 'wf-path-chip', text, title: text }));
      }
      changesCard.append(h('div', { class: 'wf-output-section-label', style: 'margin:2px 0 0', text: tr('workflow.summary.paths') }), pathList);
    } else if (run.hasDiff && cached && cached.loading) {
      changesCard.append(h('p', { class: 'wf-empty-inline', text: tr('workflow.diff.loading') }));
    } else if (run.hasDiff && cached && cached.error) {
      changesCard.append(h('p', { class: 'wf-empty-inline', text: tr('workflow.diff.reasonLoadFailed') }));
    } else if (!run.hasDiff && !isRunningStatus(run)) {
      changesCard.append(h('p', { class: 'wf-empty-inline', text: tr('workflow.diff.noChanges') }));
    } else {
      changesCard.append(h('p', { class: 'wf-empty-inline', text: tr('workflow.summary.noPaths') }));
    }
    grid.append(factsCard, changesCard);
    scroll.append(grid, h('p', { class: 'wf-empty-inline', style: 'margin-top:10px', text: tr('workflow.summary.generatedFrom') }));
    return scroll;
  }

  /* ------------------------------------------------------------------ */
  /* Apply flow (preflight ticket -> confirm -> submit)                  */
  /* ------------------------------------------------------------------ */

  const UNCERTAIN_CODES = new Set([
    'APPLY_UNCERTAIN',
    'GIT_TIMEOUT',
    'GIT_SIGNAL',
    'GIT_SPAWN_FAILED',
    'GIT_UNKNOWN',
    'APPLY_INTERRUPTED',
    'RESULT_SAVE_FAILED'
  ]);
  const RETRYABLE_APPLY_CODES = new Set(['TICKET_INVALID', 'APPLY_BUSY', 'SAVE_FAILED', 'RESULT_SAVE_FAILED']);

  function applyCancelButton(opts = {}) {
    return h(
      'button',
      {
        type: 'button',
        class: 'outline',
        disabled: Boolean(opts.disabled),
        dataset: { applyCancel: 'true' },
        on: { click: () => wf.ui.closeModal('cancel') }
      },
      h('span', { text: opts.label || tr('workflow.apply.cancel') })
    );
  }

  function applyCloseButton(label) {
    return h(
      'button',
      {
        type: 'button',
        class: 'primary',
        dataset: { applyClose: 'true' },
        on: { click: () => wf.ui.closeModal('close') }
      },
      h('span', { text: label || tr('common.close') })
    );
  }

  function applyRetryButton(flow) {
    return h(
      'button',
      {
        type: 'button',
        class: 'primary',
        dataset: { applyRetry: 'true' },
        on: { click: () => runPrepare(flow) }
      },
      icon('back'),
      h('span', { text: tr('workflow.apply.refreshTicket') })
    );
  }

  function syncConfirmButton(flow) {
    const btn = document.querySelector('#app-dialog [data-apply-confirm]');
    if (!btn) return;
    const required = Array.isArray(flow.requiredAcks) ? flow.requiredAcks : [];
    btn.disabled = Boolean(flow.busy) || (required.length > 0 && !required.every((code) => flow.acks.has(code)));
  }

  function buildApplyChecking() {
    return [
      h('div', { class: 'apply-banner info' }, icon('info'), h('span', { text: tr('workflow.apply.checking') })),
      h(
        'div',
        { class: 'apply-progress', attrs: { role: 'status' } },
        h('span', { class: 'spinner' }),
        h('span', { text: tr('workflow.apply.checkingTitle') })
      )
    ];
  }

  function applyCheckPill(kind, iconName, text) {
    return h('span', { class: `pill ${kind}` }, icon(iconName), h('span', { text }));
  }

  function buildApplyConfirm(flow, submitting) {
    const run = wf.runs.get(flow.runId) || { objective: '' };
    const pre = flow.preflight || {};
    const report = pre.report || {};
    const source = pre.source || report.source || {};
    const target = pre.target || report.target || {};
    const patch = pre.patch || report.patch || {};
    const dirty = pre.dirty || report.dirty || null;
    const requiredAcks = Array.isArray(flow.requiredAcks) ? flow.requiredAcks : [];
    const nodes = [];
    if (flow.error && flow.error.code === 'ACK_REQUIRED') {
      nodes.push(
        h('div', { class: 'apply-banner bad', attrs: { role: 'alert' } }, icon('alert'), h('span', { text: tr('workflow.apply.ackRequired') }))
      );
    }
    const objectiveText = String(run.objective || '').trim();
    if (objectiveText) {
      nodes.push(
        h(
          'div',
          {},
          h('div', { class: 'preview-section-title', style: 'margin-bottom:4px', text: tr('workflow.preview.objective') }),
          h('div', {
            style: 'font-size:13.5px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere',
            text: objectiveText
          })
        )
      );
    }
    const stats = patch.stats || statsForRun(run) || null;
    const statFiles = stats ? Number(stats.files) || 0 : Array.isArray(patch.paths) ? patch.paths.length : 0;
    const scopeText = tr('workflow.apply.scopeValue', {
      files: statFiles,
      adds: stats ? Number(stats.adds) || 0 : 0,
      dels: stats ? Number(stats.dels) || 0 : 0
    });
    nodes.push(
      h(
        'div',
        { class: 'wf-kv-list' },
        kvLine(tr('workflow.apply.source'), source.branch || source.ref || '—'),
        kvLine(tr('workflow.apply.targetDir'), target.root || '—'),
        kvLine(tr('workflow.apply.targetBranch'), target.ref || '—'),
        kvLine(tr('workflow.apply.targetHead'), target.shortHead || '—'),
        kvLine(tr('workflow.apply.scope'), scopeText)
      )
    );
    if (target.headChanged) {
      nodes.push(
        h('div', { class: 'apply-banner warn' }, icon('alert'), h('span', { text: tr('workflow.apply.headChanged') }))
      );
    }
    if (target.branchChanged) {
      nodes.push(
        h('div', { class: 'apply-banner warn' }, icon('alert'), h('span', { text: tr('workflow.apply.branchChanged') }))
      );
    }
    if (dirty && dirty.ok) {
      if (dirty.dirty) {
        nodes.push(
          h('div', {
            class: 'notice info',
            text: tr('workflow.apply.existingDirty', {
              staged: dirty.stagedCount || 0,
              unstaged: dirty.unstagedCount || 0,
              untracked: dirty.untrackedCount || 0
            })
          })
        );
        const sample = Array.isArray(dirty.sample) ? dirty.sample : [];
        if (sample.length) {
          nodes.push(
            h('div', { class: 'wf-meta-line mono', text: tr('workflow.apply.dirtySample', { list: sample.join(', ') }) })
          );
        }
        if ((Number(dirty.count) || 0) > sample.length) {
          nodes.push(
            h('div', {
              class: 'wf-meta-line',
              text: tr('workflow.apply.dirtyMoreItems', { count: (Number(dirty.count) || 0) - sample.length })
            })
          );
        }
      } else {
        nodes.push(h('div', { class: 'notice ok', text: tr('workflow.apply.existingClean') }));
      }
    }
    const skipped = Array.isArray(report.skipped) ? report.skipped : [];
    const checks = h('div', { class: 'apply-checks' });
    if (skipped.includes('review') || requiredAcks.includes('REVIEW_SKIPPED')) {
      checks.append(applyCheckPill('warn', 'alert', tr('workflow.apply.checkReviewSkipped')));
    } else if (requiredAcks.includes('REVIEW_INPUT_TRUNCATED')) {
      checks.append(applyCheckPill('warn', 'alert', tr('workflow.apply.checkReviewTruncated')));
    } else {
      checks.append(applyCheckPill('ok', 'check', tr('workflow.apply.checkReviewPassShort')));
    }
    if (skipped.includes('test') || requiredAcks.includes('TEST_SKIPPED')) {
      checks.append(applyCheckPill('warn', 'alert', tr('workflow.apply.checkTestSkipped')));
    } else {
      checks.append(applyCheckPill('ok', 'check', tr('workflow.apply.checkTestPass')));
    }
    checks.append(applyCheckPill('ok', 'check', tr('workflow.apply.checkPatchOk')));
    nodes.push(checks);
    nodes.push(h('div', { class: 'notice info', text: tr('workflow.apply.impact') }));
    if (requiredAcks.length) {
      const sorted = requiredAcks.slice().sort();
      const box = h('div', { class: 'apply-ack-box' });
      box.append(
        h('div', { class: 'preview-section-title', style: 'color:inherit', text: tr('workflow.apply.requiredAcksTitle') })
      );
      sorted.forEach((code) => {
        const cb = h('input', { type: 'checkbox', dataset: { applyAck: code } });
        cb.checked = flow.acks.has(code);
        if (submitting) cb.disabled = true;
        cb.addEventListener('change', () => {
          if (cb.checked) flow.acks.add(code);
          else flow.acks.delete(code);
          syncConfirmButton(flow);
        });
        box.append(h('label', { class: 'check-row' }, cb, h('span', { text: ackLabel(code) })));
      });
      nodes.push(box);
    }
    if (submitting) {
      nodes.push(
        h(
          'div',
          { class: 'apply-progress', attrs: { role: 'status' } },
          h('span', { class: 'spinner' }),
          h('span', { text: tr('workflow.apply.applying') })
        )
      );
    }
    return nodes;
  }

  function buildConflictActions(flow, root) {
    const actions = h('div', { class: 'apply-success-actions' });
    actions.append(
      actionButton({
        iconName: 'folder',
        label: tr('workflow.apply.openRepo'),
        cls: 'outline',
        disabled: !root,
        onClick: () => wf.ui.openPathSafely(root)
      })
    );
    actions.append(
      actionButton({
        iconName: 'diff',
        label: tr('workflow.apply.viewDiff'),
        cls: 'outline',
        onClick: () => viewRunDiff(flow)
      })
    );
    return actions;
  }

  function buildApplyConflict(flow) {
    const err = flow.error || {};
    const report = err.report || flow.conflictReport || (flow.preflight && flow.preflight.report) || null;
    const target =
      (report && report.target) || (flow.preflight && flow.preflight.target) || {};
    const params = err.params || {};
    const files =
      Array.isArray(params.files) && params.files.length
        ? params.files
        : report && Array.isArray(report.conflictFiles)
          ? report.conflictFiles
          : [];
    const root = target.root || '';
    const nodes = [];
    nodes.push(
      h('div', { class: 'apply-banner bad', attrs: { role: 'alert' } }, icon('alert'), h('span', { text: tr('workflow.apply.conflictBody') }))
    );
    nodes.push(
      h(
        'div',
        { class: 'wf-kv-list' },
        kvLine(tr('workflow.apply.targetDir'), root || '—'),
        kvLine(tr('workflow.apply.targetBranch'), target.ref || '—'),
        kvLine(tr('workflow.apply.conflictFiles'), files.length ? files.join(', ') : tr('workflow.apply.conflictFilesUnknown'))
      )
    );
    nodes.push(h('div', { class: 'preview-section-title', text: tr('workflow.apply.conflictHeading') }));
    if (err.detail) nodes.push(h('pre', { class: 'apply-diagnostics', text: String(err.detail) }));
    nodes.push(h('div', { class: 'notice info', text: tr('workflow.apply.conflictHint') }));
    nodes.push(buildConflictActions(flow, root));
    return nodes;
  }

  function buildApplyTargetChanged(flow) {
    const err = flow.error || {};
    const report = err.report || (flow.preflight && flow.preflight.report) || null;
    const target = (report && report.target) || (flow.preflight && flow.preflight.target) || {};
    const root = target.root || '';
    const nodes = [];
    nodes.push(
      h('div', { class: 'apply-banner warn', attrs: { role: 'alert' } }, icon('alert'), h('span', { text: tr('workflow.apply.targetChangedBody') }))
    );
    nodes.push(
      h(
        'div',
        { class: 'wf-kv-list' },
        kvLine(tr('workflow.apply.targetDir'), root || '—'),
        kvLine(tr('workflow.apply.targetBranch'), target.ref || '—'),
        kvLine(tr('workflow.apply.targetHead'), target.shortHead || '—')
      )
    );
    if (err.detail) nodes.push(h('pre', { class: 'apply-diagnostics', text: String(err.detail) }));
    nodes.push(buildConflictActions(flow, root));
    return nodes;
  }

  function buildApplyPatchChanged(flow) {
    const err = flow.error || {};
    const run = wf.runs.get(flow.runId);
    const nodes = [];
    nodes.push(
      h('div', { class: 'apply-banner warn', attrs: { role: 'alert' } }, icon('alert'), h('span', { text: tr('workflow.apply.patchChangedBody') }))
    );
    if (err.detail) nodes.push(h('pre', { class: 'apply-diagnostics', text: String(err.detail) }));
    const actions = h('div', { class: 'apply-success-actions' });
    actions.append(
      actionButton({
        iconName: 'diff',
        label: tr('workflow.apply.viewDiff'),
        cls: 'outline',
        onClick: () => viewRunDiff(flow)
      })
    );
    if (run) {
      const ws = workspacePathOf(run);
      actions.append(
        actionButton({
          iconName: 'folder',
          label: tr('workflow.detail.openWorkspace'),
          cls: 'outline',
          disabled: !ws,
          onClick: () => wf.ui.openPathSafely(ws)
        })
      );
    }
    nodes.push(actions);
    return nodes;
  }

  function buildApplyUncertain(flow) {
    const err = flow.error || {};
    const run = wf.runs.get(flow.runId);
    const targetRoot =
      (flow.preflight && flow.preflight.target && flow.preflight.target.root) || repoPathOf(run) || '';
    const innerCode = err.params && err.params.code ? String(err.params.code) : err.code || '';
    const diagParts = [];
    if (innerCode) diagParts.push(`code: ${innerCode}`);
    if (err.message) diagParts.push(`message: ${err.message}`);
    if (err.detail) diagParts.push(String(err.detail));
    if (targetRoot) diagParts.push(`target: ${targetRoot}`);
    const diagText = diagParts.join('\n');
    const nodes = [];
    nodes.push(
      h('div', { class: 'apply-banner warn', attrs: { role: 'alert' } }, icon('alert'), h('span', { text: tr('workflow.apply.uncertainBody') }))
    );
    nodes.push(h('div', { class: 'notice info', text: tr('workflow.apply.uncertainGuide') }));
    if (diagText) nodes.push(h('pre', { class: 'apply-diagnostics', text: diagText }));
    const actions = h('div', { class: 'apply-success-actions' });
    actions.append(
      actionButton({
        iconName: 'copy',
        label: tr('workflow.apply.copyDiagnostics'),
        cls: 'outline',
        onClick: () => wf.ui.copyText(diagText, tr('workflow.apply.diagnosticsCopied'))
      })
    );
    actions.append(
      actionButton({
        iconName: 'folder',
        label: tr('workflow.apply.openTarget'),
        cls: 'outline',
        disabled: !targetRoot,
        onClick: () => wf.ui.openPathSafely(targetRoot)
      })
    );
    actions.append(
      actionButton({
        iconName: 'diff',
        label: tr('workflow.apply.viewDiff'),
        cls: 'outline',
        onClick: () => viewRunDiff(flow)
      })
    );
    nodes.push(actions);
    return nodes;
  }

  function buildApplySuccess(flow) {
    const data = flow.result || {};
    const target = data.target || {};
    const root = target.root || '';
    const nodes = [];
    nodes.push(
      h('div', { class: 'apply-banner ok', attrs: { role: 'status' } }, icon('check'), h('span', { text: tr('workflow.apply.successBody') }))
    );
    nodes.push(
      h(
        'div',
        { class: 'wf-kv-list' },
        kvLine(tr('workflow.apply.targetDir'), root || '—'),
        kvLine(tr('workflow.apply.targetHead'), target.shortHead || (target.head ? String(target.head).slice(0, 7) : '—')),
        kvLine(tr('workflow.apply.targetBranch'), target.ref || '—')
      )
    );
    if (data.appliedAt) {
      nodes.push(
        h('div', { class: 'wf-meta-line', text: tr('workflow.state.appliedAt', { time: formatDateTime(data.appliedAt) }) })
      );
    }
    const actions = h('div', { class: 'apply-success-actions' });
    actions.append(
      actionButton({
        iconName: 'folder',
        label: tr('workflow.apply.openTarget'),
        cls: 'outline',
        disabled: !root,
        onClick: () => wf.ui.openPathSafely(root)
      })
    );
    if (root) {
      actions.append(
        actionButton({
          iconName: 'copy',
          label: tr('workflow.diff.copyPath'),
          cls: 'outline',
          onClick: () => wf.ui.copyText(root, tr('workflow.diff.pathCopied'))
        })
      );
    }
    actions.append(
      actionButton({
        iconName: 'diff',
        label: tr('workflow.apply.viewDiff'),
        cls: 'outline',
        onClick: () => viewRunDiff(flow)
      })
    );
    nodes.push(actions);
    return nodes;
  }

  function buildApplyError(flow) {
    const err = flow.error || {};
    const key = APPLY_ERROR_BANNER_KEYS[err.code];
    const message = key ? tr(key) : wfErrorText(err);
    const nodes = [];
    nodes.push(h('div', { class: 'apply-banner bad', attrs: { role: 'alert' } }, icon('alert'), h('span', { text: message })));
    if (err.code) nodes.push(h('div', { class: 'wf-meta-line mono', text: `code: ${err.code}` }));
    if (err.detail) nodes.push(h('pre', { class: 'apply-diagnostics', text: String(err.detail) }));
    return nodes;
  }

  function applyErrorTitleKey(code) {
    if (APPLY_ERROR_TITLES[code]) return APPLY_ERROR_TITLES[code];
    return 'workflow.apply.statusError';
  }

  function updateApplyModal(flow) {
    if (flow.closed || !flow.modal) return;
    const manual = Array.isArray(flow.requiredAcks) && flow.requiredAcks.length > 0;
    let title = tr('workflow.apply.dialogTitle');
    let content = [];
    let footer = [];
    let footNote = '';
    let canDismiss = true;
    let initialFocus = null;
    const dialog = () => flow.modal && flow.modal.dialog;
    switch (flow.phase) {
      case 'checking':
        title = tr('workflow.apply.checkingTitle');
        content = buildApplyChecking();
        footer = [applyCancelButton()];
        initialFocus = () => {
          const d = dialog();
          return d ? d.querySelector('[data-apply-cancel]') : null;
        };
        break;
      case 'confirm':
      case 'submitting': {
        const submitting = flow.phase === 'submitting';
        title = tr(manual ? 'workflow.apply.manualDialogTitle' : 'workflow.apply.dialogTitle');
        content = buildApplyConfirm(flow, submitting);
        const cancelBtn = applyCancelButton({ disabled: submitting });
        let confirmBtn;
        if (submitting) {
          confirmBtn = h(
            'button',
            { type: 'button', class: 'primary', disabled: true, dataset: { applyConfirm: 'true' } },
            h('span', { class: 'spinner' }),
            h('span', { text: tr('workflow.apply.applying') })
          );
        } else {
          const allAcked = !manual || flow.requiredAcks.every((code) => flow.acks.has(code));
          confirmBtn = h(
            'button',
            {
              type: 'button',
              class: 'primary',
              disabled: !allAcked,
              dataset: { applyConfirm: 'true' },
              on: { click: () => submitApply(flow) }
            },
            icon('check'),
            h('span', { text: tr('workflow.apply.confirm') })
          );
        }
        footer = [cancelBtn, confirmBtn];
        footNote = tr(manual ? 'workflow.apply.footerManual' : 'workflow.apply.footerPreview');
        canDismiss = !submitting;
        initialFocus = () => {
          const d = dialog();
          if (!d) return null;
          if (manual && !submitting) {
            const firstAck = d.querySelector('[data-apply-ack]');
            if (firstAck) return firstAck;
          }
          return d.querySelector('[data-apply-cancel]') || d.querySelector('[data-apply-confirm]');
        };
        break;
      }
      case 'success':
        title = tr('workflow.apply.successTitle');
        content = buildApplySuccess(flow);
        footer = [applyCloseButton()];
        footNote = '';
        canDismiss = true;
        break;
      case 'conflict': {
        const err = flow.error || {};
        title = tr('workflow.apply.conflictTitle');
        content = buildApplyConflict(flow);
        footer = [applyCancelButton(), applyRetryButton(flow)];
        footNote = err.code ? '' : '';
        canDismiss = true;
        break;
      }
      case 'targetChanged':
        title = tr('workflow.apply.targetChangedTitle');
        content = buildApplyTargetChanged(flow);
        footer = [applyCancelButton(), applyRetryButton(flow)];
        footNote = '';
        canDismiss = true;
        break;
      case 'patchChanged':
        title = tr('workflow.apply.patchChangedTitle');
        content = buildApplyPatchChanged(flow);
        footer = [applyCancelButton(), applyRetryButton(flow)];
        footNote = '';
        canDismiss = true;
        break;
      case 'uncertain':
        title = tr('workflow.apply.uncertainTitle');
        content = buildApplyUncertain(flow);
        footer = [applyCloseButton()];
        footNote = '';
        canDismiss = true;
        break;
      default: {
        const code = flow.error && flow.error.code;
        title = tr(applyErrorTitleKey(code));
        content = buildApplyError(flow);
        footer = [applyCancelButton({ label: tr('common.close') })];
        if (RETRYABLE_APPLY_CODES.has(code)) footer.push(applyRetryButton(flow));
        footNote = '';
        canDismiss = true;
        break;
      }
    }
    flow.modal.update({
      title,
      size: '',
      content,
      footer,
      footNote,
      canDismiss,
      closeButton: canDismiss,
      initialFocus
    });
  }

  function viewRunDiff(flow) {
    const run = wf.runs.get(flow.runId);
    const ui = getRunUi(flow.runId);
    ui.tab = 'diff';
    ui.manualTab = true;
    ui.rawMode = false;
    wf.selectedRunId = flow.runId;
    if (wf.ui && typeof wf.ui.closeModal === 'function') wf.ui.closeModal('viewDiff');
    if (run) {
      wf.pendingFocus = { kind: 'tab', value: 'diff' };
      renderAll();
    }
  }

  function applyLocalApplied(runId, data) {
    if (data && data.run && typeof data.run === 'object' && data.run.id === runId) {
      mergeRun(data.run);
    }
    const run = wf.runs.get(runId);
    if (run && (!run.decision || run.decision.kind !== 'applied')) {
      const appliedAt = (data && data.appliedAt) || run.appliedAt || nowMs();
      run.appliedAt = appliedAt;
      run.decision = {
        kind: 'applied',
        reasons: ['APPLIED'],
        requiredAcks: [],
        skipped: [],
        missing: [],
        appliedAt
      };
    }
    if (run) wf.diffCache.delete(runId);
    scheduleRender(0);
  }

  function handleApplyError(flow, err) {
    const code = (err && err.code) || 'UNKNOWN';
    flow.error = {
      code,
      message: (err && err.message) || '',
      params: (err && err.params) || null,
      detail: (err && err.detail) || '',
      report: (err && err.report) || null
    };
    flow.busy = false;
    if (code === 'PATCH_CONFLICT') {
      flow.conflictReport = flow.error.report || (flow.preflight && flow.preflight.report) || null;
      flow.phase = 'conflict';
    } else if (code === 'TARGET_CHANGED') {
      flow.phase = 'targetChanged';
      if (flow.error.report) flow.conflictReport = flow.error.report;
    } else if (code === 'PATCH_CHANGED') {
      flow.phase = 'patchChanged';
    } else if (UNCERTAIN_CODES.has(code)) {
      flow.phase = 'uncertain';
    } else if (code === 'ACK_REQUIRED') {
      flow.phase = 'confirm';
      if (err && err.params && Array.isArray(err.params.requiredAcks)) {
        flow.requiredAcks = err.params.requiredAcks.slice();
        flow.acks = new Set();
      }
    } else {
      flow.phase = 'error';
    }
    updateApplyModal(flow);
    refreshState({ silent: true });
  }

  function runPrepare(flow) {
    const token = (flow.token += 1);
    flow.phase = 'checking';
    flow.busy = true;
    flow.error = null;
    flow.acks = new Set();
    flow.requiredAcks = [];
    flow.conflictReport = null;
    updateApplyModal(flow);
    Promise.resolve()
      .then(() => wf.api.prepareWorkflowApply({ runId: flow.runId }))
      .then((res) => {
        if (flow.closed || token !== flow.token) return;
        flow.busy = false;
        if (res && res.ok && res.data && res.data.ticket) {
          flow.preflight = res.data;
          flow.requiredAcks = Array.isArray(res.data.requiredAcks) ? res.data.requiredAcks.slice() : [];
          flow.acks = new Set();
          flow.error = null;
          flow.phase = 'confirm';
          updateApplyModal(flow);
        } else {
          handleApplyError(flow, (res && res.error) || { code: 'UNKNOWN', message: '' });
        }
      })
      .catch((error) => {
        if (flow.closed || token !== flow.token) return;
        flow.busy = false;
        handleApplyError(flow, { code: 'UNKNOWN', message: rawErrorText(error) });
      });
  }

  function submitApply(flow) {
    if (flow.busy) return;
    const pre = flow.preflight;
    if (!pre || !pre.ticket) {
      runPrepare(flow);
      return;
    }
    const required = Array.isArray(flow.requiredAcks) ? flow.requiredAcks : [];
    const acknowledged = required.filter((code) => flow.acks.has(code));
    if (required.length > 0 && acknowledged.length !== required.length) {
      wf.ui.showToast(tr('workflow.apply.ackRequired'), 'bad');
      return;
    }
    flow.busy = true;
    flow.error = null;
    flow.phase = 'submitting';
    const token = (flow.token += 1);
    updateApplyModal(flow);
    Promise.resolve()
      .then(() =>
        wf.api.applyWorkflow({
          runId: flow.runId,
          ticket: pre.ticket,
          acknowledged
        })
      )
      .then((res) => {
        if (flow.closed || token !== flow.token) return;
        flow.busy = false;
        if (res && res.ok) {
          const data = res.data && typeof res.data === 'object' ? res.data : {};
          flow.result = data;
          flow.phase = 'success';
          applyLocalApplied(flow.runId, data);
          const targetRoot = data.target && data.target.root ? data.target.root : '';
          wf.ui.showToast(tr('workflow.toast.patchApplied', { path: targetRoot }));
          updateApplyModal(flow);
          refreshState({ silent: true });
        } else {
          handleApplyError(flow, (res && res.error) || { code: 'UNKNOWN', message: '' });
        }
      })
      .catch((error) => {
        if (flow.closed || token !== flow.token) return;
        flow.busy = false;
        handleApplyError(flow, { code: 'UNKNOWN', message: rawErrorText(error) });
      });
  }

  function openApplyFlow(runId) {
    const run = wf.runs.get(runId);
    if (!run) return;
    const flow = {
      runId,
      token: 0,
      closed: false,
      phase: 'checking',
      modal: null,
      preflight: null,
      requiredAcks: [],
      acks: new Set(),
      conflictReport: null,
      error: null,
      busy: false,
      result: null
    };
    const modal = wf.ui.openModal({
      title: tr('workflow.apply.checkingTitle'),
      size: '',
      content: buildApplyChecking(),
      footer: [applyCancelButton()],
      canDismiss: true,
      initialFocus: () => {
        const d = document.getElementById('app-dialog');
        return d ? d.querySelector('[data-apply-cancel]') : null;
      },
      onClose: () => {
        flow.closed = true;
        flow.token += 1;
        if (wf.applyFlow === flow) wf.applyFlow = null;
      }
    });
    if (!modal) return;
    flow.modal = modal;
    wf.applyFlow = flow;
    runPrepare(flow);
  }

  function folderName(value) {
    if (wf.ui && typeof wf.ui.folderName === 'function') {
      try {
        return wf.ui.folderName(value);
      } catch {
        /* ignore */
      }
    }
    const raw = String(value || '').replace(/[\\/]+$/, '');
    if (!raw) return '';
    const parts = raw.split(/[\\/]+/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : raw;
  }

  function normalizeComparePath(value) {
    return String(value || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase();
  }

  function clampRounds(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.min(5, Math.max(0, Math.round(n)));
  }

  function effectiveMaxRounds(draft) {
    const reviewer = draft && draft.roles ? draft.roles.reviewer : 'none';
    if (!reviewer || reviewer === 'none') return 0;
    return clampRounds(draft.maxFixRounds);
  }

  function probesBusy() {
    if (wf.ui && typeof wf.ui.getAgentProbeState === 'function') {
      try {
        const st = wf.ui.getAgentProbeState();
        if (st && st.status) return st.status === 'idle' || st.status === 'probing';
      } catch {
        /* fall through */
      }
    }
    return Boolean(wf.probing || (!wf.probes.length && !wf.probesError));
  }

  function agentAvailability(id) {
    if (!id || id === 'none') return { state: 'none' };
    if (wf.ui && typeof wf.ui.agentProbeState === 'function') {
      try {
        const result = wf.ui.agentProbeState(id);
        if (result && result.state) return result;
      } catch {
        /* fall through */
      }
    }
    if (probesBusy()) return { state: 'probing' };
    if (wf.probesError) return { state: 'error', error: wf.probesError };
    const probe = Array.isArray(wf.probes) ? wf.probes.find((item) => item && item.id === id) || null : null;
    if (!probe) return { state: 'missing', error: '' };
    if (probe.available) return { state: 'ok', probe };
    const errText = String(probe.error || '');
    if (/not found/i.test(errText)) return { state: 'missing', probe, error: errText };
    return { state: 'error', probe, error: errText };
  }

  function availableAgentIds() {
    return AGENT_ORDER.filter((id) => agentAvailability(id).state === 'ok');
  }

  function pickFromOrder(order, avail, exclude) {
    const pool = Array.isArray(avail) ? avail : [];
    for (const id of order) {
      if (pool.includes(id) && id !== exclude) return id;
    }
    return '';
  }

  function recommendRolesForMode(mode) {
    const avail = availableAgentIds();
    if (!avail.length) {
      return { planner: 'none', implementer: '', reviewer: 'none', maxFixRounds: mode === 'implement' ? 0 : 1, hasAny: false };
    }
    const implementer = pickFromOrder(IMPLEMENT_ORDER, avail, '') || avail[0];
    if (mode === 'implement') {
      return { planner: 'none', implementer, reviewer: 'none', maxFixRounds: 0, hasAny: true };
    }
    const planner = pickFromOrder(['claude', 'codex', 'kimi', 'opencode'], avail, '') || implementer;
    let reviewer = pickFromOrder(['claude', 'codex', 'kimi', 'opencode'], avail, implementer);
    if (!reviewer) reviewer = pickFromOrder(['claude', 'codex', 'kimi', 'opencode'], avail, '') || implementer;
    return { planner, implementer, reviewer, maxFixRounds: 1, hasAny: true };
  }

  function pickReplacementAgent(roleKey, avail, currentId, roles) {
    const pool = (Array.isArray(avail) ? avail : []).filter((id) => id && id !== currentId);
    if (!pool.length) return '';
    if (roleKey === 'implementer') return pickFromOrder(IMPLEMENT_ORDER, pool, '') || pool[0];
    if (roleKey === 'reviewer') {
      const impl = roles && roles.implementer;
      const different = pickFromOrder(['claude', 'codex', 'kimi', 'opencode'], pool, impl);
      if (different) return different;
      return pickFromOrder(['claude', 'codex', 'kimi', 'opencode'], pool, '') || pool[0];
    }
    return pickFromOrder(['claude', 'codex', 'kimi', 'opencode'], pool, '') || pool[0];
  }

  function resolveWorkflowEntryContext(options = {}) {
    const uiState = wf.ui && typeof wf.ui.getState === 'function' ? wf.ui.getState() : null;
    if (wf.ui && typeof wf.ui.resolveLaunchContext === 'function') {
      try {
        const ctx = wf.ui.resolveLaunchContext({
          intent: 'workflow-new',
          cwd: options.cwd,
          source: options.source,
          activeSession: options.activeSession,
          defaultCwd: uiState ? uiState.defaultCwd : undefined,
          emptyDraft: uiState ? uiState.terminalDraft : undefined
        });
        if (ctx) return ctx;
      } catch {
        /* fall through */
      }
    }
    return {
      cwd: uiState && uiState.defaultCwd ? uiState.defaultCwd : '',
      source: options.source || 'default',
      memoryEnabled: true,
      needsDirectory: false
    };
  }

  function createComposerDraft(cwd, source) {
    wf.draftSeq += 1;
    return {
      id: `draft-${Date.now().toString(36)}-${wf.draftSeq}`,
      revision: 1,
      source: source || 'new-task',
      objective: '',
      cwd: String(cwd || ''),
      roles: { planner: '', implementer: '', reviewer: '' },
      maxFixRounds: 1,
      testCommand: '',
      useWorktree: true,
      mode: 'full',
      editedFields: { objective: false, cwd: false, roles: false, test: false, maxFixRounds: false, useWorktree: false },
      manualAssignment: false,
      reused: false,
      reuseFromId: null,
      reuseFromMode: null,
      rolesRecommended: false,
      dirty: false
    };
  }

  function draftFromRun(run) {
    wf.draftSeq += 1;
    const rawRoles = (run && run.roles) || {};
    const allowed = new Set([...AGENT_IDS, 'none']);
    const pickRole = (value, fallback) => (allowed.has(value) ? value : fallback);
    const implementer = rawRoles.implementer && rawRoles.implementer !== 'none' ? pickRole(rawRoles.implementer, 'codex') : 'codex';
    return {
      id: `draft-${Date.now().toString(36)}-${wf.draftSeq}`,
      revision: 1,
      source: 'reuse',
      objective: String((run && run.objective) || ''),
      cwd: String((run && run.cwd) || ''),
      roles: {
        planner: pickRole(rawRoles.planner, 'none'),
        implementer,
        reviewer: pickRole(rawRoles.reviewer, 'none')
      },
      maxFixRounds: clampRounds(run && run.maxFixRounds),
      testCommand: String((run && run.testCommand) || ''),
      useWorktree: true,
      mode: 'custom',
      editedFields: { objective: true, cwd: true, roles: true, test: true, maxFixRounds: true, useWorktree: true },
      manualAssignment: true,
      reused: true,
      reuseFromId: (run && run.id) || null,
      reuseFromMode: runIsWorktree(run) ? 'worktree' : 'direct',
      rolesRecommended: true,
      dirty: true
    };
  }

  function maybeRecommendRoles(draft) {
    if (!draft || draft.reused || draft.manualAssignment || draft.editedFields.roles) return false;
    if (probesBusy() || wf.probesError) return false;
    if (draft.rolesRecommended && draft.roles.implementer) return false;
    const mode = draft.mode === 'implement' ? 'implement' : 'full';
    const rec = recommendRolesForMode(mode);
    draft.roles = { planner: rec.planner, implementer: rec.implementer, reviewer: rec.reviewer };
    if (!draft.editedFields.maxFixRounds) draft.maxFixRounds = rec.maxFixRounds;
    draft.rolesRecommended = true;
    return true;
  }

  function draftHasEdits(draft) {
    if (!draft) return false;
    return Boolean(
      draft.dirty ||
        String(draft.objective || '').trim() ||
        String(draft.testCommand || '').trim() ||
        draft.reused ||
        draft.manualAssignment
    );
  }

  function ensureDraft() {
    if (wf.draft) return wf.draft;
    const ctx = resolveWorkflowEntryContext();
    wf.draft = createComposerDraft(ctx.cwd, ctx.source || 'new-task');
    maybeRecommendRoles(wf.draft);
    return wf.draft;
  }

  function modeTemplate(mode) {
    const rec = recommendRolesForMode(mode);
    if (!rec.hasAny) return null;
    return {
      id: mode,
      mode,
      name: tr(mode === 'implement' ? 'workflow.composer.modeImplement' : 'workflow.composer.modeFull'),
      roles: { planner: rec.planner, implementer: rec.implementer, reviewer: rec.reviewer },
      maxFixRounds: rec.maxFixRounds
    };
  }

  function templateDiffLines(draft, tpl) {
    const lines = [];
    for (const roleKey of ROLE_KEYS) {
      const from = draft.roles[roleKey] || (roleKey === 'implementer' ? '' : 'none');
      const to = tpl.roles[roleKey];
      if (from !== to) {
        lines.push({
          kind: 'role',
          text: tr('workflow.composer.diffRole', {
            role: roleDisplayName(roleKey),
            from: agentLabel(from),
            to: agentLabel(to)
          })
        });
      }
    }
    const fromRounds = effectiveMaxRounds(draft);
    if (fromRounds !== tpl.maxFixRounds) {
      lines.push({
        kind: 'rounds',
        text: tr('workflow.composer.diffRounds', { from: fromRounds, to: tpl.maxFixRounds })
      });
    }
    return lines;
  }

  function markDraftEdited(ctrl, field) {
    const draft = ctrl.draft;
    if (!draft) return;
    draft.revision = (Number(draft.revision) || 0) + 1;
    draft.dirty = true;
    if (field) draft.editedFields[field] = true;
    ctrl.directConfirm = false;
    ctrl.previewError = null;
    ctrl.needFreshPreview = false;
  }

  function roleDisplayName(roleKey) {
    if (roleKey === 'planner') return tr('workflow.composer.rolePlan');
    if (roleKey === 'implementer') return tr('workflow.composer.roleImplement');
    if (roleKey === 'reviewer') return tr('workflow.composer.roleReview');
    return String(roleKey || '');
  }

  function agentInitials(id) {
    if (id === 'claude') return 'CL';
    if (id === 'codex') return 'CX';
    if (id === 'opencode') return 'OC';
    if (id === 'kimi') return 'KM';
    return '—';
  }

  function renderRoleValue(agentId) {
    if (!agentId || agentId === 'none') return tr('workflow.composer.roleSkipped');
    return agentLabel(agentId);
  }

  function availabilitySignature(roles) {
    const parts = [];
    for (const roleKey of ROLE_KEYS) {
      const id = roles[roleKey];
      if (!id || id === 'none') {
        parts.push(`${roleKey}=none`);
        continue;
      }
      parts.push(`${roleKey}=${id}:${agentAvailability(id).state}`);
    }
    if (probesBusy()) parts.push('probe=busy');
    if (wf.probesError) parts.push(`probe=error:${String(wfErrorText(wf.probesError))}`);
    return parts.join('|');
  }

  function collectRoleIssues(draft) {
    const issues = [];
    const roles = draft.roles || {};
    for (const roleKey of ROLE_KEYS) {
      const id = roles[roleKey];
      if (!id || id === 'none') continue;
      const av = agentAvailability(id);
      if (av.state === 'missing' || av.state === 'error') {
        issues.push({ roleKey, agent: id, state: av.state, error: av.error || '' });
      }
    }
    return issues;
  }

  function inspectionBlockedText(data) {
    const reason = data && data.reason ? data.reason : (data && data.probeReason) || {};
    const code = reason && reason.code;
    if (code === 'NOT_GIT') return tr('workflow.form.isolationNotGit');
    if (code === 'NO_HEAD') return tr('workflow.form.isolationNoHead');
    if (code === 'CWD_UNAVAILABLE' || code === 'CWD_REQUIRED') return tr('workflow.form.isolationCwdMissing');
    if (code === 'GIT_PROBE_FAILED') return tr('workflow.form.isolationProbeFailed');
    return tr('workflow.form.isolationBlocked');
  }

  function inspectRequestKey(ctrl) {
    return `${normalizeComparePath(ctrl.draft.cwd)}||${ctrl.draft.useWorktree ? 'w' : 'd'}`;
  }

  function createComposerController(draft) {
    return {
      draft,
      refs: {},
      root: null,
      projectPickerOpen: false,
      projectDetailsOpen: false,
      inspectTimer: null,
      inspect: { token: 0, loading: false, data: null, error: null, key: '' },
      templateConfirm: null,
      undo: null,
      previewBusy: false,
      submitting: false,
      reviewSnapshot: null,
      reviewModal: null,
      reviewModalOpen: false,
      reviewRefs: null,
      directConfirm: false,
      previewError: null,
      needFreshPreview: false,
      testExpanded: false,
      errors: { objective: '' },
      recentRequest: 0
    };
  }

  /* ------------------------------------------------------------------ */
  /* Composer DOM                                                        */
  /* ------------------------------------------------------------------ */

  function buildComposerObjectiveSection(ctrl) {
    const refs = ctrl.refs;
    const draft = ctrl.draft;
    const objectiveInput = h('textarea', {
      id: 'wf-objective',
      class: 'wf-composer-textarea',
      rows: 3,
      value: draft.objective,
      placeholder: tr('workflow.composer.goalPlaceholder'),
      attrs: { 'aria-label': tr('workflow.composer.goalLabel'), 'aria-describedby': 'wf-objective-error' },
      on: {
        input: (event) => {
          ctrl.draft.objective = event.target.value;
          ctrl.errors.objective = '';
          markDraftEdited(ctrl, 'objective');
          updateComposerObjective(ctrl);
          updateComposerFooter(ctrl);
          if (wf.ui && typeof wf.ui.renderChrome === 'function') {
            try {
              wf.ui.renderChrome();
            } catch {
              /* ignore */
            }
          }
        }
      }
    });
    objectiveInput.value = draft.objective;
    refs.objectiveInput = objectiveInput;
    refs.charCount = h('span', { class: 'wf-composer-count', text: '' });
    refs.objectiveError = h('div', { class: 'field-error', id: 'wf-objective-error', hidden: true });
    const examples = [
      { key: 'fix', labelKey: 'workflow.composer.exampleFix', textKey: 'workflow.composer.exampleFixText' },
      { key: 'feature', labelKey: 'workflow.composer.exampleFeature', textKey: 'workflow.composer.exampleFeatureText' },
      { key: 'test', labelKey: 'workflow.composer.exampleTest', textKey: 'workflow.composer.exampleTestText' }
    ];
    const exampleRow = h('div', { class: 'wf-composer-examples' }, h('small', { text: tr('workflow.composer.examples') }));
    examples.forEach((item, index) => {
      exampleRow.append(
        h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            dataset: { wfExample: String(index) },
            on: { click: () => insertComposerExample(ctrl, item) }
          },
          h('span', { text: tr(item.labelKey) })
        )
      );
    });
    const tools = h('div', { class: 'wf-composer-card-foot' }, exampleRow, refs.charCount);
    return h('section', { class: 'card wf-composer-card wf-compose-card' }, objectiveInput, refs.objectiveError, tools);
  }

  function buildComposerProjectSection(ctrl) {
    const refs = ctrl.refs;
    const draft = ctrl.draft;
    refs.projectPath = h('span', { class: 'wf-composer-project-path mono', text: draft.cwd || '' });
    refs.projectCopy = iconButton('copy', tr('workflow.composer.copyPath'), {
      cls: 'ghost',
      onClick: () => {
        const cwd = String(ctrl.draft.cwd || '').trim();
        if (cwd) copyText(cwd, tr('common.copied'));
      }
    });
    refs.projectMeta = h('div', { class: 'wf-composer-project-meta' });
    refs.projectChangeBtn = h(
      'button',
      {
        type: 'button',
        class: 'link-btn',
        dataset: { wfProjectToggle: 'true' },
        on: {
          click: () => {
            ctrl.projectPickerOpen = !ctrl.projectPickerOpen;
            updateComposerProject(ctrl);
            if (ctrl.projectPickerOpen) {
              loadComposerRecents(ctrl);
              if (refs.projectInput) {
                requestAnimationFrame(() => {
                  try {
                    refs.projectInput.focus();
                  } catch {
                    /* ignore */
                  }
                });
              }
            }
          }
        }
      },
      h('span', { text: tr('workflow.composer.changeProject') })
    );
    refs.projectDetailsBtn = h(
      'button',
      {
        type: 'button',
        class: 'link-btn',
        dataset: { wfProjectDetails: 'true' },
        on: {
          click: () => {
            ctrl.projectDetailsOpen = !ctrl.projectDetailsOpen;
            updateComposerProject(ctrl);
          }
        }
      },
      h('span', { text: tr('workflow.composer.projectDetails') })
    );
    refs.projectDetailsPanel = h('div', { class: 'wf-composer-project-details', hidden: true });
    refs.projectAlert = h('div', { class: 'wf-composer-project-alert' });
    refs.projectInput = h('input', {
      id: 'wf-cwd',
      type: 'text',
      value: draft.cwd,
      placeholder: tr('workflow.composer.projectPlaceholder'),
      attrs: { 'aria-label': tr('workflow.form.cwd'), autocomplete: 'off', spellcheck: 'false' },
      on: {
        input: (event) => {
          ctrl.draft.cwd = event.target.value;
          ctrl.draft.useWorktree = true;
          ctrl.directConfirm = false;
          ctrl.previewError = null;
          markDraftEdited(ctrl, 'cwd');
          updateComposerProject(ctrl);
          updateComposerIsolation(ctrl);
          updateComposerFooter(ctrl);
          scheduleComposerInspect(ctrl, 300);
          if (wf.ui && typeof wf.ui.renderChrome === 'function') {
            try {
              wf.ui.renderChrome();
            } catch {
              /* ignore */
            }
          }
        }
      }
    });
    const browseBtn = h(
      'button',
      {
        type: 'button',
        class: 'outline',
        dataset: { wfBrowse: 'true' },
        on: {
          click: async () => {
            let picked = null;
            try {
              picked = await wf.ui.browseDirectory();
            } catch {
              picked = null;
            }
            if (picked) pickComposerCwd(ctrl, picked);
          }
        }
      },
      icon('folder'),
      h('span', { text: tr('workflow.form.browse') })
    );
    refs.projectRecentList = h('div', { class: 'wf-composer-recent-list' });
    refs.projectPicker = h(
      'div',
      { class: 'wf-composer-project-picker', hidden: true },
      h('div', { class: 'field wf-composer-cwd-field' }, h('span', { class: 'field-label', text: tr('workflow.form.cwd') }), h('div', { class: 'input-with-btn' }, refs.projectInput, browseBtn)),
      h(
        'div',
        { class: 'wf-composer-recent-head' },
        h('span', { class: 'field-label', text: tr('workflow.composer.recentProjects') })
      ),
      refs.projectRecentList
    );
    const head = h(
      'div',
      { class: 'wf-composer-card-head' },
      h('h2', { text: tr('workflow.composer.projectTitle') }),
      h('div', { class: 'wf-composer-head-actions' }, refs.projectDetailsBtn, refs.projectChangeBtn)
    );
    const row = h('div', { class: 'wf-composer-project-row' }, refs.projectPath, refs.projectCopy, refs.projectMeta);
    return h(
      'section',
      { class: 'card wf-composer-card' },
      head,
      row,
      refs.projectAlert,
      refs.projectDetailsPanel,
      refs.projectPicker
    );
  }

  function buildComposerTeamSection(ctrl) {
    const refs = ctrl.refs;
    const draft = ctrl.draft;
    refs.modeButtons = {};
    const modeDefs = [
      { mode: 'full', labelKey: 'workflow.composer.modeFull' },
      { mode: 'implement', labelKey: 'workflow.composer.modeImplement' },
      { mode: 'custom', labelKey: 'workflow.composer.modeCustom' }
    ];
    const modeGroup = h('div', { class: 'seg wf-composer-modes', attrs: { role: 'group' } });
    for (const def of modeDefs) {
      const btn = h(
        'button',
        {
          type: 'button',
          dataset: { wfMode: def.mode },
          attrs: { 'aria-pressed': 'false' },
          on: { click: () => onComposerModeClick(ctrl, def.mode) }
        },
        h('span', { text: tr(def.labelKey) })
      );
      refs.modeButtons[def.mode] = btn;
      modeGroup.append(btn);
    }
    refs.undoBtn = h(
      'button',
      {
        type: 'button',
        class: 'link-btn',
        dataset: { wfUndo: 'true' },
        hidden: true,
        on: { click: () => undoComposerAssignment(ctrl) }
      },
      icon('back'),
      h('span', { text: tr('workflow.composer.undo') })
    );
    const head = h(
      'div',
      { class: 'wf-composer-card-head' },
      h('div', { class: 'wf-composer-head-left' }, h('h2', { text: tr('workflow.composer.teamTitle') }), refs.undoBtn),
      modeGroup
    );

    refs.roleSelects = {};
    refs.roleMarks = {};
    const roleDefs = [
      { key: 'planner', labelKey: 'workflow.composer.rolePlan', num: '01' },
      { key: 'implementer', labelKey: 'workflow.composer.roleImplement', num: '02' },
      { key: 'reviewer', labelKey: 'workflow.composer.roleReview', num: '03' }
    ];
    const trace = h('div', { class: 'wf-composer-trace' });
    for (const def of roleDefs) {
      const mark = h('span', { class: 'wf-node-mark', text: '—' });
      const select = h('select', {
        id: `wf-role-${def.key}`,
        dataset: { wfRole: def.key },
        attrs: { 'aria-label': roleDisplayName(def.key) },
        on: {
          change: (event) => {
            onComposerRoleChange(ctrl, def.key, event.target.value);
          }
        }
      });
      refs.roleMarks[def.key] = mark;
      refs.roleSelects[def.key] = select;
      trace.append(
        h(
          'div',
          { class: 'wf-composer-node', dataset: { wfNode: def.key } },
          h(
            'div',
            { class: 'wf-composer-node-head' },
            mark,
            h('h3', { text: roleDisplayName(def.key) }),
            h('span', { class: 'wf-composer-node-num', text: def.num })
          ),
          select
        )
      );
    }
    const testInput = h('input', {
      id: 'wf-test-command',
      type: 'text',
      value: draft.testCommand,
      placeholder: tr('workflow.composer.testPlaceholder'),
      attrs: { autocomplete: 'off', spellcheck: 'false', 'aria-label': tr('workflow.form.testCommand') },
      on: {
        input: (event) => {
          onComposerTestInput(ctrl, event.target.value);
        }
      }
    });
    const testArea = h('textarea', {
      id: 'wf-test-command-expanded',
      class: 'wf-test-expanded',
      rows: 2,
      hidden: true,
      attrs: { 'aria-label': tr('workflow.form.testCommand'), spellcheck: 'false' },
      on: {
        input: (event) => {
          onComposerTestInput(ctrl, event.target.value, true);
        }
      }
    });
    const testExpandBtn = h(
      'button',
      {
        type: 'button',
        class: 'link-btn wf-test-expand',
        dataset: { wfTestExpand: 'true' },
        hidden: true,
        on: {
          click: () => {
            ctrl.testExpanded = !ctrl.testExpanded;
            updateComposerTeam(ctrl);
            if (ctrl.testExpanded && ctrl.refs.testArea) {
              requestAnimationFrame(() => {
                try {
                  ctrl.refs.testArea.focus();
                } catch {
                  /* ignore */
                }
              });
            }
          }
        }
      },
      h('span', { text: tr('workflow.composer.testExpand') })
    );
    const testNode = h(
      'div',
      { class: 'wf-composer-node', dataset: { wfNode: 'test' } },
      h(
        'div',
        { class: 'wf-composer-node-head' },
        h('span', { class: 'wf-node-mark wf-node-mark-test', text: '>_' }),
        h('h3', { text: tr('workflow.composer.roleTest') }),
        h('span', { class: 'wf-composer-node-num', text: '04' })
      ),
      h('div', { class: 'wf-test-field' }, testInput, testArea, testExpandBtn),
      (refs.testHint = h('div', { class: 'wf-test-hint', text: '' }))
    );
    trace.append(testNode);
    refs.testInput = testInput;
    refs.testArea = testArea;
    refs.testExpandBtn = testExpandBtn;

    refs.roundsSelect = h('select', {
      id: 'wf-max-fix-rounds',
      attrs: { 'aria-label': tr('workflow.composer.roundsAria') },
      on: {
        change: (event) => {
          onComposerRoundsChange(ctrl, event.target.value);
        }
      }
    });
    for (let n = 0; n <= 5; n += 1) {
      refs.roundsSelect.append(h('option', { value: String(n), text: String(n) }));
    }
    refs.loopPrefix = h('span', { text: '' });
    refs.loopSuffix = h('span', { text: '' });
    refs.loopRow = h(
      'div',
      { class: 'wf-composer-loop' },
      h('span', { class: 'wf-loop-glyph', text: '↶' }),
      refs.loopPrefix,
      refs.roundsSelect,
      refs.loopSuffix
    );
    refs.loopSkipped = h(
      'div',
      { class: 'wf-composer-loop wf-composer-loop-skipped', hidden: true },
      h('span', { text: tr('workflow.composer.loopSkipped') })
    );
    refs.rolesArea = h('div', { class: 'wf-composer-roles-area' });
    return h('section', { class: 'card wf-composer-card' }, head, trace, refs.loopRow, refs.loopSkipped, refs.rolesArea);
  }

  function buildComposerIsolationRow(ctrl) {
    const refs = ctrl.refs;
    refs.isolationBtn = h(
      'button',
      {
        type: 'button',
        class: 'link-btn wf-composer-isolation-btn',
        dataset: { wfIsolationOpen: 'true' },
        on: { click: () => openIsolationDialog(ctrl) }
      },
      icon('lock'),
      h('span', { text: '' })
    );
    refs.isolationHint = h('span', { class: 'wf-composer-isolation-hint', text: '' });
    return h('div', { class: 'wf-composer-options-row' }, refs.isolationBtn, refs.isolationHint);
  }

  function buildComposerFooter(ctrl) {
    const refs = ctrl.refs;
    refs.footerSummary = h('span', { text: '' });
    refs.gotoIssueBtn = h(
      'button',
      {
        type: 'button',
        class: 'link-btn wf-composer-goto',
        dataset: { wfGotoIssue: 'true' },
        hidden: true,
        on: { click: () => focusFirstComposerIssue(ctrl) }
      },
      h('span', { text: tr('workflow.composer.gotoIssue') })
    );
    refs.previewLabel = h('span', { text: tr('workflow.composer.reviewButton') });
    refs.previewBtn = h(
      'button',
      {
        type: 'button',
        class: 'primary wf-composer-preview-btn',
        dataset: { wfPreview: 'true' },
        on: { click: () => onComposerPreviewClick(ctrl) }
      },
      icon('plan'),
      refs.previewLabel
    );
    return h(
      'div',
      { class: 'wf-composer-foot' },
      h('div', { class: 'wf-composer-foot-left' }, h('div', { class: 'wf-composer-foot-summary', dataset: { wfBlockReason: 'true' } }, refs.footerSummary), refs.gotoIssueBtn),
      refs.previewBtn
    );
  }

  function buildComposerDom(ctrl) {
    const draft = ctrl.draft;
    ctrl.refs = {};
    const scroll = h('div', { class: 'wf-composer-scroll', dataset: { wfScroll: 'composer' } });
    ctrl.refs.scroll = scroll;
    const root = h('div', { class: 'wf-view wf-composer-view', dataset: { wfPage: 'compose' } });
    root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const dialog = document.getElementById('app-dialog');
      if (dialog && dialog.open) return;
      if (ctrl.templateConfirm) {
        event.preventDefault();
        event.stopPropagation();
        ctrl.templateConfirm = null;
        updateComposerTeam(ctrl);
        updateComposerFooter(ctrl);
        return;
      }
      if (ctrl.projectPickerOpen) {
        event.preventDefault();
        event.stopPropagation();
        ctrl.projectPickerOpen = false;
        updateComposerProject(ctrl);
      }
    });
    const inner = h('div', { class: 'wf-composer-inner' });
    const head = h(
      'div',
      { class: 'wf-composer-head' },
      h('h1', { class: 'wf-composer-title', text: tr('workflow.composer.heading') }),
      h('small', { class: 'wf-composer-draft-hint', text: tr('workflow.composer.draftHint') })
    );
    ctrl.refs.sourceNotice = h('div', { class: 'wf-composer-source-notice' });
    const objectiveSection = buildComposerObjectiveSection(ctrl);
    const projectSection = buildComposerProjectSection(ctrl);
    const teamSection = buildComposerTeamSection(ctrl);
    const isolationRow = buildComposerIsolationRow(ctrl);
    inner.append(head, ctrl.refs.sourceNotice, objectiveSection, projectSection, teamSection, isolationRow);
    scroll.append(inner);
    const foot = buildComposerFooter(ctrl);
    root.append(scroll, foot);
    ctrl.root = root;
    return ctrl.root;
  }

  /* ------------------------------------------------------------------ */
  /* Composer updates                                                    */
  /* ------------------------------------------------------------------ */

  function updateComposerObjective(ctrl) {
    ctrl.refs.charCount.textContent = tr('workflow.composer.charCount', { count: String(ctrl.draft.objective || '').length });
    ctrl.refs.objectiveError.textContent = ctrl.errors.objective || '';
    ctrl.refs.objectiveError.hidden = !ctrl.errors.objective;
    ctrl.refs.objectiveInput.setAttribute('aria-invalid', ctrl.errors.objective ? 'true' : 'false');
  }

  function updateComposerSourceNotice(ctrl) {
    const draft = ctrl.draft;
    let text = '';
    if (draft.reused && draft.reuseFromId) {
      const modeText = tr(draft.reuseFromMode === 'worktree' ? 'workflow.run.modeWorktree' : 'workflow.run.modeDirect');
      text = tr('workflow.composer.draftSourceReuse', { id: draft.reuseFromId, mode: modeText });
    } else if (draft.source === 'terminal-session') {
      text = tr('workflow.composer.draftSourceTerminal');
    } else if (draft.source === 'terminal-empty') {
      text = tr('workflow.composer.draftSourceTerminalEmpty');
    }
    ctrl.refs.sourceNotice.replaceChildren();
    if (text) {
      ctrl.refs.sourceNotice.append(h('div', { class: 'notice info wf-composer-source' }, icon('info'), h('span', { text })));
    }
  }

  function updateComposerProject(ctrl) {
    const refs = ctrl.refs;
    const draft = ctrl.draft;
    const cwd = String(draft.cwd || '').trim();
    refs.projectPath.textContent = cwd || tr('workflow.composer.projectPlaceholder');
    refs.projectPath.title = cwd;
    refs.projectPath.classList.toggle('empty', !cwd);
    refs.projectCopy.hidden = !cwd;
    refs.projectChangeBtn.querySelector('span').textContent = ctrl.projectPickerOpen ? tr('workflow.composer.collapseAction') : tr('workflow.composer.changeProject');
    refs.projectChangeBtn.setAttribute('aria-expanded', ctrl.projectPickerOpen ? 'true' : 'false');
    refs.projectPicker.hidden = !ctrl.projectPickerOpen;
    if (document.activeElement !== refs.projectInput && refs.projectInput.value !== draft.cwd) {
      refs.projectInput.value = draft.cwd;
    }
    const data = ctrl.inspect.data;
    const hasData = Boolean(data) && !ctrl.inspect.loading && !ctrl.inspect.error && ctrl.inspect.key === inspectRequestKey(ctrl);
    if (ctrl.root) {
      let inspectState = 'idle';
      if (!cwd) inspectState = 'empty';
      else if (ctrl.inspect.loading || (!hasData && !ctrl.inspect.error)) inspectState = 'loading';
      else if (ctrl.inspect.error) inspectState = 'error';
      else if (hasData) {
        const blocked =
          draft.useWorktree
            ? !data.canWorktree || Boolean(data.reason && data.reason.code) || !data.previewId
            : !data.canDirect || Boolean(data.reason) || !data.previewId;
        inspectState = blocked ? 'blocked' : 'ok';
      }
      ctrl.root.dataset.inspectState = inspectState;
      ctrl.root.dataset.draftId = draft.id;
      ctrl.root.dataset.useWorktree = draft.useWorktree ? 'true' : 'false';
      ctrl.root.dataset.mode = draft.mode;
      ctrl.root.dataset.rolePlanner = draft.roles.planner || '';
      ctrl.root.dataset.roleImplementer = draft.roles.implementer || '';
      ctrl.root.dataset.roleReviewer = draft.roles.reviewer || '';
    }
    refs.projectDetailsBtn.hidden = !hasData;
    refs.projectDetailsBtn.querySelector('span').textContent = ctrl.projectDetailsOpen ? tr('workflow.composer.projectHideDetails') : tr('workflow.composer.projectDetails');
    refs.projectDetailsPanel.hidden = !hasData || !ctrl.projectDetailsOpen;
    refs.projectDetailsPanel.replaceChildren();
    if (hasData && ctrl.projectDetailsOpen) {
      const lines = [];
      if (data.root) lines.push(tr('workflow.composer.projectRoot', { root: data.root }));
      if (data.relativeCwd && data.relativeCwd !== '.' && data.relativeCwd !== '') {
        lines.push(tr('workflow.composer.projectSubdir', { sub: data.relativeCwd }));
      }
      if (data.ref) lines.push(tr('workflow.composer.projectBranch', { ref: data.ref }));
      else if (data.head) lines.push(tr('workflow.composer.projectBranch', { ref: `HEAD ${data.shortHead || String(data.head).slice(0, 7)}` }));
      if (data.head) lines.push(tr('workflow.composer.projectHead', { head: data.shortHead || String(data.head).slice(0, 7) }));
      const changed = Number(data.changedCount) || 0;
      lines.push(changed > 0 ? tr('workflow.composer.projectDirty', { count: changed }) : tr('workflow.composer.projectClean'));
      for (const line of lines) refs.projectDetailsPanel.append(h('div', { class: 'wf-composer-detail-line mono', text: line }));
    }

    refs.projectMeta.replaceChildren();
    if (!cwd) {
      refs.projectMeta.append(h('span', { class: 'pill warn', text: tr('workflow.composer.projectNeedGit') }));
    } else if (ctrl.inspect.loading || (!hasData && !ctrl.inspect.error)) {
      refs.projectMeta.append(h('span', { class: 'pill', text: tr('workflow.composer.projectChecking') }));
    } else if (ctrl.inspect.error) {
      refs.projectMeta.append(h('span', { class: 'pill bad', text: tr('workflow.composer.projectProbeError') }));
    } else if (hasData) {
      const reasonCode = data.reason && data.reason.code ? data.reason.code : data.probeReason && data.probeReason.code ? data.probeReason.code : '';
      if (reasonCode === 'CWD_UNAVAILABLE' || reasonCode === 'CWD_REQUIRED') {
        refs.projectMeta.append(h('span', { class: 'pill bad', text: tr('workflow.composer.projectMissing') }));
      } else if (!data.isGit) {
        refs.projectMeta.append(h('span', { class: 'pill warn', text: tr('workflow.composer.projectNotGit') }));
      } else {
        if (data.ref) {
          refs.projectMeta.append(h('span', { class: 'wf-meta-tag mono' }, icon('branch'), h('span', { text: data.ref })));
        }
        if (data.shortHead || data.head) {
          refs.projectMeta.append(h('span', { class: 'wf-meta-tag mono', text: data.shortHead || String(data.head).slice(0, 7) }));
        }
        if (Number(data.changedCount) > 0) {
          refs.projectMeta.append(h('span', { class: 'wf-meta-tag warn', text: tr('workflow.composer.projectDirty', { count: Number(data.changedCount) }) }));
        }
        if (data.canWorktree) {
          refs.projectMeta.append(h('span', { class: 'wf-meta-tag ok' }, icon('check'), h('span', { text: tr('workflow.composer.projectCanIsolate') })));
        } else if (!data.head) {
          refs.projectMeta.append(h('span', { class: 'wf-meta-tag warn', text: tr('workflow.composer.projectNoHead') }));
        } else if (reasonCode === 'GIT_PROBE_FAILED' || data.probeReason) {
          refs.projectMeta.append(h('span', { class: 'wf-meta-tag bad', text: tr('workflow.composer.projectProbeError') }));
        }
      }
    }

    refs.projectAlert.replaceChildren();
    const chooseBtn = (label) =>
      h(
        'button',
        {
          type: 'button',
          class: 'link-btn',
          dataset: { wfProjectChoose: 'true' },
          on: {
            click: () => {
              ctrl.projectPickerOpen = true;
              updateComposerProject(ctrl);
              loadComposerRecents(ctrl);
              if (refs.projectInput) requestAnimationFrame(() => { try { refs.projectInput.focus(); } catch { /* ignore */ } });
            }
          }
        },
        h('span', { text: label })
      );
    if (!cwd) {
      const box = h('div', { class: 'notice warn wf-composer-project-alert-box' });
      box.append(h('div', { class: 'wf-alert-title', text: tr('workflow.composer.projectNeedGit') }));
      box.append(chooseBtn(tr('workflow.composer.projectChoose')));
      refs.projectAlert.append(box);
    } else if (ctrl.inspect.loading || (!hasData && !ctrl.inspect.error)) {
      refs.projectAlert.append(h('div', { class: 'field-hint', text: tr('workflow.composer.projectChecking') }));
    } else if (ctrl.inspect.error) {
      const detail = wfErrorText(ctrl.inspect.error);
      const box = h('div', { class: 'notice bad wf-composer-project-alert-box' });
      box.append(h('span', { text: detail && detail !== tr('common.unknown') ? `${tr('workflow.form.cwdCheckFailed')}: ${detail}` : tr('workflow.form.cwdCheckFailed') }));
      box.append(
        h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            dataset: { wfProjectRetry: 'true' },
            on: { click: () => scheduleComposerInspect(ctrl, 0) }
          },
          h('span', { text: tr('workflow.form.reprobe') })
        )
      );
      refs.projectAlert.append(box);
    } else if (hasData) {
      const reason = data.reason || (!data.isGit ? data.probeReason || { code: 'NOT_GIT' } : null);
      const directOk = !draft.useWorktree && data.canDirect;
      if (draft.useWorktree && (!data.canWorktree || (data.reason && data.reason.code) || !data.previewId)) {
        const box = h('div', { class: 'notice warn wf-composer-project-alert-box' });
        const code = reason && reason.code;
        const title = code === 'NOT_GIT' || code === 'NO_HEAD' ? tr('workflow.composer.projectNeedGit') : inspectionBlockedText(data);
        box.append(h('div', { class: 'wf-alert-title', text: title }));
        if (code !== 'CWD_UNAVAILABLE' && code !== 'CWD_REQUIRED') {
          box.append(h('div', { class: 'wf-alert-detail', text: tr('workflow.composer.projectNeedGitHint') }));
        }
        box.append(chooseBtn(tr('workflow.composer.projectChoose')));
        if (data.canDirect) {
          box.append(
            h(
              'button',
              {
                type: 'button',
                class: 'link-btn',
                dataset: { wfUseDirect: 'true' },
                on: { click: () => setComposerUseWorktree(ctrl, false) }
              },
              h('span', { text: tr('workflow.composer.isolationDirect') })
            )
          );
        }
        refs.projectAlert.append(box);
      } else if (!draft.useWorktree && !data.canDirect) {
        refs.projectAlert.append(
          h('div', { class: 'notice bad wf-composer-project-alert-box' }, h('span', { text: inspectionBlockedText(data) }), chooseBtn(tr('workflow.composer.projectChoose')))
        );
      } else if (directOk) {
        refs.projectAlert.append(
          h('div', { class: 'field-hint', text: tr('workflow.form.directWarning', { path: data.cwd || draft.cwd }) })
        );
      }
    }
  }

  function renderComposerRecents(ctrl) {
    const list = ctrl.refs.projectRecentList;
    if (!list) return;
    list.replaceChildren();
    let items = [];
    if (wf.ui && typeof wf.ui.getRecentProjects === 'function') {
      try {
        items = wf.ui.getRecentProjects() || [];
      } catch {
        items = [];
      }
    }
    const seen = new Set();
    const exclude = normalizeComparePath(ctrl.draft.cwd);
    const picked = [];
    for (const item of items) {
      if (!item || !item.cwd) continue;
      const key = normalizeComparePath(item.cwd);
      if (!key || seen.has(key) || key === exclude) continue;
      seen.add(key);
      picked.push(item);
      if (picked.length >= 5) break;
    }
    if (!picked.length) {
      list.append(h('div', { class: 'field-hint', text: tr('workflow.composer.noRecentProjects') }));
      return;
    }
    for (const item of picked) {
      const row = h(
        'button',
        {
          type: 'button',
          class: 'wf-composer-recent-row',
          dataset: { wfRecentCwd: item.cwd },
          attrs: { title: item.cwd },
          on: {
            click: () => pickComposerCwd(ctrl, item.cwd)
          }
        },
        h('b', { text: folderName(item.cwd) || item.cwd }),
        h('span', { class: 'mono', text: item.cwd }),
        h('small', { text: item.lastSeen ? formatShortTime(item.lastSeen) : '' })
      );
      list.append(row);
    }
  }

  function loadComposerRecents(ctrl) {
    renderComposerRecents(ctrl);
    if (wf.ui && typeof wf.ui.refreshRecentProjects === 'function') {
      const token = (ctrl.recentRequest += 1);
      Promise.resolve()
        .then(() => wf.ui.refreshRecentProjects())
        .then(() => {
          if (wf.composer === ctrl && token === ctrl.recentRequest) renderComposerRecents(ctrl);
        })
        .catch(() => {});
    }
  }

  function pickComposerCwd(ctrl, cwd) {
    ctrl.draft.cwd = String(cwd || '');
    ctrl.draft.useWorktree = true;
    ctrl.directConfirm = false;
    ctrl.previewError = null;
    ctrl.projectPickerOpen = false;
    markDraftEdited(ctrl, 'cwd');
    updateComposerProject(ctrl);
    updateComposerIsolation(ctrl);
    updateComposerFooter(ctrl);
    scheduleComposerInspect(ctrl, 0);
    if (wf.ui && typeof wf.ui.renderChrome === 'function') {
      try {
        wf.ui.renderChrome();
      } catch {
        /* ignore */
      }
    }
  }

  function setComposerUseWorktree(ctrl, value, opts = {}) {
    const next = Boolean(value);
    if (ctrl.draft.useWorktree === next && !opts.force) return;
    ctrl.draft.useWorktree = next;
    ctrl.directConfirm = false;
    ctrl.previewError = null;
    markDraftEdited(ctrl, 'useWorktree');
    updateComposerProject(ctrl);
    updateComposerIsolation(ctrl);
    updateComposerFooter(ctrl);
    scheduleComposerInspect(ctrl, 0);
  }

  function openIsolationDialog(ctrl) {
    const choose = (value) => {
      try {
        wf.ui.closeModal('isolation');
      } catch {
        /* ignore */
      }
      setComposerUseWorktree(ctrl, value, { force: true });
    };
    const worktreeBtn = h(
      'button',
      {
        type: 'button',
        class: 'wf-isolation-choice',
        dataset: { wfIsolationChoice: 'worktree' },
        on: { click: () => choose(true) }
      },
      h('b', { text: tr('workflow.composer.isolationWorktree') }),
      h('small', { text: tr('workflow.composer.isolationWorktreeDesc') })
    );
    const directBtn = h(
      'button',
      {
        type: 'button',
        class: 'wf-isolation-choice',
        dataset: { wfIsolationChoice: 'direct' },
        on: { click: () => choose(false) }
      },
      h('b', { text: tr('workflow.composer.isolationDirect') }),
      h('small', { text: tr('workflow.composer.isolationDirectDesc') })
    );
    wf.ui.openModal({
      title: tr('workflow.composer.isolationOpen'),
      size: 'small',
      content: h('div', { class: 'wf-isolation-choices' }, worktreeBtn, directBtn),
      footer: [],
      closeButton: true,
      canDismiss: true
    });
  }

  function updateComposerTeam(ctrl) {
    const refs = ctrl.refs;
    const draft = ctrl.draft;
    for (const [mode, btn] of Object.entries(refs.modeButtons || {})) {
      const active = draft.mode === mode;
      btn.classList.toggle('chosen', active);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    refs.undoBtn.hidden = !ctrl.undo;
    for (const roleKey of ROLE_KEYS) {
      const sel = refs.roleSelects[roleKey];
      if (!sel) continue;
      const includeNone = roleKey !== 'implementer';
      const current = draft.roles[roleKey] !== undefined ? String(draft.roles[roleKey] || '') : '';
      sel.replaceChildren();
      if (includeNone) {
        sel.append(h('option', { value: 'none', text: tr('workflow.form.roleNoneOption') }));
      } else if (!current) {
        sel.append(h('option', { value: '', text: tr('workflow.composer.rolePlaceholder') }));
      }
      for (const id of AGENT_IDS) {
        const av = agentAvailability(id);
        const unavailable = av.state === 'missing' || av.state === 'error';
        const isCurrent = current === id;
        let text = agentLabel(id);
        if (unavailable) text = tr('workflow.form.roleUnavailableOption', { agent: agentLabel(id) });
        else if (av.state === 'probing') text = `${agentLabel(id)} (${tr('workflow.form.roleProbing')})`;
        const opt = h('option', { value: id, text });
        opt.disabled = unavailable && !isCurrent;
        if (isCurrent) opt.selected = true;
        sel.append(opt);
      }
      if (current && current !== 'none' && !AGENT_IDS.includes(current)) {
        const opt = h('option', { value: current, text: tr('workflow.form.roleUnavailableOption', { agent: current }) });
        opt.selected = true;
        sel.append(opt);
      }
      const targetValue = includeNone && (!current || current === 'none') ? 'none' : current;
      sel.value = targetValue;
      if (sel.value !== targetValue) {
        const opt = h('option', { value: targetValue, text: targetValue || tr('workflow.composer.rolePlaceholder') });
        opt.selected = true;
        sel.append(opt);
        sel.value = targetValue;
      }
      const mark = refs.roleMarks[roleKey];
      if (mark) {
        const markId = current && current !== 'none' ? current : 'none';
        mark.textContent = agentInitials(markId);
        mark.className = `wf-node-mark mark-${markId}`;
      }
    }
    const reviewerNone = !draft.roles.reviewer || draft.roles.reviewer === 'none';
    refs.roundsSelect.disabled = reviewerNone;
    const roundsValue = reviewerNone ? '0' : String(effectiveMaxRounds(draft));
    refs.roundsSelect.value = roundsValue;
    refs.roundsSelect.title = roundsValue === '0' ? tr('workflow.composer.loopZero') : '';
    refs.loopRow.hidden = reviewerNone;
    refs.loopSkipped.hidden = !reviewerNone;
    const implId = draft.roles.implementer;
    refs.loopPrefix.textContent = tr('workflow.composer.loopRoundsPrefix', {
      agent: implId ? agentLabel(implId) : tr('workflow.composer.roleImplement')
    });
    refs.loopSuffix.textContent = tr('workflow.composer.loopRoundsSuffix');

    const testValue = String(draft.testCommand || '');
    if (document.activeElement !== refs.testInput && refs.testInput.value !== testValue) refs.testInput.value = testValue;
    if (document.activeElement !== refs.testArea && refs.testArea.value !== testValue) refs.testArea.value = testValue;
    refs.testInput.hidden = ctrl.testExpanded;
    refs.testArea.hidden = !ctrl.testExpanded;
    refs.testHint.textContent = testValue.trim() ? '' : tr('workflow.composer.noTestConfigured');
    refs.testHint.hidden = Boolean(testValue.trim());
    refs.testExpandBtn.hidden = testValue.length <= 48 && !ctrl.testExpanded;
    refs.testExpandBtn.querySelector('span').textContent = ctrl.testExpanded ? tr('workflow.composer.testCollapse') : tr('workflow.composer.testExpand');
    renderComposerRolesArea(ctrl);
  }

  function renderComposerTemplateConfirm(ctrl, area) {
    const tc = ctrl.templateConfirm;
    if (!tc) return;
    const draft = ctrl.draft;
    const diff = templateDiffLines(draft, tc);
    const box = h('div', { class: 'notice warn wf-template-confirm', dataset: { wfTemplateConfirmArea: 'true' } });
    box.append(h('div', { class: 'wf-alert-title', text: tr('workflow.composer.templateConfirmDiff', { name: tc.name }) }));
    for (const line of diff) box.append(h('div', { class: 'wf-diff-line', text: line.text }));
    box.append(h('div', { class: 'field-hint', text: tr('workflow.composer.templateConfirmKeep') }));
    const actions = h('div', { class: 'wf-confirm-actions' });
    actions.append(
      h(
        'button',
        {
          type: 'button',
          class: 'primary',
          dataset: { wfTemplateApply: 'true' },
          on: { click: () => applyComposerTemplate(ctrl, tc, { recordUndo: true }) }
        },
        h('span', { text: tr('workflow.composer.templateConfirmApply') })
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'outline',
          dataset: { wfTemplateCancel: 'true' },
          on: {
            click: () => {
              ctrl.templateConfirm = null;
              updateComposerTeam(ctrl);
              updateComposerFooter(ctrl);
            }
          }
        },
        h('span', { text: tr('workflow.composer.templateConfirmCancel') })
      )
    );
    box.append(actions);
    area.append(box);
  }

  function renderComposerRolesArea(ctrl) {
    const area = ctrl.refs.rolesArea;
    if (!area) return;
    const draft = ctrl.draft;
    const active = document.activeElement;
    const focusInside = Boolean(active && area.contains(active));
    const focusTargetData = focusInside
      ? {
          replaceRole: active.dataset ? active.dataset.wfReplaceRole : undefined,
          reprobe: active.dataset ? active.dataset.wfReprobe : undefined,
          templateApply: active.dataset ? active.dataset.wfTemplateApply : undefined,
          templateCancel: active.dataset ? active.dataset.wfTemplateCancel : undefined
        }
      : null;
    area.replaceChildren();
    if (ctrl.templateConfirm) renderComposerTemplateConfirm(ctrl, area);
    if (probesBusy()) {
      area.append(h('div', { class: 'notice info wf-composer-status' }, h('span', { text: tr('workflow.composer.probing') })));
    } else if (wf.probesError) {
      const box = h('div', { class: 'notice bad wf-composer-status' });
      box.append(h('span', { text: tr('workflow.composer.probeFailed', { error: wfErrorText(wf.probesError) }) }));
      box.append(
        h(
          'button',
          { type: 'button', class: 'link-btn', dataset: { wfReprobe: 'true' }, on: { click: () => refreshProbes(true) } },
          h('span', { text: tr('workflow.form.reprobe') })
        )
      );
      area.append(box);
    } else {
      const avail = availableAgentIds();
      if (!avail.length) {
        const box = h('div', { class: 'notice bad wf-composer-status' });
        box.append(h('span', { text: tr('workflow.composer.noAgents') }));
        box.append(
          h(
            'button',
            { type: 'button', class: 'link-btn', dataset: { wfReprobe: 'true' }, on: { click: () => refreshProbes(true) } },
            h('span', { text: tr('workflow.form.reprobe') })
          )
        );
        area.append(box);
      }
      const issues = collectRoleIssues(draft);
      if (issues.length) {
        const box = h('div', { class: 'notice bad wf-composer-roles-alert' });
        if (draft.reused) {
          box.append(h('div', { class: 'wf-alert-title', text: tr('workflow.composer.reuseMissingRoleTitle') }));
        }
        for (const issue of issues) {
          const row = h('div', { class: 'wf-role-issue-row' });
          row.append(
            h('span', {
              text: tr('workflow.composer.roleUnavailableAt', {
                role: roleDisplayName(issue.roleKey),
                agent: agentLabel(issue.agent)
              })
            })
          );
          const replacement = pickReplacementAgent(issue.roleKey, avail, issue.agent, draft.roles);
          if (replacement) {
            row.append(
              h(
                'button',
                {
                  type: 'button',
                  class: 'link-btn',
                  dataset: { wfReplaceRole: issue.roleKey },
                  on: { click: () => replaceUnavailableRole(ctrl, issue.roleKey, replacement) }
                },
                h('span', {
                  text: tr('workflow.composer.replaceWith', {
                    role: roleDisplayName(issue.roleKey),
                    agent: agentLabel(replacement)
                  })
                })
              )
            );
          }
          box.append(row);
        }
        area.append(box);
      } else if (avail.length === 1) {
        const activeRoles = ROLE_KEYS.map((key) => draft.roles[key]).filter((id) => id && id !== 'none');
        if (activeRoles.length && activeRoles.every((id) => id === avail[0])) {
          area.append(
            h('div', { class: 'notice ok wf-composer-status' }, h('span', { text: tr('workflow.composer.singleAgentNote', { agent: agentLabel(avail[0]) }) }))
          );
        }
      }
    }
    if (focusInside && focusTargetData) {
      let target = null;
      if (focusTargetData.replaceRole) {
        target = area.querySelector(`[data-wf-replace-role="${focusTargetData.replaceRole}"]`);
      } else if (focusTargetData.reprobe) target = area.querySelector('[data-wf-reprobe]');
      else if (focusTargetData.templateApply) target = area.querySelector('[data-wf-template-apply]');
      else if (focusTargetData.templateCancel) target = area.querySelector('[data-wf-template-cancel]');
      if (target) {
        try {
          target.focus();
        } catch {
          /* ignore */
        }
      }
    }
  }

  function updateComposerIsolation(ctrl) {
    const draft = ctrl.draft;
    const btn = ctrl.refs.isolationBtn;
    const hint = ctrl.refs.isolationHint;
    if (!btn || !hint) return;
    const useWorktree = Boolean(draft.useWorktree);
    btn.classList.toggle('direct', !useWorktree);
    btn.querySelector('span').textContent = tr(useWorktree ? 'workflow.composer.isolationWorktree' : 'workflow.composer.isolationDirect');
    const use = btn.querySelector('use');
    if (use) use.setAttribute('href', useWorktree ? '#i-lock' : '#i-alert');
    hint.textContent = tr(useWorktree ? 'workflow.composer.isolationWorktreeHint' : 'workflow.composer.isolationDirectHint');
    hint.classList.toggle('warn', !useWorktree);
  }

  function updateComposerFooter(ctrl) {
    const refs = ctrl.refs;
    if (!refs.previewBtn) return;
    const busy = Boolean(ctrl.previewBusy || ctrl.submitting);
    const blocker = composerBlocker(ctrl);
    if (ctrl.previewBusy) refs.previewLabel.textContent = tr('workflow.composer.reviewingButton');
    else if (ctrl.submitting) refs.previewLabel.textContent = tr('workflow.form.submitting');
    else refs.previewLabel.textContent = tr('workflow.composer.reviewButton');
    refs.previewBtn.disabled = Boolean(blocker) || busy;
    if (blocker) {
      refs.footerSummary.textContent = blocker.text;
      refs.footerSummary.parentElement.dataset.wfBlocker = blocker.key;
      refs.previewBtn.title = blocker.text;
      refs.gotoIssueBtn.hidden = false;
    } else {
      const review = ctrl.draft.roles.reviewer && ctrl.draft.roles.reviewer !== 'none' ? tr('workflow.composer.reviewIncluded') : tr('workflow.composer.reviewSkipped');
      const test = String(ctrl.draft.testCommand || '').trim() ? tr('workflow.composer.testIncluded') : tr('workflow.composer.testEmpty');
      const key = ctrl.draft.useWorktree ? 'workflow.composer.footerReadyWorktree' : 'workflow.composer.footerReadyDirect';
      refs.footerSummary.textContent = tr(key, { review, test });
      delete refs.footerSummary.parentElement.dataset.wfBlocker;
      refs.previewBtn.removeAttribute('title');
      refs.gotoIssueBtn.hidden = true;
    }
  }

  function composerBlocker(ctrl) {
    const draft = ctrl.draft;
    if (!String(draft.objective || '').trim()) return { key: 'objective', text: tr('workflow.composer.footerObjective') };
    const cwd = String(draft.cwd || '').trim();
    if (!cwd) return { key: 'project', text: tr('workflow.composer.footerProjectMissing') };
    if (ctrl.inspect.loading || ctrl.inspect.key !== inspectRequestKey(ctrl)) {
      return { key: 'project', text: tr('workflow.composer.footerProjectChecking') };
    }
    if (ctrl.inspect.error) return { key: 'project', text: `${tr('workflow.form.cwdCheckFailed')}: ${wfErrorText(ctrl.inspect.error)}` };
    const data = ctrl.inspect.data;
    if (!data) return { key: 'project', text: tr('workflow.composer.footerProjectChecking') };
    if (draft.useWorktree) {
      if (!data.canWorktree || (data.reason && data.reason.code) || !data.previewId) {
        const code = data.reason && data.reason.code ? data.reason.code : data.probeReason && data.probeReason.code;
        if (code === 'NOT_GIT' || code === 'NO_HEAD' || (!data.isGit && code !== 'CWD_UNAVAILABLE')) {
          return { key: 'project', text: tr('workflow.composer.footerProjectGit') };
        }
        return { key: 'project', text: inspectionBlockedText(data) };
      }
    } else if (!data.canDirect || data.reason || !data.previewId) {
      return { key: 'project', text: inspectionBlockedText(data) };
    }
    if (ctrl.templateConfirm) return { key: 'templateConfirm', text: tr('workflow.composer.templatePending') };
    if (probesBusy()) return { key: 'probes', text: tr('workflow.composer.footerProbing') };
    if (wf.probesError) return { key: 'probesError', text: tr('workflow.composer.footerProbeFailed') };
    const avail = availableAgentIds();
    if (!avail.length) return { key: 'agents', text: tr('workflow.composer.footerRoles') };
    if (!draft.roles.implementer || draft.roles.implementer === 'none') {
      return { key: 'implementer', text: tr('workflow.composer.footerImplementer') };
    }
    if (collectRoleIssues(draft).length) return { key: 'roles', text: tr('workflow.composer.footerRoles') };
    return null;
  }

  function composerPrecheckBlocker(ctrl) {
    const draft = ctrl.draft;
    if (!String(draft.objective || '').trim()) return { key: 'objective', text: tr('workflow.composer.footerObjective') };
    if (!String(draft.cwd || '').trim()) return { key: 'project', text: tr('workflow.composer.footerProjectMissing') };
    if (ctrl.templateConfirm) return { key: 'templateConfirm', text: tr('workflow.composer.templatePending') };
    if (probesBusy()) return { key: 'probes', text: tr('workflow.composer.footerProbing') };
    if (wf.probesError) return { key: 'probesError', text: tr('workflow.composer.footerProbeFailed') };
    const avail = availableAgentIds();
    if (!avail.length) return { key: 'agents', text: tr('workflow.composer.footerRoles') };
    if (!draft.roles.implementer || draft.roles.implementer === 'none') {
      return { key: 'implementer', text: tr('workflow.composer.footerImplementer') };
    }
    if (collectRoleIssues(draft).length) return { key: 'roles', text: tr('workflow.composer.footerRoles') };
    return null;
  }

  function focusFirstComposerIssue(ctrl) {
    const blocker = composerBlocker(ctrl);
    const refs = ctrl.refs;
    if (!blocker) {
      if (refs.previewBtn) refs.previewBtn.focus();
      return;
    }
    const focus = (el) => {
      if (el && typeof el.focus === 'function') {
        try {
          el.focus();
        } catch {
          /* ignore */
        }
      }
    };
    if (blocker.key === 'objective') return focus(refs.objectiveInput);
    if (blocker.key === 'project') {
      ctrl.projectPickerOpen = true;
      updateComposerProject(ctrl);
      loadComposerRecents(ctrl);
      return focus(refs.projectInput);
    }
    if (blocker.key === 'templateConfirm') {
      return focus(refs.rolesArea.querySelector('[data-wf-template-apply]') || refs.rolesArea.querySelector('[data-wf-template-cancel]'));
    }
    if (blocker.key === 'probes' || blocker.key === 'probesError' || blocker.key === 'agents' || blocker.key === 'roles') {
      const target =
        refs.rolesArea.querySelector('[data-wf-replace-role]') ||
        refs.rolesArea.querySelector('[data-wf-reprobe]') ||
        refs.roleSelects.implementer ||
        refs.roleSelects.planner;
      return focus(target);
    }
    if (blocker.key === 'implementer') return focus(refs.roleSelects.implementer);
    return focus(refs.objectiveInput);
  }

  /* ------------------------------------------------------------------ */
  /* Composer actions                                                    */
  /* ------------------------------------------------------------------ */

  function insertComposerExample(ctrl, item) {
    const sample = tr(item.textKey);
    const input = ctrl.refs.objectiveInput;
    const append = () => {
      const draft = ctrl.draft;
      const current = draft.objective || '';
      draft.objective = current.trim() ? `${current.replace(/\s+$/, '')}\n${sample}` : sample;
      input.value = draft.objective;
      ctrl.errors.objective = '';
      markDraftEdited(ctrl, 'objective');
      updateComposerObjective(ctrl);
      updateComposerFooter(ctrl);
      try {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      } catch {
        /* ignore */
      }
    };
    if (String(ctrl.draft.objective || '').trim()) {
      const modal = wf.ui.openModal({
        title: tr('workflow.composer.exampleAppendTitle'),
        size: 'small',
        content: h('p', { style: 'margin:0', text: tr('workflow.composer.exampleAppendBody') }),
        footer: [
          h('button', { type: 'button', class: 'outline', on: { click: () => wf.ui.closeModal('cancel') } }, tr('workflow.composer.templateConfirmCancel')),
          h(
            'button',
            {
              type: 'button',
              class: 'primary',
              dataset: { wfExampleAppend: 'true' },
              on: {
                click: () => {
                  wf.ui.closeModal('append');
                  append();
                }
              }
            },
            tr('workflow.composer.exampleAppend')
          )
        ],
        closeButton: true,
        canDismiss: true
      });
      void modal;
      return;
    }
    append();
  }

  function onComposerRoleChange(ctrl, roleKey, value) {
    if (!value) return;
    const draft = ctrl.draft;
    if (draft.roles[roleKey] === value && draft.mode === 'custom') return;
    draft.roles[roleKey] = value;
    draft.mode = 'custom';
    draft.manualAssignment = true;
    draft.editedFields.roles = true;
    ctrl.undo = null;
    ctrl.templateConfirm = null;
    markDraftEdited(ctrl, 'roles');
    updateComposerTeam(ctrl);
    updateComposerFooter(ctrl);
  }

  function onComposerRoundsChange(ctrl, value) {
    const draft = ctrl.draft;
    const rounds = clampRounds(value);
    if (effectiveMaxRounds(draft) === rounds && draft.mode === 'custom') return;
    draft.maxFixRounds = rounds;
    draft.mode = 'custom';
    draft.manualAssignment = true;
    draft.editedFields.roles = true;
    draft.editedFields.maxFixRounds = true;
    ctrl.undo = null;
    ctrl.templateConfirm = null;
    markDraftEdited(ctrl, 'maxFixRounds');
    updateComposerTeam(ctrl);
    updateComposerFooter(ctrl);
  }

  function onComposerTestInput(ctrl, value, fromExpanded) {
    ctrl.draft.testCommand = String(value);
    ctrl.draft.editedFields.test = true;
    markDraftEdited(ctrl, 'test');
    if (!fromExpanded && ctrl.refs.testArea && document.activeElement !== ctrl.refs.testArea) ctrl.refs.testArea.value = ctrl.draft.testCommand;
    if (fromExpanded && ctrl.refs.testInput && document.activeElement !== ctrl.refs.testInput) ctrl.refs.testInput.value = ctrl.draft.testCommand;
    const valueText = ctrl.draft.testCommand;
    ctrl.refs.testHint.textContent = valueText.trim() ? '' : tr('workflow.composer.noTestConfigured');
    ctrl.refs.testHint.hidden = Boolean(valueText.trim());
    ctrl.refs.testExpandBtn.hidden = valueText.length <= 48 && !ctrl.testExpanded;
    updateComposerFooter(ctrl);
  }

  function onComposerModeClick(ctrl, mode) {
    if (ctrl.draft.starting) return;
    if (mode === 'custom') {
      if (ctrl.draft.mode !== 'custom') {
        ctrl.draft.mode = 'custom';
        ctrl.draft.manualAssignment = true;
        ctrl.draft.editedFields.roles = true;
        ctrl.undo = null;
        ctrl.templateConfirm = null;
        markDraftEdited(ctrl, 'roles');
        updateComposerTeam(ctrl);
        updateComposerFooter(ctrl);
      }
      return;
    }
    if (probesBusy()) {
      wf.ui.showToast(tr('workflow.composer.footerProbing'));
      return;
    }
    if (wf.probesError) {
      wf.ui.showToast(tr('workflow.composer.footerProbeFailed'), 'bad');
      return;
    }
    const tpl = modeTemplate(mode);
    if (!tpl) {
      wf.ui.showToast(tr('workflow.composer.noAgents'), 'bad');
      updateComposerTeam(ctrl);
      updateComposerFooter(ctrl);
      return;
    }
    const diff = templateDiffLines(ctrl.draft, tpl);
    if (!diff.length && ctrl.draft.mode === mode) {
      ctrl.templateConfirm = null;
      updateComposerTeam(ctrl);
      updateComposerFooter(ctrl);
      return;
    }
    if ((ctrl.draft.manualAssignment || ctrl.draft.reused) && diff.length) {
      ctrl.templateConfirm = tpl;
      updateComposerTeam(ctrl);
      updateComposerFooter(ctrl);
      return;
    }
    applyComposerTemplate(ctrl, tpl, { recordUndo: true });
  }

  function applyComposerTemplate(ctrl, tpl, opts = {}) {
    const draft = ctrl.draft;
    if (opts.recordUndo !== false) {
      ctrl.undo = {
        roles: { ...draft.roles },
        maxFixRounds: draft.maxFixRounds,
        mode: draft.mode,
        manualAssignment: draft.manualAssignment
      };
    }
    draft.roles = { planner: tpl.roles.planner, implementer: tpl.roles.implementer, reviewer: tpl.roles.reviewer };
    draft.maxFixRounds = tpl.maxFixRounds;
    draft.mode = tpl.mode;
    draft.manualAssignment = false;
    draft.editedFields.roles = true;
    draft.editedFields.maxFixRounds = true;
    ctrl.templateConfirm = null;
    markDraftEdited(ctrl, 'roles');
    updateComposerTeam(ctrl);
    updateComposerFooter(ctrl);
  }

  function undoComposerAssignment(ctrl) {
    if (!ctrl.undo) return;
    const prev = ctrl.undo;
    ctrl.undo = null;
    ctrl.draft.roles = { ...prev.roles };
    ctrl.draft.maxFixRounds = prev.maxFixRounds;
    ctrl.draft.mode = prev.mode;
    ctrl.draft.manualAssignment = prev.manualAssignment === true;
    ctrl.templateConfirm = null;
    markDraftEdited(ctrl, 'roles');
    updateComposerTeam(ctrl);
    updateComposerFooter(ctrl);
  }

  function replaceUnavailableRole(ctrl, roleKey, replacement) {
    if (!replacement) return;
    const draft = ctrl.draft;
    draft.roles[roleKey] = replacement;
    draft.mode = 'custom';
    draft.manualAssignment = true;
    draft.editedFields.roles = true;
    ctrl.undo = null;
    ctrl.templateConfirm = null;
    markDraftEdited(ctrl, 'roles');
    updateComposerTeam(ctrl);
    updateComposerFooter(ctrl);
    const sel = ctrl.refs.roleSelects[roleKey];
    if (sel) {
      try {
        sel.focus();
      } catch {
        /* ignore */
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Workspace inspection                                                */
  /* ------------------------------------------------------------------ */

  function requestComposerInspect(ctrl, token, reqKey, cwd, useWorktree) {
    return Promise.resolve()
      .then(() => wf.api.inspectWorkspace({ cwd, useWorktree }))
      .then((res) => {
        if (wf.composer !== ctrl || wf.page !== 'compose') return null;
        if (token !== ctrl.inspect.token || reqKey !== inspectRequestKey(ctrl)) return null;
        ctrl.inspect.loading = false;
        if (res && res.ok) {
          const data = res.data && typeof res.data === 'object' ? res.data : {};
          const requested = data.requestedCwd || (data.cwd || '');
          if (data.requestedCwd && normalizeComparePath(data.requestedCwd) !== normalizeComparePath(cwd)) {
            return null;
          }
          if (!data.requestedCwd && data.cwd && normalizeComparePath(data.cwd) !== normalizeComparePath(cwd)) {
            const reasonCode = data.reason && data.reason.code;
            if (reasonCode !== 'CWD_UNAVAILABLE' && reasonCode !== 'CWD_REQUIRED') return null;
          }
          if (requested === '' && normalizeComparePath(cwd) !== '') return null;
          ctrl.inspect.data = data;
          ctrl.inspect.error = null;
        } else {
          ctrl.inspect.data = null;
          ctrl.inspect.error = (res && res.error) || { code: 'INSPECT_FAILED', message: '' };
        }
        ctrl.inspect.key = reqKey;
        updateComposerProject(ctrl);
        updateComposerFooter(ctrl);
        return res;
      })
      .catch((error) => {
        if (wf.composer !== ctrl || wf.page !== 'compose') return null;
        if (token !== ctrl.inspect.token || reqKey !== inspectRequestKey(ctrl)) return null;
        ctrl.inspect.loading = false;
        ctrl.inspect.data = null;
        ctrl.inspect.error = { code: 'INSPECT_FAILED', message: rawErrorText(error) };
        ctrl.inspect.key = reqKey;
        updateComposerProject(ctrl);
        updateComposerFooter(ctrl);
        return null;
      });
  }

  function scheduleComposerInspect(ctrl, delay) {
    if (ctrl.inspectTimer) {
      clearTimeout(ctrl.inspectTimer);
      ctrl.inspectTimer = null;
    }
    const token = (ctrl.inspect.token += 1);
    const reqKey = inspectRequestKey(ctrl);
    const cwd = String(ctrl.draft.cwd || '').trim();
    const useWorktree = Boolean(ctrl.draft.useWorktree);
    ctrl.inspect.key = '';
    if (!cwd) {
      ctrl.inspect.loading = false;
      ctrl.inspect.data = null;
      ctrl.inspect.error = null;
      updateComposerProject(ctrl);
      updateComposerFooter(ctrl);
      return;
    }
    ctrl.inspect.loading = true;
    ctrl.inspect.error = null;
    updateComposerProject(ctrl);
    updateComposerFooter(ctrl);
    const run = () => {
      ctrl.inspectTimer = null;
      requestComposerInspect(ctrl, token, reqKey, cwd, useWorktree);
    };
    const wait = Math.max(0, Number(delay) || 0);
    if (wait > 0) ctrl.inspectTimer = window.setTimeout(run, wait);
    else run();
  }

  function inspectComposerNow(ctrl) {
    if (ctrl.inspectTimer) {
      clearTimeout(ctrl.inspectTimer);
      ctrl.inspectTimer = null;
    }
    const token = (ctrl.inspect.token += 1);
    const reqKey = inspectRequestKey(ctrl);
    const cwd = String(ctrl.draft.cwd || '').trim();
    const useWorktree = Boolean(ctrl.draft.useWorktree);
    ctrl.inspect.loading = true;
    ctrl.inspect.error = null;
    ctrl.inspect.key = '';
    updateComposerProject(ctrl);
    return requestComposerInspect(ctrl, token, reqKey, cwd, useWorktree);
  }

  /* ------------------------------------------------------------------ */
  /* Preview & start                                                     */
  /* ------------------------------------------------------------------ */

  function validateComposerDraft(ctrl) {
    ctrl.errors = { objective: '' };
    if (!String(ctrl.draft.objective || '').trim()) {
      ctrl.errors.objective = tr('workflow.form.errorObjective');
    }
    updateComposerObjective(ctrl);
    return !ctrl.errors.objective;
  }

  function buildReviewSnapshot(ctrl, data) {
    const draft = ctrl.draft;
    const roles = {
      planner: draft.roles.planner || 'none',
      implementer: draft.roles.implementer || '',
      reviewer: draft.roles.reviewer || 'none'
    };
    return {
      draftId: draft.id,
      revision: draft.revision,
      objective: String(draft.objective || '').trim(),
      cwd: String(draft.cwd || '').trim(),
      useWorktree: Boolean(draft.useWorktree),
      roles,
      maxFixRounds: effectiveMaxRounds(draft),
      testCommand: String(draft.testCommand || '').trim(),
      previewId: data.previewId,
      inspect: data,
      availabilityKey: availabilitySignature(roles)
    };
  }

  function snapshotMatchesDraft(ctrl) {
    const snap = ctrl.reviewSnapshot;
    const draft = ctrl.draft;
    if (!snap || !draft) return false;
    if (snap.draftId !== draft.id || snap.revision !== draft.revision) return false;
    if (snap.objective !== String(draft.objective || '').trim()) return false;
    if (normalizeComparePath(snap.cwd) !== normalizeComparePath(draft.cwd)) return false;
    if (snap.useWorktree !== Boolean(draft.useWorktree)) return false;
    const roles = {
      planner: draft.roles.planner || 'none',
      implementer: draft.roles.implementer || '',
      reviewer: draft.roles.reviewer || 'none'
    };
    if (snap.roles.planner !== roles.planner || snap.roles.implementer !== roles.implementer || snap.roles.reviewer !== roles.reviewer) {
      return false;
    }
    if (snap.testCommand !== String(draft.testCommand || '').trim()) return false;
    if (snap.maxFixRounds !== effectiveMaxRounds(draft)) return false;
    if (snap.availabilityKey !== availabilitySignature(snap.roles)) return false;
    return true;
  }

  async function onComposerPreviewClick(ctrl) {
    if (ctrl.previewBusy || ctrl.submitting) return;
    if (wf.composer !== ctrl || wf.page !== 'compose') return;
    ctrl.previewError = null;
    ctrl.needFreshPreview = false;
    const okFields = validateComposerDraft(ctrl);
    if (!okFields) {
      ctrl.refs.objectiveInput.focus();
      updateComposerFooter(ctrl);
      return;
    }
    const preBlocker = composerPrecheckBlocker(ctrl);
    if (preBlocker) {
      updateComposerFooter(ctrl);
      focusFirstComposerIssue(ctrl);
      return;
    }
    const revisionBefore = ctrl.draft.revision;
    ctrl.previewBusy = true;
    updateComposerFooter(ctrl);
    const res = await inspectComposerNow(ctrl);
    ctrl.previewBusy = false;
    if (wf.composer !== ctrl || wf.page !== 'compose') return;
    updateComposerProject(ctrl);
    updateComposerFooter(ctrl);
    if (!res) {
      if (ctrl.inspect.error) {
        ctrl.previewError = { kind: 'error', error: ctrl.inspect.error };
        focusFirstComposerIssue(ctrl);
      }
      return;
    }
    if (!res.ok) {
      ctrl.previewError = { kind: 'error', error: res.error || { code: 'UNKNOWN', message: '' } };
      focusFirstComposerIssue(ctrl);
      return;
    }
    const data = res.data && typeof res.data === 'object' ? res.data : {};
    if ((data.reason && data.reason.code) || !data.previewId) {
      focusFirstComposerIssue(ctrl);
      return;
    }
    if (ctrl.draft.revision !== revisionBefore) {
      updateComposerFooter(ctrl);
      return;
    }
    if (probesBusy() || wf.probesError || !availableAgentIds().length || collectRoleIssues(ctrl.draft).length) {
      updateComposerTeam(ctrl);
      updateComposerFooter(ctrl);
      focusFirstComposerIssue(ctrl);
      return;
    }
    const snapshot = buildReviewSnapshot(ctrl, data);
    ctrl.reviewSnapshot = snapshot;
    ctrl.directConfirm = false;
    ctrl.previewError = null;
    ctrl.needFreshPreview = false;
    openReviewModal(ctrl);
  }

  function reviewErrorNode(ctrl) {
    const err = ctrl.previewError;
    if (!err) return null;
    let text = '';
    if (err.kind === 'stale') text = tr('workflow.composer.confirmStale');
    else if (err.kind === 'expired') text = tr('workflow.preview.expired');
    else if (err.kind === 'direct') text = tr('error.directConfirm');
    else if (err.kind === 'key') text = tr(err.key);
    else text = wfErrorText(err.error || {});
    const box = h('div', { class: 'apply-banner bad', attrs: { role: 'alert' }, dataset: { reviewError: 'true' } }, icon('alert'), h('span', { text }));
    const wrap = h('div', { class: 'form-stack' }, box);
    const errObj = err.error;
    if (errObj && errObj.code === 'AGENT_UNAVAILABLE' && errObj.params && Array.isArray(errObj.params.agents)) {
      for (const a of errObj.params.agents) {
        wrap.append(
          h('div', {
            class: 'wf-meta-line',
            text: `${roleDisplayName(a && a.role)}: ${agentLabel((a && (a.agent || a.id)) || '')}${a && a.error ? ` — ${String(a.error)}` : ''}`
          })
        );
      }
    }
    if (errObj && errObj.detail) wrap.append(h('pre', { class: 'apply-diagnostics', text: String(errObj.detail) }));
    return wrap;
  }

  function buildReviewContent(ctrl) {
    const snap = ctrl.reviewSnapshot;
    if (!snap) return h('div');
    const data = snap.inspect || {};
    const root = h('div', { class: 'form-stack wf-review-content' });
    const errNode = reviewErrorNode(ctrl);
    if (errNode) root.append(errNode);
    root.append(h('div', { class: 'wf-review-objective', text: snap.objective }));
    const summary = h('div', { class: 'wf-review-summary' });
    const addRow = (label, valueNode) => {
      summary.append(h('div', { class: 'wf-review-label', text: label }), valueNode instanceof Node ? valueNode : h('div', { class: 'wf-review-value', text: String(valueNode) }));
    };
    addRow(tr('workflow.composer.confirmCwd'), h('code', { class: 'wf-review-code', text: snap.cwd }));
    if (snap.useWorktree) {
      const refText = data.ref || 'HEAD';
      const headText = data.shortHead || (data.head ? String(data.head).slice(0, 7) : '—');
      addRow(
        tr('workflow.composer.confirmExecution'),
        h('b', { text: tr('workflow.composer.confirmExecutionWorktree', { ref: refText, head: headText }) })
      );
    } else {
      addRow(tr('workflow.composer.confirmExecution'), h('b', { text: tr('workflow.composer.confirmExecutionDirect') }));
    }
    const roleChain = `${roleDisplayName('planner')} ${renderRoleValue(snap.roles.planner)} → ${roleDisplayName('implementer')} ${renderRoleValue(
      snap.roles.implementer
    )} → ${roleDisplayName('reviewer')} ${renderRoleValue(snap.roles.reviewer)}`;
    addRow(tr('workflow.composer.confirmRoles'), h('div', { class: 'wf-review-value', text: roleChain }));
    addRow(tr('workflow.composer.confirmRounds'), h('div', { text: tr('workflow.composer.confirmRoundsValue', { count: snap.maxFixRounds }) }));
    addRow(
      tr('workflow.composer.confirmTest'),
      snap.testCommand ? h('code', { class: 'wf-review-code', text: snap.testCommand }) : h('div', { text: tr('workflow.composer.confirmTestNone') })
    );
    root.append(summary);
    const warnings = [];
    if (!snap.testCommand) warnings.push(tr('workflow.composer.confirmWarningNoTest'));
    if (!snap.roles.reviewer || snap.roles.reviewer === 'none') warnings.push(tr('workflow.composer.confirmWarningNoReview'));
    if (!snap.testCommand || !snap.roles.reviewer || snap.roles.reviewer === 'none') warnings.push(tr('workflow.composer.confirmWarningManualApply'));
    if (warnings.length) {
      root.append(h('div', { class: 'notice warn' }, h('span', { text: warnings.join(' ') })));
    }
    root.append(
      h('div', {
        class: 'wf-meta-line',
        text: tr(snap.useWorktree ? 'workflow.composer.confirmAgentNoteWorktree' : 'workflow.composer.confirmAgentNoteDirect')
      })
    );
    if (!snap.useWorktree) {
      const box = h('div', { class: 'preview-direct-box' });
      box.append(h('div', { class: 'notice warn', text: tr('workflow.form.directWarning', { path: snap.cwd }) }));
      const cb = h('input', { type: 'checkbox', dataset: { previewDirectConfirm: 'true' } });
      cb.checked = Boolean(ctrl.directConfirm);
      cb.addEventListener('change', () => {
        ctrl.directConfirm = cb.checked;
        if (ctrl.directConfirm && ctrl.previewError && ctrl.previewError.kind === 'direct') {
          ctrl.previewError = null;
          updateReviewModal(ctrl);
          return;
        }
        updateReviewStartButton(ctrl);
      });
      if (ctrl.reviewRefs) ctrl.reviewRefs.directCheckbox = cb;
      box.append(h('label', { class: 'check-row' }, cb, h('span', { text: tr('workflow.composer.confirmDirectCheck') })));
      root.append(box);
    }
    return root;
  }

  function buildReviewFooter(ctrl) {
    const snap = ctrl.reviewSnapshot;
    const back = h(
      'button',
      {
        type: 'button',
        class: 'outline',
        dataset: { previewBack: 'true' },
        on: { click: () => wf.ui.closeModal('cancel') }
      },
      icon('back'),
      h('span', { text: tr('workflow.composer.confirmBack') })
    );
    const startLabel = h('span', { text: tr(snap && snap.useWorktree ? 'workflow.composer.confirmStartWorktree' : 'workflow.composer.confirmStartDirect') });
    const startBtn = h(
      'button',
      {
        type: 'button',
        class: 'primary',
        dataset: { previewStart: 'true' },
        on: { click: () => onComposerStartClick(ctrl) }
      },
      icon('play'),
      startLabel
    );
    ctrl.reviewRefs = Object.assign(ctrl.reviewRefs || {}, { startBtn, startLabel });
    updateReviewStartButton(ctrl);
    return [back, startBtn];
  }

  function updateReviewStartButton(ctrl) {
    const refs = ctrl.reviewRefs;
    const snap = ctrl.reviewSnapshot;
    if (!refs || !refs.startBtn || !snap) return;
    const stale = !snapshotMatchesDraft(ctrl);
    const busy = Boolean(ctrl.submitting);
    const directLocked = !snap.useWorktree && !ctrl.directConfirm;
    refs.startBtn.disabled = busy || stale || directLocked || Boolean(ctrl.needFreshPreview);
    refs.startLabel.textContent = ctrl.submitting
      ? tr('workflow.preview.starting')
      : tr(snap.useWorktree ? 'workflow.composer.confirmStartWorktree' : 'workflow.composer.confirmStartDirect');
  }

  function updateReviewModal(ctrl) {
    if (!ctrl.reviewModal || !ctrl.reviewModalOpen) return;
    const modal = ctrl.reviewModal;
    ctrl.reviewRefs = {};
    const content = buildReviewContent(ctrl);
    const footer = buildReviewFooter(ctrl);
    try {
      modal.update({ content, footer });
    } catch {
      /* ignore */
    }
  }

  function openReviewModal(ctrl) {
    ctrl.reviewRefs = {};
    const content = buildReviewContent(ctrl);
    const footer = buildReviewFooter(ctrl);
    const modal = wf.ui.openModal({
      title: tr('workflow.composer.confirmTitle'),
      size: 'wide',
      content,
      footer,
      closeButton: true,
      canDismiss: true,
      onClose: (reason) => {
        const wasOpen = ctrl.reviewModalOpen;
        ctrl.reviewModalOpen = false;
        ctrl.reviewSnapshot = null;
        ctrl.directConfirm = false;
        ctrl.previewError = null;
        ctrl.submitting = false;
        ctrl.reviewRefs = null;
        ctrl.reviewModal = null;
        if (wasOpen && reason !== 'started' && wf.composer === ctrl && wf.page === 'compose') {
          scheduleComposerInspect(ctrl, 0);
          updateComposerFooter(ctrl);
          if (ctrl.refs && ctrl.refs.previewBtn) {
            requestAnimationFrame(() => {
              try {
                ctrl.refs.previewBtn.focus();
              } catch {
                /* ignore */
              }
            });
          }
        }
      },
      initialFocus: () => {
        const d = document.getElementById('app-dialog');
        if (!d) return null;
        return d.querySelector('[data-preview-back]') || d.querySelector('[data-preview-start]');
      }
    });
    if (!modal) {
      ctrl.reviewSnapshot = null;
      ctrl.directConfirm = false;
      return;
    }
    ctrl.reviewModal = modal;
    ctrl.reviewModalOpen = true;
    updateReviewStartButton(ctrl);
  }

  function handleComposerStartError(ctrl, err) {
    const code = (err && err.code) || 'UNKNOWN';
    if (code === 'DIRECT_CONFIRM_REQUIRED') {
      ctrl.directConfirm = false;
      ctrl.previewError = { kind: 'direct' };
    } else if (code === 'PREVIEW_STALE') {
      ctrl.needFreshPreview = true;
      ctrl.previewError = { kind: 'expired' };
    } else {
      ctrl.previewError = { kind: 'error', error: err || { code: 'UNKNOWN', message: '' } };
      if (code === 'CWD_UNAVAILABLE' || code === 'NOT_GIT' || code === 'NO_HEAD' || code === 'GIT_PROBE_FAILED' || code === 'UNKNOWN') {
        ctrl.needFreshPreview = true;
      }
    }
    if (ctrl.reviewModalOpen) {
      updateReviewModal(ctrl);
      if (ctrl.reviewModal) {
        try {
          ctrl.reviewModal.update({ canDismiss: true });
        } catch {
          /* ignore */
        }
        const d = document.getElementById('app-dialog');
        const back = d && d.querySelector('[data-preview-back]');
        if (back) {
          try {
            back.focus();
          } catch {
            /* ignore */
          }
        }
      }
    }
    if (code === 'UNKNOWN') {
      refreshState({ silent: true });
    }
  }

  async function onComposerStartClick(ctrl) {
    if (ctrl.submitting) return;
    const snapshot = ctrl.reviewSnapshot;
    if (!snapshot) return;
    if (!snapshotMatchesDraft(ctrl)) {
      ctrl.previewError = { kind: 'stale' };
      ctrl.needFreshPreview = true;
      updateReviewModal(ctrl);
      return;
    }
    if (probesBusy()) {
      ctrl.previewError = { kind: 'key', key: 'workflow.composer.footerProbing' };
      updateReviewModal(ctrl);
      return;
    }
    if (!snapshot.useWorktree && !ctrl.directConfirm) {
      ctrl.previewError = { kind: 'direct' };
      updateReviewModal(ctrl);
      return;
    }
    ctrl.submitting = true;
    ctrl.previewError = null;
    ctrl.needFreshPreview = false;
    updateReviewStartButton(ctrl);
    if (ctrl.reviewModal) {
      try {
        ctrl.reviewModal.update({ canDismiss: false });
      } catch {
        /* ignore */
      }
    }
    const input = {
      objective: snapshot.objective,
      cwd: snapshot.cwd,
      roles: { planner: snapshot.roles.planner, implementer: snapshot.roles.implementer, reviewer: snapshot.roles.reviewer },
      testCommand: snapshot.testCommand,
      useWorktree: snapshot.useWorktree,
      maxFixRounds: snapshot.maxFixRounds,
      previewId: snapshot.previewId
    };
    if (!snapshot.useWorktree) input.directConfirmed = true;
    let res = null;
    try {
      res = await wf.api.startWorkflow(input);
    } catch (error) {
      res = { ok: false, error: { code: 'UNKNOWN', message: rawErrorText(error) } };
    }
    ctrl.submitting = false;
    if (res && res.ok === false) {
      handleComposerStartError(ctrl, res.error || { code: 'UNKNOWN', message: '' });
      return;
    }
    let runSnapshot = null;
    if (res && res.ok === true && res.data && typeof res.data === 'object' && res.data.id) runSnapshot = res.data;
    else if (res && typeof res.id === 'string' && res.id) runSnapshot = res;
    if (!runSnapshot || !runSnapshot.id) {
      handleComposerStartError(ctrl, (res && res.error) || { code: 'UNKNOWN', message: '' });
      return;
    }
    const draftCleared = wf.draft && wf.draft.id === snapshot.draftId;
    if (draftCleared) {
      wf.draft = null;
      wf.composerView = null;
    }
    ctrl.reviewModalOpen = false;
    ctrl.reviewSnapshot = null;
    ctrl.directConfirm = false;
    ctrl.previewError = null;
    try {
      wf.ui.closeModal('started');
    } catch {
      /* ignore */
    }
    mergeRun(runSnapshot);
    wf.selectedRunId = runSnapshot.id;
    getRunUi(runSnapshot.id);
    wf.composer = null;
    wf.composerMounted = false;
    wf.page = 'detail';
    wf.ui.showToast(tr('workflow.toast.started'));
    renderAll();
  }

  /* ------------------------------------------------------------------ */
  /* Composer mounting, entry and draft replacement                      */
  /* ------------------------------------------------------------------ */

  function captureComposerViewState(ctrl) {
    if (!ctrl || !ctrl.draft) return;
    const obj = ctrl.refs && ctrl.refs.objectiveInput;
    const scroll = ctrl.refs && ctrl.refs.scroll;
    const active = document.activeElement;
    const focusedInside = Boolean(ctrl.root && active && ctrl.root.contains(active));
    let focusId = '';
    let focusDataset = null;
    let selStart = null;
    let selEnd = null;
    if (focusedInside && active) {
      focusId = active.id || '';
      if (active.dataset) {
        focusDataset = {};
        for (const [key, value] of Object.entries(active.dataset)) {
          if (key.startsWith('wf')) focusDataset[key] = value;
        }
      }
      if (typeof active.selectionStart === 'number') {
        selStart = active.selectionStart;
        selEnd = active.selectionEnd;
      }
    }
    wf.composerView = {
      selStart: selStart !== null ? selStart : obj && typeof obj.selectionStart === 'number' ? obj.selectionStart : null,
      selEnd: selEnd !== null ? selEnd : obj && typeof obj.selectionEnd === 'number' ? obj.selectionEnd : null,
      objectiveScrollTop: obj ? obj.scrollTop : 0,
      scrollTop: scroll ? scroll.scrollTop : 0,
      focused: focusedInside,
      focusId,
      focusDataset
    };
  }

  function saveComposerViewState() {
    if (wf.page === 'compose' && wf.composer && wf.composerMounted) {
      captureComposerViewState(wf.composer);
    }
  }

  function captureComposerFocus(ctrl) {
    if (!ctrl || !ctrl.root) return null;
    const active = document.activeElement;
    if (!active || !ctrl.root.contains(active)) return null;
    const snap = {
      id: active.id || '',
      dataset: {},
      selectionStart: typeof active.selectionStart === 'number' ? active.selectionStart : null,
      selectionEnd: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
      scrollTop: active.scrollTop
    };
    if (active.dataset) {
      for (const [key, value] of Object.entries(active.dataset)) {
        if (key.startsWith('wf')) snap.dataset[key] = value;
      }
    }
    return snap;
  }

  function locateComposerFocus(ctrl, snap) {
    if (!ctrl || !ctrl.root || !snap) return null;
    if (snap.id) {
      const byId = ctrl.root.querySelector(`#${CSS.escape(snap.id)}`);
      if (byId) return byId;
    }
    const entries = Object.entries(snap.dataset || {});
    if (!entries.length) return null;
    const nodes = Array.from(ctrl.root.querySelectorAll('*'));
    for (const node of nodes) {
      if (!node.dataset) continue;
      if (entries.every(([key, value]) => node.dataset[key] === value)) return node;
    }
    return null;
  }

  function restoreComposerFocus(ctrl, snap) {
    if (!ctrl || !ctrl.root) return;
    const view = wf.composerView;
    if (snap) {
      const target = locateComposerFocus(ctrl, snap);
      if (target && typeof target.focus === 'function') {
        try {
          target.focus();
          if (snap.selectionStart !== null && typeof target.setSelectionRange === 'function') {
            target.setSelectionRange(snap.selectionStart, snap.selectionEnd);
          }
          if (typeof snap.scrollTop === 'number' && 'scrollTop' in target) target.scrollTop = snap.scrollTop;
        } catch {
          /* ignore */
        }
      }
      if (view && ctrl.refs.scroll && typeof view.scrollTop === 'number') ctrl.refs.scroll.scrollTop = view.scrollTop;
      if (wf.focusGoalNext) {
        wf.focusGoalNext = false;
        focusGoalInput(ctrl);
      }
      return;
    }
    if (ctrl.refs.objectiveInput && view) {
      if (view.selStart !== null && typeof ctrl.refs.objectiveInput.setSelectionRange === 'function') {
        try {
          ctrl.refs.objectiveInput.setSelectionRange(view.selStart, view.selEnd);
        } catch {
          /* ignore */
        }
      }
      ctrl.refs.objectiveInput.scrollTop = view.objectiveScrollTop || 0;
    }
    if (ctrl.refs.scroll && view && typeof view.scrollTop === 'number') ctrl.refs.scroll.scrollTop = view.scrollTop;
    if (wf.focusGoalNext) {
      wf.focusGoalNext = false;
      focusGoalInput(ctrl);
    } else if (view && view.focused) {
      const target = locateComposerFocus(ctrl, { id: view.focusId, dataset: view.focusDataset || {} });
      if (target && typeof target.focus === 'function') {
        try {
          target.focus();
          if (view.selStart !== null && typeof target.setSelectionRange === 'function') {
            target.setSelectionRange(view.selStart, view.selEnd);
          }
        } catch {
          /* ignore */
        }
      } else {
        focusGoalInput(ctrl);
      }
    }
  }

  function focusGoalInput(ctrl) {
    const input = ctrl && ctrl.refs ? ctrl.refs.objectiveInput : null;
    if (!input) return;
    try {
      input.focus();
      if (typeof input.setSelectionRange === 'function') {
        const len = input.value.length;
        const view = wf.composerView;
        if (view && view.selStart !== null && view.selEnd !== null) input.setSelectionRange(view.selStart, view.selEnd);
        else input.setSelectionRange(len, len);
      }
      if (wf.composerView && typeof wf.composerView.objectiveScrollTop === 'number') {
        input.scrollTop = wf.composerView.objectiveScrollTop;
      }
    } catch {
      /* ignore */
    }
  }

  function updateComposerAll(ctrl) {
    updateComposerObjective(ctrl);
    updateComposerSourceNotice(ctrl);
    updateComposerProject(ctrl);
    updateComposerTeam(ctrl);
    updateComposerIsolation(ctrl);
    updateComposerFooter(ctrl);
  }

  function mountComposer(host) {
    ensureDraft();
    const draft = wf.draft;
    maybeRecommendRoles(draft);
    const existing = wf.composer;
    const previousFocus = existing && existing.root && host.contains(existing.root) ? captureComposerFocus(existing) : null;
    const ctrl = createComposerController(draft);
    wf.composer = ctrl;
    buildComposerDom(ctrl);
    host.replaceChildren(ctrl.root);
    wf.composerMounted = true;
    updateComposerAll(ctrl);
    if (String(draft.cwd || '').trim()) scheduleComposerInspect(ctrl, 0);
    if (wf.ui && typeof wf.ui.refreshAgentProbes === 'function') wf.ui.refreshAgentProbes({ force: false });
    restoreComposerFocus(ctrl, previousFocus);
  }

  function applyEntryRequest(req) {
    let draft = null;
    if (req.kind === 'reuse') {
      draft = draftFromRun(req.run);
    } else {
      draft = createComposerDraft(req.cwd, req.source);
      maybeRecommendRoles(draft);
    }
    wf.draft = draft;
    wf.composer = null;
    wf.composerMounted = false;
    wf.composerView = null;
    wf.focusGoalNext = req.focusGoal !== false;
    saveRenderedDetailScrolls(document.getElementById('view-workflows'));
    wf.page = 'compose';
    const viewState = wf.ui && typeof wf.ui.getState === 'function' ? wf.ui.getState() : null;
    if (viewState && viewState.view !== 'workflows' && typeof wf.ui.setActiveView === 'function') {
      wf.ui.setActiveView('workflows');
    } else {
      renderAll();
    }
  }

  function openReplaceDraftConfirm(req) {
    const oldDraft = wf.draft;
    const oldTitle = String((oldDraft && oldDraft.objective) || '').trim().split(/\r?\n/)[0] || tr('sidebar.draftUntitled');
    let targetSummary = '';
    if (req.kind === 'reuse') {
      targetSummary = `${String(req.run.objective || '').trim().split(/\r?\n/)[0] || tr('sidebar.draftUntitled')} · ${req.run.cwd || ''}`;
    } else {
      targetSummary = `${folderName(req.cwd) || req.cwd || '—'} · ${req.cwd || ''}`;
    }
    const body = h(
      'div',
      { class: 'form-stack' },
      h('p', { style: 'margin:0', text: tr('workflow.composer.replaceDraftBody') }),
      h('div', { class: 'field-hint', text: `${oldTitle}` }),
      h('div', { class: 'field-hint mono', text: targetSummary })
    );
    wf.ui.openModal({
      title: tr('workflow.composer.replaceDraftTitle'),
      size: 'small',
      content: body,
      footer: [
        h(
          'button',
          {
            type: 'button',
            class: 'outline',
            dataset: { wfDraftContinue: 'true' },
            on: {
              click: () => {
                wf.ui.closeModal('continue-draft');
                showComposerPage({ focusGoal: true });
              }
            }
          },
          tr('workflow.composer.replaceDraftContinue')
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'primary',
            dataset: { wfDraftReplace: 'true' },
            on: {
              click: () => {
                wf.ui.closeModal('replace-draft');
                applyEntryRequest(req);
              }
            }
          },
          tr('workflow.composer.replaceDraftConfirm')
        )
      ],
      closeButton: true,
      canDismiss: true
    });
  }

  function enterComposer(options = {}) {
    if (!wf.initialized) return false;
    const opts = options && typeof options === 'object' ? options : {};
    let req = null;
    if (opts.reuseFrom) {
      const run = typeof opts.reuseFrom === 'string' ? wf.runs.get(opts.reuseFrom) : opts.reuseFrom;
      if (!run || !run.id) return false;
      req = { kind: 'reuse', run, focusGoal: opts.focusGoal !== false };
    } else {
      const ctx = resolveWorkflowEntryContext(opts);
      req = {
        kind: 'new',
        source: opts.source || ctx.source || 'new-task',
        cwd: opts.cwd !== undefined ? String(opts.cwd || '') : String(ctx.cwd || ''),
        focusGoal: opts.focusGoal !== false
      };
    }
    if (wf.draft && draftHasEdits(wf.draft) && !opts.resumeExisting) {
      openReplaceDraftConfirm(req);
      return true;
    }
    applyEntryRequest(req);
    return true;
  }

  function showComposerPage(options = {}) {
    if (!wf.draft) return;
    if (wf.page === 'compose' && wf.composerMounted && wf.composer && wf.composer.root && document.getElementById('view-workflows')?.contains(wf.composer.root)) {
      if (options.focusGoal) {
        wf.focusGoalNext = true;
        focusGoalInput(wf.composer);
      }
      return;
    }
    saveRenderedDetailScrolls(document.getElementById('view-workflows'));
    wf.page = 'compose';
    if (options.focusGoal) wf.focusGoalNext = true;
    const viewState = wf.ui && typeof wf.ui.getState === 'function' ? wf.ui.getState() : null;
    if (viewState && viewState.view !== 'workflows' && typeof wf.ui.setActiveView === 'function') {
      wf.ui.setActiveView('workflows');
    } else {
      renderAll();
    }
  }

  function openNewDialog(options = {}) {
    if (!wf.initialized) return false;
    if (options && options.reuseFrom) {
      return enterComposer({ reuseFrom: options.reuseFrom, source: 'reuse', focusGoal: true });
    }
    return enterComposer({ source: 'new-task', focusGoal: true });
  }

  function getActiveCwd() {
    if (wf.draft && wf.page === 'compose') return String(wf.draft.cwd || '');
    const run = selectedRun();
    if (run && run.cwd) return String(run.cwd);
    if (wf.draft && wf.draft.cwd) return String(wf.draft.cwd);
    try {
      const ctx = wf.ui ? wf.ui.resolveLaunchContext({ intent: 'workflow-new' }) : null;
      if (ctx && ctx.cwd) return String(ctx.cwd);
    } catch {
      /* ignore */
    }
    const st = wf.ui && wf.ui.getState ? wf.ui.getState() : null;
    return st && st.defaultCwd ? st.defaultCwd : '';
  }

  /* ------------------------------------------------------------------ */
  /* State sync, events, probes, clock                                   */
  /* ------------------------------------------------------------------ */

  function applyProbeState(snapshot) {
    if (!snapshot) return;
    wf.probing = snapshot.status === 'idle' || snapshot.status === 'probing';
    wf.probes = Array.isArray(snapshot.list) ? snapshot.list : [];
    wf.probesError = snapshot.status === 'error' ? snapshot.error || 'probe failed' : '';
    if (wf.composer && wf.page === 'compose' && wf.composer.draft) {
      maybeRecommendRoles(wf.composer.draft);
      updateComposerTeam(wf.composer);
      updateComposerFooter(wf.composer);
      if (wf.composer.reviewModalOpen && wf.composer.reviewSnapshot && !snapshotMatchesDraft(wf.composer)) {
        const ctrl = wf.composer;
        ctrl.reviewModalOpen = false;
        ctrl.reviewSnapshot = null;
        ctrl.directConfirm = false;
        ctrl.previewError = null;
        try {
          wf.ui.closeModal('stale');
        } catch {
          /* ignore */
        }
        try {
          wf.ui.showToast(tr('workflow.composer.confirmStale'));
        } catch {
          /* ignore */
        }
        updateComposerFooter(ctrl);
      }
    }
  }

  function refreshProbes(force = true) {
    if (wf.ui && typeof wf.ui.refreshAgentProbes === 'function') {
      return wf.ui.refreshAgentProbes({ force: Boolean(force) });
    }
    return Promise.resolve()
      .then(() => wf.api.probeAgents())
      .then((res) => {
        let list = null;
        let error = null;
        if (Array.isArray(res)) list = res;
        else if (res && Array.isArray(res.data)) list = res.data;
        else if (res && res.ok === false) error = res.error || 'probe failed';
        if (list) applyProbeState({ status: 'ready', list, error: null });
        else applyProbeState({ status: 'error', list: [], error });
      })
      .catch((error) => applyProbeState({ status: 'error', list: [], error: error && error.message ? error.message : String(error) }));
  }

  function handleState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || !snapshot.id) return;
    const prevCount = wf.runs.size;
    const changed = mergeRun(snapshot);
    if (!changed && wf.runs.size === prevCount) return;
    if (wf.page === 'detail' || wf.page === null) ensureSelection();
    else if (!wf.selectedRunId) ensureSelection();
    scheduleRender(0);
  }

  function resolveInitialPage() {
    if (wf.page !== null) return;
    if (wf.runs.size > 0) {
      wf.page = 'detail';
      ensureSelection();
    } else {
      wf.page = 'compose';
      ensureDraft();
      wf.focusGoalNext = true;
    }
  }

  function refreshState(opts = {}) {
    return Promise.resolve()
      .then(() => wf.api.getWorkflowState())
      .then((res) => {
        let list = null;
        if (res && Array.isArray(res.runs)) list = res.runs;
        else if (res && res.ok && res.data && Array.isArray(res.data.runs)) list = res.data.runs;
        else if (Array.isArray(res)) list = res;
        if (!list) throw (res && res.error) || new Error('Invalid workflow state');
        for (const snapshot of list) mergeRun(snapshot);
        wf.stateLoaded = true;
        resolveInitialPage();
        renderAll();
        return true;
      })
      .catch((error) => {
        wf.stateLoaded = true;
        if (wf.page === null) {
          wf.page = 'compose';
          ensureDraft();
        }
        if (wf.ui) renderAll();
        if (!opts.silent) {
          try {
            wf.ui.showToast(tr('workflow.toast.stateFailed', { error: wfErrorText(error) }), 'bad');
          } catch {
            /* ignore */
          }
        }
        return false;
      });
  }

  function updateElapsed() {
    const nodes = document.querySelectorAll('[data-elapsed-from]');
    nodes.forEach((node) => {
      const from = Number(node.getAttribute('data-elapsed-from'));
      if (!Number.isFinite(from) || !from) return;
      const toAttr = node.getAttribute('data-elapsed-to');
      const to = toAttr ? Number(toAttr) : nowMs();
      const text = formatDurationBetween(from, Number.isFinite(to) && to ? to : nowMs());
      if (node.textContent !== text) node.textContent = text;
    });
  }

  function refreshI18n() {
    if (!wf.initialized) return;
    wf.composerForceRebuild = true;
    renderView();
    if (wf.composer && wf.composer.reviewModalOpen) {
      try {
        updateReviewModal(wf.composer);
      } catch (error) {
        console.error(error);
      }
    }
    if (wf.applyFlow && !wf.applyFlow.closed) {
      try {
        updateApplyModal(wf.applyFlow);
      } catch (error) {
        console.error(error);
      }
    }
  }

  function onShow() {
    if (!wf.initialized) return;
    renderAll();
    updateElapsed();
    if (
      wf.page === 'compose' &&
      wf.composer &&
      wf.composerMounted &&
      wf.composer.refs &&
      wf.composer.refs.objectiveInput &&
      currentView() === 'workflows'
    ) {
      const ctrl = wf.composer;
      window.requestAnimationFrame(() => {
        if (wf.composer === ctrl && wf.page === 'compose' && currentView() === 'workflows') {
          focusGoalInput(ctrl);
        }
      });
    }
  }

  function init(options = {}) {
    if (wf.initialized) return;
    wf.ui = options.ui || null;
    wf.api = options.api || null;
    if (!wf.ui || !wf.api) return;
    wf.initialized = true;
    if (typeof wf.api.onWorkflowState === 'function') {
      wf.api.onWorkflowState((snapshot) => handleState(snapshot));
    }
    if (typeof wf.api.onWorkflowEvent === 'function') {
      wf.api.onWorkflowEvent((payload) => handleEvent(payload));
    }
    if (typeof wf.ui.onAgentProbesChange === 'function') {
      wf.ui.onAgentProbesChange((snapshot) => applyProbeState(snapshot));
    } else if (typeof wf.ui.refreshAgentProbes === 'function') {
      wf.ui.refreshAgentProbes({ force: false });
    }
    if (!wf.clockTimer) {
      wf.clockTimer = window.setInterval(updateElapsed, 1000);
    }
    renderAll();
    refreshState({ silent: false });
  }

  window.CliDeckWorkflow = {
    init,
    openNewDialog,
    enterComposer,
    showComposerPage,
    getRuns: () => sortedRuns(),
    getSelectedRun: () => selectedRun(),
    getSelectedRunId: () => wf.selectedRunId,
    getActiveCwd,
    getPage: () => wf.page,
    getDraft: () => wf.draft,
    selectRun,
    getNavBadge,
    renderSidebarContext,
    refreshI18n,
    onShow
  };
})();
