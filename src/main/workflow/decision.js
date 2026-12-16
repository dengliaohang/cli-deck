const ACK_ORDER = ['REVIEW_SKIPPED', 'TEST_SKIPPED', 'REVIEW_INPUT_TRUNCATED'];

function emptyDecision(overrides = {}) {
  return {
    kind: 'blocked',
    reasons: [],
    skipped: [],
    requiredAcks: [],
    missing: [],
    ...overrides
  };
}

function stageIsAfter(stageIndex, lastIndex) {
  return stageIndex > lastIndex;
}

function evaluateDecision(run, context = {}) {
  const ext = run && run.extension;
  const application = ext && ext.application;

  if (application && application.state === 'writing') {
    return emptyDecision({
      kind: 'writing',
      reasons: ['APPLY_WRITING'],
      application
    });
  }
  if (application && application.state === 'uncertain') {
    return emptyDecision({
      kind: 'uncertain',
      reasons: ['APPLY_UNCERTAIN'],
      application
    });
  }
  if ((application && application.state === 'applied') || run?.appliedAt) {
    return emptyDecision({
      kind: 'applied',
      reasons: ['APPLIED'],
      application,
      appliedAt: run.appliedAt || application?.appliedAt || null,
      legacy: !ext || ext.schemaVersion !== 2
    });
  }

  const status = run.status;
  if (status === 'running') {
    return emptyDecision({
      kind: 'blocked',
      reasons: [run.stopRequested ? 'STOPPING' : 'RUNNING']
    });
  }
  if (status === 'failed') {
    return emptyDecision({
      kind: 'blocked',
      reasons: ['RUN_FAILED'],
      error: run.error || ''
    });
  }
  if (status === 'cancelled') {
    return emptyDecision({ kind: 'blocked', reasons: ['CANCELLED'] });
  }
  if (status === 'needs_review') {
    return emptyDecision({
      kind: 'blocked',
      reasons: ['NEEDS_REVIEW'],
      error: run.error || ''
    });
  }
  if (status !== 'completed') {
    return emptyDecision({ kind: 'blocked', reasons: ['UNKNOWN_STATUS'] });
  }

  // Legacy runs written before schemaVersion 2 (or unknown schema) never gain
  // write permission from derived UI state.
  if (!ext || ext.schemaVersion !== 2) {
    return emptyDecision({
      kind: 'blocked',
      reasons: ['HISTORY_UNAVAILABLE'],
      legacy: true
    });
  }

  if (run.isolation !== 'worktree' || !ext.source || !ext.source.root) {
    return emptyDecision({ kind: 'blocked', reasons: ['DIRECT_RUN'] });
  }

  const patch = ext.patch;
  if (!patch) {
    return emptyDecision({ kind: 'blocked', reasons: ['NO_PATCH'] });
  }
  if (context.patchStatus === 'missing') {
    return emptyDecision({ kind: 'blocked', reasons: ['PATCH_MISSING'], patch });
  }
  if (context.patchStatus === 'changed') {
    return emptyDecision({ kind: 'blocked', reasons: ['PATCH_CHANGED'], patch });
  }
  if (patch.complete !== true) {
    return emptyDecision({ kind: 'blocked', reasons: ['PATCH_INCOMPLETE'], patch });
  }
  if (!patch.sha256) {
    // Old or damaged records without a reliable patch hash can never be
    // treated as an applyable patch; show them as read-only history.
    return emptyDecision({ kind: 'blocked', reasons: ['HISTORY_UNAVAILABLE'], patch });
  }
  if (!Number.isFinite(Number(patch.bytes)) || Number(patch.bytes) <= 0) {
    return emptyDecision({ kind: 'blocked', reasons: ['NO_PATCH'], patch });
  }
  if (!patch.baseHead) {
    return emptyDecision({ kind: 'blocked', reasons: ['HISTORY_UNAVAILABLE'], patch });
  }

  const stages = Array.isArray(run.stages) ? run.stages : [];
  const checks = ext.checks && typeof ext.checks === 'object' ? ext.checks : {};
  const reviewRequired = checks.review !== 'skipped';
  const testRequired = checks.test !== 'skipped';

  let lastImplIndex = -1;
  stages.forEach((stage, index) => {
    if (stage && (stage.kind === 'implement' || stage.kind === 'fix')) {
      lastImplIndex = index;
    }
  });

  const missing = [];
  let finalReview = null;
  let finalTest = null;
  let reviewTruncated = false;

  if (reviewRequired) {
    for (let index = stages.length - 1; index >= 0; index -= 1) {
      const stage = stages[index];
      if (stage && stage.kind === 'review') {
        if (stageIsAfter(index, lastImplIndex)) {
          finalReview = stage;
        }
        break;
      }
    }
    if (!finalReview) {
      missing.push('review_missing');
    } else {
      const verdict = String(finalReview.verdict || '').toUpperCase();
      if (verdict !== 'PASS') {
        missing.push(verdict === 'FAIL' ? 'review_failed' : 'review_no_verdict');
      }
      if (!finalReview.checkedPatchHash || finalReview.checkedPatchHash !== patch.sha256) {
        missing.push('review_patch_mismatch');
      }
      if (finalReview.inputTruncated) {
        reviewTruncated = true;
      }
    }
  }

  if (testRequired) {
    for (let index = stages.length - 1; index >= 0; index -= 1) {
      const stage = stages[index];
      if (stage && stage.kind === 'test') {
        if (stageIsAfter(index, lastImplIndex)) {
          finalTest = stage;
        }
        break;
      }
    }
    if (!finalTest) {
      missing.push('test_missing');
    } else {
      const exitOk =
        finalTest.status === 'completed' &&
        finalTest.exitCode === 0 &&
        !finalTest.signal &&
        !finalTest.timedOut &&
        !finalTest.spawnError;
      if (!exitOk) {
        missing.push('test_failed');
      }
      if (!finalTest.checkedPatchHash || finalTest.checkedPatchHash !== patch.sha256) {
        missing.push('test_patch_mismatch');
      }
    }
  }

  if (missing.length > 0) {
    return emptyDecision({
      kind: 'blocked',
      reasons: ['CHECK_EVIDENCE_MISSING'],
      missing,
      patch
    });
  }

  const skipped = [];
  const requiredAcks = [];
  if (!reviewRequired) {
    skipped.push('review');
    requiredAcks.push('REVIEW_SKIPPED');
  }
  if (!testRequired) {
    skipped.push('test');
    requiredAcks.push('TEST_SKIPPED');
  }
  if (reviewRequired && reviewTruncated) {
    requiredAcks.push('REVIEW_INPUT_TRUNCATED');
  }
  requiredAcks.sort((a, b) => ACK_ORDER.indexOf(a) - ACK_ORDER.indexOf(b));

  if (requiredAcks.length > 0) {
    return emptyDecision({
      kind: 'manual',
      reasons: requiredAcks.slice(),
      skipped,
      requiredAcks,
      patch,
      review: finalReview ? { id: finalReview.id, verdict: finalReview.verdict, inputTruncated: Boolean(finalReview.inputTruncated) } : null,
      test: finalTest ? { id: finalTest.id, exitCode: finalTest.exitCode } : null
    });
  }

  return emptyDecision({
    kind: 'ready',
    reasons: ['READY'],
    skipped,
    requiredAcks: [],
    patch,
    review: finalReview ? { id: finalReview.id, verdict: finalReview.verdict, inputTruncated: Boolean(finalReview.inputTruncated) } : null,
    test: finalTest ? { id: finalTest.id, exitCode: finalTest.exitCode } : null
  });
}

function requiredAcksMatch(expected, acknowledged) {
  const expectedSet = Array.isArray(expected) ? expected : [];
  const given = Array.isArray(acknowledged) ? acknowledged.map(String) : [];
  if (new Set(given).size !== given.length) {
    return false;
  }
  if (given.length !== expectedSet.length) {
    return false;
  }
  const expectedSorted = [...expectedSet].sort();
  const givenSorted = [...given].sort();
  return expectedSorted.every((value, index) => value === givenSorted[index]);
}

function normalizeLoadDecision(run) {
  // Derived fields must never be trusted from disk.
  if (run && typeof run === 'object') {
    delete run.decision;
  }
  return run;
}

module.exports = {
  ACK_ORDER,
  evaluateDecision,
  requiredAcksMatch,
  normalizeLoadDecision
};