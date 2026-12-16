const crypto = require('node:crypto');
const { workflowError, WorkflowError } = require('./error');
const { requiredAcksMatch } = require('./decision');

function randomId(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

function patchInvolvedPaths(patch) {
  const list = [];
  for (const item of patch?.paths || []) {
    if (!item) {
      continue;
    }
    if (typeof item === 'string') {
      if (!list.includes(item)) {
        list.push(item);
      }
      continue;
    }
    for (const candidate of [item.oldPath, item.newPath]) {
      if (candidate && !list.includes(candidate)) {
        list.push(candidate);
      }
    }
  }
  return list;
}

function decisionError(evaluated) {
  const reasons = Array.isArray(evaluated.reasons) ? evaluated.reasons : [];
  const params = { reasons, missing: evaluated.missing || [] };
  if (evaluated.kind === 'applied') {
    return workflowError('ALREADY_APPLIED', 'This patch was already applied.', params);
  }
  if (evaluated.kind === 'writing') {
    return workflowError('APPLY_BUSY', 'An apply operation is already in progress for this run.', params);
  }
  if (evaluated.kind === 'uncertain') {
    return workflowError('APPLY_UNCERTAIN', 'Verify the previous apply attempt.', params);
  }
  if (reasons.includes('HISTORY_UNAVAILABLE')) {
    return workflowError('HISTORY_UNAVAILABLE', 'This historical run has no verifiable patch evidence.', params);
  }
  if (reasons.includes('CHECK_EVIDENCE_MISSING')) {
    return workflowError('CHECK_EVIDENCE_MISSING', 'Required check evidence is missing.', params);
  }
  if (reasons.includes('PATCH_MISSING')) {
    return workflowError('PATCH_MISSING', 'The captured patch file is missing.', params);
  }
  if (reasons.includes('PATCH_CHANGED')) {
    return workflowError('PATCH_CHANGED', 'The captured patch no longer matches its recorded hash.', params);
  }
  if (reasons.includes('PATCH_INCOMPLETE')) {
    return workflowError('PATCH_INCOMPLETE', 'The captured patch is incomplete.', params);
  }
  if (reasons.includes('NO_PATCH')) {
    return workflowError('NO_PATCH', 'This run produced no changes to apply.', params);
  }
  return workflowError('NOT_ELIGIBLE', 'This run is not eligible to apply.', params);
}

function createApplyService(options = {}) {
  const store = options.store;
  const git = options.git;
  const clock = typeof options.clock === 'function' ? options.clock : () => Date.now();
  const ticketTtlMs = Number(options.ticketTtlMs) > 0 ? Number(options.ticketTtlMs) : 2 * 60 * 1000;
  const getRun = options.getRun;
  const evaluate = options.evaluate;
  const publish = typeof options.publish === 'function' ? options.publish : () => {};
  const emitEvent = typeof options.emitEvent === 'function' ? options.emitEvent : () => {};

  const tickets = new Map();
  const targetLocks = new Set();

  function pruneExpired(now) {
    for (const [key, ticket] of tickets) {
      if (ticket.expiresAt <= now) {
        tickets.delete(key);
      }
    }
  }

  function invalidateWindowRun(windowId, runId) {
    for (const [key, ticket] of tickets) {
      if (ticket.windowId === windowId && ticket.runId === runId) {
        tickets.delete(key);
      }
    }
  }

  function invalidateRun(runId) {
    for (const [key, ticket] of tickets) {
      if (ticket.runId === runId) {
        tickets.delete(key);
      }
    }
  }

  function clearWindow(windowId) {
    for (const [key, ticket] of tickets) {
      if (ticket.windowId === windowId) {
        tickets.delete(key);
      }
    }
  }

  function readVerifiedPatch(run) {
    const patch = run?.extension?.patch;
    if (!patch) {
      throw workflowError('NO_PATCH', 'This run produced no changes to apply.');
    }
    if (patch.complete !== true) {
      throw workflowError('PATCH_INCOMPLETE', 'The captured patch is incomplete.');
    }
    if (!patch.sha256 || !Number.isFinite(Number(patch.bytes)) || Number(patch.bytes) <= 0) {
      throw workflowError('NO_PATCH', 'This run produced no changes to apply.');
    }
    const artifact = patch.artifact || 'diff.patch';
    const buffer = store.readArtifactBuffer(run.id, artifact);
    if (!buffer) {
      throw workflowError('PATCH_MISSING', 'The captured patch file is missing.');
    }
    const actualHash = git.sha256Buffer(buffer);
    if (buffer.length !== Number(patch.bytes) || actualHash !== patch.sha256) {
      throw workflowError('PATCH_CHANGED', 'The captured patch no longer matches its recorded hash.');
    }
    return { buffer, sha256: actualHash, patch };
  }

  function buildReport(run, evaluated, patch, snapshot, dirty, extra = {}) {
    const source = run.extension?.source || {};
    const targetHead = snapshot?.head || null;
    const sourceHead = patch.baseHead || source.head || null;
    const targetRef = snapshot?.ref ?? null;
    return {
      runId: run.id,
      decisionKind: evaluated.kind,
      requiredAcks: evaluated.requiredAcks || [],
      skipped: evaluated.skipped || [],
      checkedAt: clock(),
      source: {
        root: source.root || run.repoRoot || null,
        relativeCwd: source.relativeCwd || '',
        cwd: run.cwd,
        workspaceDir: run.workspaceDir,
        worktreeRoot: source.worktreeRoot || run.worktreePath || null,
        branch: run.branch || '',
        head: sourceHead,
        ref: source.ref ?? null
      },
      target: {
        root: snapshot?.root || source.root || run.repoRoot || null,
        head: targetHead,
        shortHead: targetHead ? targetHead.slice(0, 7) : '',
        ref: targetRef,
        sourceHead,
        headChanged: Boolean(targetHead && sourceHead && targetHead !== sourceHead),
        branchChanged: targetRef !== (source.ref ?? null)
      },
      patch: {
        sha256: patch.sha256,
        bytes: patch.bytes,
        stats: patch.stats || null,
        paths: patchInvolvedPaths(patch),
        baseHead: sourceHead
      },
      dirty: dirty || null,
      ...extra
    };
  }

  async function prepareApply(runId, context = {}) {
    const windowId = context.windowId;
    const now = clock();
    pruneExpired(now);
    if (!windowId) {
      throw workflowError('TICKET_INVALID', 'A valid window context is required.');
    }
    if (typeof runId !== 'string' || !runId) {
      throw workflowError('RUN_NOT_FOUND', 'Run not found.');
    }
    // A new preflight supersedes any previous authorization in this window.
    invalidateWindowRun(windowId, runId);

    const run = getRun(runId);
    if (!run) {
      throw workflowError('RUN_NOT_FOUND', 'Run not found.');
    }
    const evaluated = evaluate(run);
    if (evaluated.kind === 'applied') {
      throw decisionError(evaluated);
    }
    if (evaluated.kind === 'writing' || evaluated.kind === 'uncertain') {
      throw decisionError(evaluated);
    }
    if (evaluated.kind !== 'ready' && evaluated.kind !== 'manual') {
      throw decisionError(evaluated);
    }

    const { buffer, sha256, patch } = readVerifiedPatch(run);
    const root = run.extension?.source?.root;
    if (!root) {
      throw workflowError('CWD_UNAVAILABLE', 'Target repository directory is unavailable.');
    }
    const involved = patchInvolvedPaths(patch);
    const snapshotResult = await git.targetSnapshot(root, involved);
    if (!snapshotResult.ok) {
      throw workflowError(
        snapshotResult.error?.code || 'CWD_UNAVAILABLE',
        snapshotResult.error?.detail || 'Target repository is unavailable.'
      );
    }
    const snapshot = snapshotResult.snapshot;

    const check = await git.applyCheckBytes(root, buffer);
    if (!check.ok) {
      const diagnostic = git.combinedDiagnostic(check);
      const conflictFiles = git.parseConflictFiles(diagnostic);
      const dirtySummary = await git.getDirtySummary(root);
      const report = buildReport(run, evaluated, patch, snapshot, dirtySummary, {
        conflictFiles,
        check: { ok: false, timedOut: Boolean(check.timedOut), spawnError: Boolean(check.spawnError) }
      });
      throw workflowError(
        'PATCH_CONFLICT',
        'Patch conflict. No changes were applied.',
        { files: conflictFiles, reasons: [] },
        diagnostic || git.failureReason(check, 'git apply --check failed'),
        report
      );
    }

    const dirtySummary = await git.getDirtySummary(root);
    const report = buildReport(run, evaluated, patch, snapshot, dirtySummary, {
      conflictFiles: [],
      check: { ok: true }
    });

    const ticket = randomId(24);
    const record = {
      ticket,
      windowId,
      runId,
      patchHash: sha256,
      patchBytes: patch.bytes,
      snapshot,
      requiredAcks: [...(evaluated.requiredAcks || [])],
      targetRoot: snapshot.root,
      issuedAt: now,
      expiresAt: now + ticketTtlMs
    };
    tickets.set(ticket, record);
    return {
      ok: true,
      ticket,
      expiresAt: record.expiresAt,
      ttlMs: ticketTtlMs,
      report,
      requiredAcks: record.requiredAcks,
      target: report.target,
      source: report.source,
      patch: report.patch,
      dirty: report.dirty
    };
  }

  async function applyApply(runId, payload, context = {}) {
    const windowId = context.windowId;
    const now = clock();

    // The legacy apply(runId) signature must fail loudly.
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw workflowError('TICKET_INVALID', 'A preflight ticket and acknowledgement are required.');
    }
    const ticketValue = payload.ticket;
    if (typeof ticketValue !== 'string' || !ticketValue) {
      throw workflowError('TICKET_INVALID', 'A preflight ticket is required.');
    }
    if (typeof runId !== 'string' || !runId) {
      throw workflowError('RUN_NOT_FOUND', 'Run not found.');
    }
    if (typeof payload.acknowledged !== 'undefined' && !Array.isArray(payload.acknowledged)) {
      throw workflowError('ACK_REQUIRED', 'Acknowledgements must be an array.');
    }
    const acknowledged = Array.isArray(payload.acknowledged) ? payload.acknowledged.map(String) : [];

    const record = tickets.get(ticketValue);
    if (!record || record.runId !== runId || record.windowId !== windowId) {
      throw workflowError('TICKET_INVALID', 'The preflight ticket is invalid for this run or window.');
    }
    if (record.expiresAt <= now) {
      tickets.delete(ticketValue);
      throw workflowError('TICKET_INVALID', 'The preflight ticket has expired.');
    }
    if (!requiredAcksMatch(record.requiredAcks, acknowledged)) {
      throw workflowError('ACK_REQUIRED', 'Acknowledge every skipped or truncated check before applying.', {
        requiredAcks: record.requiredAcks
      });
    }

    const lockKey = record.targetRoot;
    if (targetLocks.has(lockKey)) {
      throw workflowError('APPLY_BUSY', 'Another apply operation is writing to this target.');
    }
    // Consume the ticket atomically before any await; replay fails.
    tickets.delete(ticketValue);
    targetLocks.add(lockKey);

    try {
      const run = getRun(runId);
      if (!run) {
        throw workflowError('TICKET_INVALID', 'The run is no longer available.');
      }

      const recheckNow = clock();
      if (record.expiresAt <= recheckNow) {
        throw workflowError('TICKET_INVALID', 'The preflight ticket has expired.');
      }

      const evaluated = evaluate(run);
      if (evaluated.kind === 'applied' || evaluated.kind === 'writing' || evaluated.kind === 'uncertain') {
        throw decisionError(evaluated);
      }
      if (evaluated.kind !== 'ready' && evaluated.kind !== 'manual') {
        throw decisionError(evaluated);
      }
      if (!requiredAcksMatch(evaluated.requiredAcks, record.requiredAcks)) {
        throw workflowError('TICKET_INVALID', 'The run eligibility changed. Run preflight again.');
      }

      // Re-read and hash the artifact from disk, then use these exact bytes for
      // both the second --check and the actual apply.
      let verified;
      try {
        verified = readVerifiedPatch(run);
      } catch (error) {
        throw error;
      }
      if (verified.sha256 !== record.patchHash) {
        throw workflowError('PATCH_CHANGED', 'The captured patch changed after preflight.');
      }

      const root = record.targetRoot;
      const involved = patchInvolvedPaths(verified.patch);
      const snapshotResult = await git.targetSnapshot(root, involved);
      if (!snapshotResult.ok) {
        throw workflowError(
          'TARGET_CHANGED',
          'The target repository changed. Review it again.',
          {},
          snapshotResult.error?.detail || ''
        );
      }
      if (!git.snapshotsEqual(snapshotResult.snapshot, record.snapshot)) {
        throw workflowError(
          'TARGET_CHANGED',
          'The target changed. Review it again.',
          {},
          `Expected HEAD ${record.snapshot.head} on ${record.snapshot.ref || 'detached HEAD'}, found ${snapshotResult.snapshot.head} on ${snapshotResult.snapshot.ref || 'detached HEAD'}.`
        );
      }

      const secondCheck = await git.applyCheckBytes(root, verified.buffer);
      if (!secondCheck.ok) {
        const diagnostic = git.combinedDiagnostic(secondCheck);
        const conflictFiles = git.parseConflictFiles(diagnostic);
        const dirtySummary = await git.getDirtySummary(root);
        const report = buildReport(run, evaluated, verified.patch, snapshotResult.snapshot, dirtySummary, {
          conflictFiles,
          check: { ok: false }
        });
        throw workflowError(
          'PATCH_CONFLICT',
          'Patch conflict. No changes were applied.',
          { files: conflictFiles },
          diagnostic || git.failureReason(secondCheck, 'git apply --check failed'),
          report
        );
      }

      const attemptId = `apply-${now.toString(36)}-${randomId(4)}`;
      const application = {
        state: 'writing',
        attemptId,
        patchHash: verified.sha256,
        targetHead: snapshotResult.snapshot.head,
        targetRef: snapshotResult.snapshot.ref ?? null,
        targetRoot: root,
        time: now
      };
      run.extension.application = { ...application };
      try {
        store.saveStrict(run);
      } catch (saveError) {
        // Writing intent could not be persisted: do not touch the target.
        delete run.extension.application;
        throw workflowError(
          'SAVE_FAILED',
          'Could not record the apply intent. Nothing was written.',
          {},
          saveError?.message || String(saveError)
        );
      }
      try {
        store.saveApplyRecord(run.id, { ...application, sourceHead: verified.patch.baseHead });
      } catch {
        // The run.json intent is authoritative; the operation log is auxiliary.
      }
      publish(run);

      let applyResult;
      try {
        applyResult = await git.applyBytes(root, verified.buffer);
      } catch (error) {
        applyResult = {
          ok: false,
          exitCode: null,
          signal: null,
          stdout: Buffer.alloc(0),
          stderr: Buffer.alloc(0),
          timedOut: false,
          spawnError: error?.message || String(error)
        };
      }

      if (applyResult.ok) {
        const appliedAt = clock();
        const appliedRecord = {
          ...application,
          state: 'applied',
          appliedAt,
          targetHead: snapshotResult.snapshot.head,
          targetRef: snapshotResult.snapshot.ref ?? null
        };
        run.extension.application = appliedRecord;
        run.appliedAt = appliedAt;
        try {
          store.saveStrict(run);
        } catch (saveError) {
          // Git wrote successfully but the result could not be saved. Never
          // auto-retry; surface as uncertain so the user verifies the target.
          run.appliedAt = null;
          run.extension.application = {
            ...appliedRecord,
            state: 'uncertain',
            code: 'RESULT_SAVE_FAILED',
            time: clock()
          };
          delete run.extension.application.appliedAt;
          try {
            store.saveStrict(run);
          } catch {
            // keep in-memory uncertain state
          }
          try {
            store.saveApplyRecord(run.id, { ...run.extension.application, detail: saveError?.message || String(saveError) });
          } catch {
            // ignore
          }
          publish(run);
          throw workflowError(
            'APPLY_UNCERTAIN',
            'The patch was written but its result record could not be saved. Verify the target.',
            {},
            saveError?.message || String(saveError)
          );
        }
        try {
          store.saveApplyRecord(run.id, { ...appliedRecord, sourceHead: verified.patch.baseHead });
        } catch {
          // auxiliary record only
        }
        invalidateRun(run.id);
        publish(run);
        emitEvent(run.id, null, { type: 'run_applied', appliedAt });
        return {
          ok: true,
          appliedAt,
          target: {
            root,
            head: snapshotResult.snapshot.head,
            shortHead: snapshotResult.snapshot.shortHead,
            ref: snapshotResult.snapshot.ref ?? null
          },
          run: JSON.parse(JSON.stringify(run))
        };
      }

      const diagnostic = git.combinedDiagnostic(applyResult);
      const definitelyNotWritten =
        applyResult.exitCode !== null &&
        applyResult.exitCode !== 0 &&
        !applyResult.timedOut &&
        !applyResult.signal &&
        !applyResult.spawnError;

      if (definitelyNotWritten) {
        const conflictFiles = git.parseConflictFiles(diagnostic);
        const rejected = {
          ...application,
          state: 'rejected',
          code: 'PATCH_CONFLICT',
          time: clock(),
          detail: diagnostic ? String(diagnostic).slice(0, 1000) : undefined
        };
        run.extension.application = rejected;
        try {
          store.saveStrict(run);
        } catch {
          // Disk still holds the writing intent; restart recovery will treat it
          // conservatively as uncertain.
        }
        try {
          store.saveApplyRecord(run.id, { ...rejected, sourceHead: verified.patch.baseHead });
        } catch {
          // ignore
        }
        publish(run);
        throw workflowError(
          'PATCH_CONFLICT',
          'Patch conflict. No changes were applied.',
          { files: conflictFiles },
          diagnostic || 'git apply failed'
        );
      }

      // Timeout, signal, spawn failure or unknown termination: the target may
      // have been partially modified. Never retry automatically.
      const uncertain = {
        ...application,
        state: 'uncertain',
        code: applyResult.timedOut
          ? 'GIT_TIMEOUT'
          : applyResult.signal
            ? 'GIT_SIGNAL'
            : applyResult.spawnError
              ? 'GIT_SPAWN_FAILED'
              : 'GIT_UNKNOWN',
        time: clock(),
        detail: diagnostic ? String(diagnostic).slice(0, 1000) : undefined
      };
      run.extension.application = uncertain;
      run.appliedAt = null;
      try {
        store.saveStrict(run);
      } catch {
        // keep in-memory uncertain
      }
      try {
        store.saveApplyRecord(run.id, { ...uncertain, sourceHead: verified.patch.baseHead });
      } catch {
        // ignore
      }
      publish(run);
      throw workflowError(
        'APPLY_UNCERTAIN',
        'Verify the previous apply attempt.',
        { code: uncertain.code },
        diagnostic || git.failureReason(applyResult, 'git apply ended unexpectedly')
      );
    } finally {
      targetLocks.delete(lockKey);
    }
  }

  return {
    prepareApply,
    applyApply,
    clearWindow,
    invalidateRun,
    invalidateWindowRun,
    _tickets: tickets,
    _locks: targetLocks
  };
}

module.exports = { createApplyService, patchInvolvedPaths };