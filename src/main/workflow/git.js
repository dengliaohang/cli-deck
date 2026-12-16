const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  resolveCommand,
  spawnResolved,
  killProcessTree
} = require('../gateway/process');

const MAX_PATCH_BYTES = 20 * 1024 * 1024;
const MAX_GIT_OUTPUT_BYTES = 4 * 1024 * 1024;

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function realPath(target) {
  const resolved = path.resolve(String(target || ''));
  try {
    return fs.realpathSync.native ? fs.realpathSync.native(resolved) : fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function normalizeComparePath(target) {
  const resolved = path.resolve(String(target || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isPathInside(root, target) {
  const rel = path.relative(normalizeComparePath(root), normalizeComparePath(target));
  if (!rel) {
    return true;
  }
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function gitEnv(overrides) {
  return {
    ...process.env,
    LC_ALL: 'C',
    LANG: 'C',
    GIT_OPTIONAL_LOCKS: '0',
    ...(overrides || {})
  };
}

function runGit(args, options = {}) {
  const env = gitEnv(options.env);
  const resolved =
    options.resolved || resolveCommand('git', { env, platform: options.platform || process.platform });
  const timeoutMs = Number(options.timeoutMs) || 30000;
  const maxBytes = Number(options.maxBytes) || MAX_GIT_OUTPUT_BYTES;
  const maxStderr = Number(options.maxStderr) || 1024 * 1024;

  return new Promise((resolve) => {
    if (!resolved?.found) {
      resolve({
        ok: false,
        exitCode: null,
        signal: null,
        stdout: Buffer.alloc(0),
        stderr: Buffer.alloc(0),
        truncated: false,
        timedOut: false,
        spawnError: 'git is not available on PATH'
      });
      return;
    }

    let child;
    try {
      child = spawnResolved(resolved, args, {
        cwd: options.cwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        platform: options.platform
      });
    } catch (error) {
      resolve({
        ok: false,
        exitCode: null,
        signal: null,
        stdout: Buffer.alloc(0),
        stderr: Buffer.alloc(0),
        truncated: false,
        timedOut: false,
        spawnError: error.message
      });
      return;
    }

    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;
    let spawnError = '';

    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (stdoutBytes + buffer.length > maxBytes) {
        const allowed = Math.max(0, maxBytes - stdoutBytes);
        if (allowed > 0) {
          stdoutChunks.push(buffer.subarray(0, allowed));
          stdoutBytes += allowed;
        }
        truncated = true;
        return;
      }
      stdoutChunks.push(buffer);
      stdoutBytes += buffer.length;
    });

    child.stderr?.on('data', (chunk) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (stderrBytes < maxStderr) {
        const slice = buffer.subarray(0, Math.max(0, maxStderr - stderrBytes));
        stderrChunks.push(slice);
        stderrBytes += slice.length;
      }
    });

    child.on('error', (error) => {
      spawnError = error.message;
      finish({
        ok: false,
        exitCode: null,
        signal: null,
        stdout: Buffer.concat(stdoutChunks),
        stderr: Buffer.concat(stderrChunks),
        truncated,
        timedOut,
        spawnError
      });
    });

    child.on('close', (exitCode, signal) => {
      // Wait for streams to flush by relying on 'close'. On Windows the stdin
      // error can fire after the child closes; ignore it.
      finish({
        ok: !spawnError && !timedOut && exitCode === 0 && !signal,
        exitCode,
        signal: signal || null,
        stdout: Buffer.concat(stdoutChunks),
        stderr: Buffer.concat(stderrChunks),
        truncated,
        timedOut,
        spawnError: timedOut ? `git timed out after ${timeoutMs}ms` : spawnError
      });
    });

    child.stdin?.on('error', () => {
      // ignore broken pipe when git exits early
    });

    try {
      if (options.input !== undefined && options.input !== null) {
        child.stdin.end(Buffer.isBuffer(options.input) ? options.input : Buffer.from(String(options.input), 'utf8'));
      } else {
        child.stdin.end();
      }
    } catch {
      // handled by child error
    }
  });
}

function stdoutText(result) {
  return result.stdout ? result.stdout.toString('utf8') : '';
}

function stderrText(result) {
  return result.stderr ? result.stderr.toString('utf8') : '';
}

function combinedDiagnostic(result) {
  return [stderrText(result), stdoutText(result), result.spawnError || '']
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n');
}

function failureReason(result, fallback) {
  if (result.timedOut) {
    return result.spawnError || 'Git command timed out.';
  }
  if (result.spawnError) {
    return result.spawnError;
  }
  const detail = combinedDiagnostic(result);
  if (detail) {
    return detail;
  }
  return result.signal ? `Git command ended with signal ${result.signal}.` : fallback;
}

function readonlyArgs(cwd, rest) {
  return ['--no-optional-locks', '-C', cwd, ...rest];
}

async function probeWorkspace(cwdInput) {
  const raw = String(cwdInput || '').trim();
  if (!raw) {
    return { ok: false, error: { code: 'CWD_REQUIRED', message: 'Project directory is required.' } };
  }
  const requested = path.resolve(raw);
  let stat;
  try {
    stat = fs.statSync(requested);
  } catch {
    return {
      ok: false,
      error: { code: 'CWD_UNAVAILABLE', message: 'Project directory does not exist.', params: { cwd: requested } }
    };
  }
  if (!stat.isDirectory()) {
    return {
      ok: false,
      error: { code: 'CWD_UNAVAILABLE', message: 'Project directory does not exist.', params: { cwd: requested } }
    };
  }
  const canonicalCwd = realPath(requested);
  const base = {
    requestedCwd: requested,
    canonicalCwd,
    isGit: false,
    root: null,
    relativeCwd: '',
    ref: null,
    head: null,
    shortHead: null,
    dirty: null,
    changedCount: 0,
    directAvailable: true,
    worktreeAvailable: false,
    reason: null
  };

  const gitResolved = resolveCommand('git', { env: process.env });
  if (!gitResolved.found) {
    return {
      ok: true,
      data: {
        ...base,
        reason: { code: 'GIT_PROBE_FAILED', detail: 'git is not available on PATH' }
      }
    };
  }

  const rootResult = await runGit(readonlyArgs(canonicalCwd, ['rev-parse', '--show-toplevel']), {
    timeoutMs: 10000
  });
  if (rootResult.spawnError || rootResult.timedOut) {
    return {
      ok: true,
      data: {
        ...base,
        reason: { code: 'GIT_PROBE_FAILED', detail: failureReason(rootResult, 'git probe failed') }
      }
    };
  }
  if (!rootResult.ok) {
    const diagnostic = combinedDiagnostic(rootResult);
    if (/not a git repository/i.test(diagnostic)) {
      return { ok: true, data: { ...base, reason: { code: 'NOT_GIT' } } };
    }
    return {
      ok: true,
      data: {
        ...base,
        reason: { code: 'GIT_PROBE_FAILED', detail: diagnostic || 'git rev-parse failed' }
      }
    };
  }

  const rawRoot = stdoutText(rootResult).trim().split(/\r?\n/)[0];
  if (!rawRoot) {
    return { ok: true, data: { ...base, reason: { code: 'GIT_PROBE_FAILED', detail: 'empty repository root' } } };
  }
  const rootReal = realPath(rawRoot);
  if (!isPathInside(rootReal, canonicalCwd)) {
    return {
      ok: true,
      data: {
        ...base,
        isGit: true,
        root: rootReal,
        reason: { code: 'CWD_UNAVAILABLE', detail: 'Resolved directory is outside the repository root.' }
      }
    };
  }
  const relativeRaw = path.relative(rootReal, canonicalCwd);
  const relativeCwd = relativeRaw ? relativeRaw.split(path.sep).join('/') : '';

  const headResult = await runGit(readonlyArgs(rootReal, ['rev-parse', '--verify', 'HEAD^{commit}']), {
    timeoutMs: 10000
  });
  if (headResult.spawnError || headResult.timedOut) {
    return {
      ok: true,
      data: {
        ...base,
        isGit: true,
        root: rootReal,
        relativeCwd,
        reason: { code: 'GIT_PROBE_FAILED', detail: failureReason(headResult, 'git probe failed') }
      }
    };
  }
  if (!headResult.ok) {
    return {
      ok: true,
      data: {
        ...base,
        isGit: true,
        root: rootReal,
        relativeCwd,
        reason: { code: 'NO_HEAD' }
      }
    };
  }
  const head = stdoutText(headResult).trim().split(/\r?\n/)[0];
  let ref = null;
  const refResult = await runGit(readonlyArgs(rootReal, ['symbolic-ref', '--short', '-q', 'HEAD']), {
    timeoutMs: 10000
  });
  if (refResult.spawnError || refResult.timedOut) {
    return {
      ok: true,
      data: {
        ...base,
        isGit: true,
        root: rootReal,
        relativeCwd,
        head,
        shortHead: head.slice(0, 7),
        reason: { code: 'GIT_PROBE_FAILED', detail: failureReason(refResult, 'git probe failed') }
      }
    };
  }
  if (refResult.ok) {
    ref = stdoutText(refResult).trim() || null;
  }

  const statusResult = await runGit(
    readonlyArgs(rootReal, ['status', '--porcelain=v1', '--untracked-files=normal']),
    { timeoutMs: 15000 }
  );
  if (statusResult.spawnError || statusResult.timedOut || !statusResult.ok) {
    return {
      ok: true,
      data: {
        ...base,
        isGit: true,
        root: rootReal,
        relativeCwd,
        head,
        shortHead: head.slice(0, 7),
        ref,
        reason: { code: 'GIT_PROBE_FAILED', detail: failureReason(statusResult, 'git status failed') }
      }
    };
  }
  const statusLines = stdoutText(statusResult)
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean);

  return {
    ok: true,
    data: {
      ...base,
      isGit: true,
      root: rootReal,
      relativeCwd,
      ref,
      head,
      shortHead: head.slice(0, 7),
      dirty: statusLines.length > 0,
      changedCount: statusLines.length,
      worktreeAvailable: true,
      reason: null
    }
  };
}

async function isGitRepo(cwd) {
  const result = await probeWorkspace(cwd);
  return Boolean(result.ok && result.data.isGit && result.data.worktreeAvailable);
}

async function getRepoRoot(cwd) {
  const result = await probeWorkspace(cwd);
  if (!result.ok || !result.data.isGit || !result.data.root) {
    throw new Error((result.error && result.error.message) || 'Unable to resolve git repository root.');
  }
  return result.data.root;
}

async function hasHead(repoRoot) {
  const result = await probeWorkspace(repoRoot);
  return Boolean(result.ok && result.data.head);
}

async function createWorktree(repoRoot, worktreePath, branch, commit) {
  if (fs.existsSync(worktreePath)) {
    const error = new Error(`Worktree path already exists: ${worktreePath}`);
    error.code = 'ISOLATION_FAILED';
    throw error;
  }
  fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
  const result = await runGit(
    ['-C', repoRoot, 'worktree', 'add', '-b', branch, worktreePath, commit || 'HEAD'],
    { timeoutMs: 60000 }
  );
  if (!result.ok) {
    const error = new Error(failureReason(result, 'git worktree add failed'));
    error.code = 'ISOLATION_FAILED';
    error.detail = combinedDiagnostic(result);
    throw error;
  }
  return worktreePath;
}

async function verifyWorktree({ repoRoot, worktreePath, branch, head, relativeCwd }) {
  const realRoot = realPath(repoRoot);
  if (!fs.existsSync(worktreePath)) {
    return {
      ok: false,
      error: { code: 'ISOLATION_FAILED', detail: 'Worktree directory was not created.' }
    };
  }
  let realWorktree;
  try {
    realWorktree = realPath(worktreePath);
  } catch {
    return { ok: false, error: { code: 'ISOLATION_FAILED', detail: 'Worktree path is unavailable.' } };
  }
  if (normalizeComparePath(realWorktree) === normalizeComparePath(realRoot)) {
    return { ok: false, error: { code: 'ISOLATION_FAILED', detail: 'Worktree resolves to the original repository.' } };
  }
  const topResult = await runGit(readonlyArgs(realWorktree, ['rev-parse', '--show-toplevel']), {
    timeoutMs: 15000
  });
  if (!topResult.ok) {
    return {
      ok: false,
      error: { code: 'ISOLATION_FAILED', detail: failureReason(topResult, 'Unable to verify worktree root.') }
    };
  }
  const realTop = realPath(stdoutText(topResult).trim().split(/\r?\n/)[0]);
  if (normalizeComparePath(realTop) !== normalizeComparePath(realWorktree)) {
    return {
      ok: false,
      error: { code: 'ISOLATION_FAILED', detail: 'Worktree root does not match the created path.' }
    };
  }
  const headResult = await runGit(readonlyArgs(realWorktree, ['rev-parse', '--verify', 'HEAD^{commit}']), {
    timeoutMs: 15000
  });
  if (!headResult.ok || stdoutText(headResult).trim() !== head) {
    return {
      ok: false,
      error: { code: 'ISOLATION_FAILED', detail: 'Worktree HEAD does not match the confirmed commit.' }
    };
  }
  if (branch) {
    const branchResult = await runGit(readonlyArgs(realWorktree, ['symbolic-ref', '--short', '-q', 'HEAD']), {
      timeoutMs: 10000
    });
    if (!branchResult.ok || stdoutText(branchResult).trim() !== branch) {
      return {
        ok: false,
        error: { code: 'ISOLATION_FAILED', detail: 'Worktree branch does not match the created branch.' }
      };
    }
  }
  let workspaceDir = realWorktree;
  if (relativeCwd) {
    const segments = relativeCwd.split('/').filter(Boolean);
    if (segments.some((segment) => segment === '..' || segment === '.')) {
      return { ok: false, error: { code: 'ISOLATION_FAILED', detail: 'Relative directory is invalid.' } };
    }
    const candidate = path.join(realWorktree, ...segments);
    let candidateStat;
    try {
      candidateStat = fs.statSync(candidate);
    } catch {
      return {
        ok: false,
        error: {
          code: 'ISOLATION_FAILED',
          detail: `Subdirectory "${relativeCwd}" does not exist in the new worktree.`
        }
      };
    }
    if (!candidateStat.isDirectory()) {
      return {
        ok: false,
        error: { code: 'ISOLATION_FAILED', detail: `Subdirectory "${relativeCwd}" is not a directory in the new worktree.` }
      };
    }
    const realSub = realPath(candidate);
    if (!isPathInside(realWorktree, realSub)) {
      return {
        ok: false,
        error: { code: 'ISOLATION_FAILED', detail: 'Subdirectory resolves outside the worktree.' }
      };
    }
    workspaceDir = realSub;
  }
  return { ok: true, workspaceDir: realWorktree, executionDir: workspaceDir };
}

function parseNameStatusZ(buffer) {
  const parts = buffer.toString('utf8').split('\0');
  const items = [];
  let index = 0;
  while (index < parts.length) {
    const status = parts[index];
    if (!status) {
      index += 1;
      continue;
    }
    index += 1;
    const code = status[0];
    if (code === 'R' || code === 'C') {
      const oldPath = parts[index] || '';
      const newPath = parts[index + 1] || '';
      index += 2;
      items.push({ status, code, oldPath, newPath });
    } else {
      const filePath = parts[index] || '';
      index += 1;
      items.push({ status, code, oldPath: code === 'A' ? '' : filePath, newPath: code === 'D' ? '' : filePath });
    }
  }
  return items;
}

async function listDiffPaths(workdir, baseHead) {
  const result = await runGit(
    ['--literal-pathspecs', '-C', workdir, '-c', 'core.quotePath=false', 'diff', '--name-status', '-z', '--find-renames', baseHead || 'HEAD'],
    { timeoutMs: 30000, maxBytes: 4 * 1024 * 1024 }
  );
  if (!result.ok) {
    return {
      ok: false,
      error: {
        code: 'DIFF_CAPTURE_FAILED',
        detail: failureReason(result, 'git diff --name-status failed')
      }
    };
  }
  return { ok: true, paths: parseNameStatusZ(result.stdout) };
}

function computePatchStats(text, paths) {
  const lines = String(text || '').split(/\r?\n/);
  let adds = 0;
  let dels = 0;
  let inHunk = false;
  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      inHunk = false;
      continue;
    }
    if (line.startsWith('@@')) {
      inHunk = true;
      continue;
    }
    if (line.startsWith('GIT binary patch') || line.startsWith('Binary files ')) {
      inHunk = false;
      continue;
    }
    if (!inHunk) {
      continue;
    }
    if (line.startsWith('+')) {
      adds += 1;
    } else if (line.startsWith('-')) {
      dels += 1;
    }
  }
  return { files: Array.isArray(paths) ? paths.length : 0, adds, dels };
}

function makePatchMeta(result, paths, baseHead, direct) {
  const text = result.stdout.toString('utf8');
  const stats = computePatchStats(text, paths);
  return {
    sha256: sha256Buffer(result.stdout),
    bytes: result.stdout.length,
    size: result.stdout.length,
    complete: !result.truncated && !result.timedOut && !result.spawnError && result.ok,
    baseHead,
    paths,
    stats,
    direct: Boolean(direct)
  };
}

async function captureDiff(workdir, options = {}) {
  const headResult = await runGit(readonlyArgs(workdir, ['rev-parse', '--verify', 'HEAD']), { timeoutMs: 15000 });
  if (!headResult.ok) {
    return {
      ok: false,
      code: 'DIFF_CAPTURE_FAILED',
      error: 'Repository has no commits yet.',
      diff: '',
      stat: ''
    };
  }
  const head = stdoutText(headResult).trim().split(/\r?\n/)[0];

  // Intent-to-add is only ever used inside a CLI Deck-created worktree.
  if (options.allowIntentAdd !== false) {
    const intent = await runGit(['-C', workdir, 'add', '-A', '-N'], { timeoutMs: 30000 });
    if (!intent.ok) {
      return {
        ok: false,
        code: 'DIFF_CAPTURE_FAILED',
        error: failureReason(intent, 'git add -A -N failed'),
        diff: '',
        stat: ''
      };
    }
  }

  const pathsResult = await listDiffPaths(workdir, head);
  if (!pathsResult.ok) {
    return { ok: false, code: pathsResult.error.code, error: pathsResult.error.detail, diff: '', stat: '' };
  }
  const paths = pathsResult.paths;

  const diffResult = await runGit(
    [
      '--literal-pathspecs',
      '-C',
      workdir,
      '-c',
      'core.quotePath=false',
      'diff',
      '--binary',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--find-renames',
      head
    ],
    { maxBytes: MAX_PATCH_BYTES + 1, timeoutMs: 60000 }
  );
  if (!diffResult.ok || diffResult.truncated) {
    const incomplete = diffResult.truncated;
    return {
      ok: false,
      code: incomplete ? 'PATCH_INCOMPLETE' : 'DIFF_CAPTURE_FAILED',
      error: incomplete
        ? `Diff exceeds the ${MAX_PATCH_BYTES} byte capture limit.`
        : failureReason(diffResult, 'git diff failed'),
      diff: '',
      stat: ''
    };
  }

  const meta = makePatchMeta(diffResult, paths, head, Boolean(options.direct));
  const diffStat = `${paths.length} file${paths.length === 1 ? '' : 's'} changed, +${meta.stats.adds} -${meta.stats.dels}`;
  return {
    ok: true,
    head,
    diff: diffResult.stdout.toString('utf8'),
    buffer: diffResult.stdout,
    sha256: meta.sha256,
    bytes: meta.bytes,
    complete: meta.complete,
    baseHead: head,
    paths: meta.paths,
    stats: meta.stats,
    diffStat,
    stat: diffStat,
    error: ''
  };
}

async function captureDirectReference(workdir) {
  const headResult = await runGit(readonlyArgs(workdir, ['rev-parse', '--verify', 'HEAD']), { timeoutMs: 15000 });
  if (!headResult.ok) {
    return { ok: true, hasDiff: false, diff: '', stat: '', error: '' };
  }
  const head = stdoutText(headResult).trim().split(/\r?\n/)[0];
  const pathsResult = await runGit(
    ['--literal-pathspecs', '-C', workdir, '-c', 'core.quotePath=false', 'diff', '--name-status', '-z', '--find-renames', head],
    { timeoutMs: 30000 }
  );
  if (!pathsResult.ok) {
    return { ok: false, code: 'DIFF_CAPTURE_FAILED', error: failureReason(pathsResult, 'git diff failed'), diff: '', stat: '' };
  }
  const paths = parseNameStatusZ(pathsResult.stdout);
  const diffResult = await runGit(
    [
      '--literal-pathspecs',
      '-C',
      workdir,
      '-c',
      'core.quotePath=false',
      'diff',
      '--binary',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--find-renames',
      head
    ],
    { maxBytes: MAX_PATCH_BYTES + 1, timeoutMs: 60000 }
  );
  if (!diffResult.ok || diffResult.truncated) {
    return {
      ok: false,
      code: diffResult.truncated ? 'PATCH_INCOMPLETE' : 'DIFF_CAPTURE_FAILED',
      error: failureReason(diffResult, 'git diff failed'),
      diff: '',
      stat: ''
    };
  }
  const meta = makePatchMeta(diffResult, paths, head, true);
  return {
    ok: true,
    hasDiff: diffResult.stdout.length > 0,
    diff: diffResult.stdout.toString('utf8'),
    buffer: diffResult.stdout,
    sha256: meta.sha256,
    bytes: meta.bytes,
    baseHead: head,
    paths: meta.paths,
    stats: meta.stats,
    diffStat: `${paths.length} file${paths.length === 1 ? '' : 's'} changed, +${meta.stats.adds} -${meta.stats.dels}`,
    stat: `${paths.length} file${paths.length === 1 ? '' : 's'} changed, +${meta.stats.adds} -${meta.stats.dels}`,
    error: ''
  };
}

function patchPathsForSpec(patchPaths) {
  const list = [];
  for (const item of patchPaths || []) {
    for (const candidate of [item.oldPath, item.newPath]) {
      if (candidate && !list.includes(candidate)) {
        list.push(candidate);
      }
    }
  }
  return list;
}

async function verifyWorktreePatch(workdir, expectedHead, patchPaths, expectedSha256) {
  const headResult = await runGit(readonlyArgs(workdir, ['rev-parse', '--verify', 'HEAD^{commit}']), {
    timeoutMs: 15000
  });
  if (!headResult.ok) {
    return {
      ok: false,
      match: false,
      reason: 'HEAD_UNREADABLE',
      detail: failureReason(headResult, 'Unable to read worktree HEAD.')
    };
  }
  const head = stdoutText(headResult).trim().split(/\r?\n/)[0];
  if (expectedHead && head !== expectedHead) {
    return { ok: true, match: false, reason: 'HEAD_CHANGED', actualHead: head, expectedHead };
  }
  const specs = patchPathsForSpec(patchPaths);
  if (specs.length === 0) {
    // No files were part of the reviewed patch; unrelated files created by
    // tests or tools are not part of the applyable batch.
    return {
      ok: true,
      match: true,
      reason: '',
      actualHash: expectedSha256,
      expectedHash: expectedSha256,
      actualHead: head
    };
  }
  const args = [
    '--literal-pathspecs',
    '-C',
    workdir,
    '-c',
    'core.quotePath=false',
    'diff',
    '--binary',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--find-renames',
    head,
    '--',
    ...specs
  ];
  const diffResult = await runGit(args, { maxBytes: MAX_PATCH_BYTES + 1, timeoutMs: 60000 });
  if (!diffResult.ok || diffResult.truncated) {
    return {
      ok: false,
      match: false,
      reason: diffResult.truncated ? 'PATCH_TOO_LARGE' : 'DIFF_FAILED',
      detail: failureReason(diffResult, 'Unable to re-check worktree diff.')
    };
  }
  const actual = sha256Buffer(diffResult.stdout);
  return {
    ok: true,
    match: actual === expectedSha256,
    reason: actual === expectedSha256 ? '' : 'DIFF_CHANGED',
    actualHash: actual,
    expectedHash: expectedSha256,
    actualHead: head
  };
}

function safeRepoRelativePaths(repoRoot, paths) {
  const seen = new Set();
  const result = [];
  for (const raw of paths || []) {
    const value = String(raw || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!value) {
      continue;
    }
    const segments = value.split('/');
    if (segments.some((segment) => segment === '..' || segment === '.' || segment === '')) {
      continue;
    }
    if (path.isAbsolute(value) || /^[A-Za-z]:/.test(value)) {
      continue;
    }
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result.sort();
}

function hashPathEntry(repoRoot, relativePath) {
  const absolute = path.join(repoRoot, ...relativePath.split('/'));
  let stat;
  try {
    stat = fs.lstatSync(absolute);
  } catch {
    return { path: relativePath, exists: false };
  }
  if (stat.isSymbolicLink()) {
    let link = '';
    try {
      link = fs.readlinkSync(absolute);
    } catch {
      link = '';
    }
    return { path: relativePath, exists: true, type: 'symlink', link };
  }
  if (stat.isDirectory()) {
    return { path: relativePath, exists: true, type: 'directory' };
  }
  if (!stat.isFile()) {
    return { path: relativePath, exists: true, type: 'other', mode: stat.mode };
  }
  let content;
  try {
    content = fs.readFileSync(absolute);
  } catch {
    return { path: relativePath, exists: true, type: 'unreadable', size: stat.size, mode: stat.mode };
  }
  return {
    path: relativePath,
    exists: true,
    type: 'file',
    size: stat.size,
    mode: stat.mode & 0o777,
    sha256: sha256Buffer(content)
  };
}

async function getDirtySummary(repoRoot) {
  const statusResult = await runGit(
    readonlyArgs(repoRoot, ['status', '--porcelain=v1', '-z', '--untracked-files=normal']),
    { timeoutMs: 15000 }
  );
  if (!statusResult.ok) {
    return { ok: false, dirty: null, count: 0, stagedCount: 0, unstagedCount: 0, untrackedCount: 0, sample: [] };
  }
  const parts = statusResult.stdout.toString('utf8').split('\0').filter(Boolean);
  let staged = 0;
  let unstaged = 0;
  let untracked = 0;
  const sample = [];
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (entry.length < 4) {
      continue;
    }
    const x = entry[0];
    const y = entry[1];
    let filePath = entry.slice(3);
    if (x === 'R' || x === 'C') {
      // Rename/copy entries are followed by the original path.
      if (i + 1 < parts.length) {
        i += 1;
      }
    }
    if (x === '?' && y === '?') {
      untracked += 1;
    } else {
      if (x !== ' ') {
        staged += 1;
      }
      if (y !== ' ') {
        unstaged += 1;
      }
    }
    if (sample.length < 6) {
      sample.push(`${x}${y} ${filePath}`);
    }
  }
  return {
    ok: true,
    dirty: parts.length > 0,
    count: parts.length,
    stagedCount: staged,
    unstagedCount: unstaged,
    untrackedCount: untracked,
    sample
  };
}

async function targetSnapshot(repoRoot, paths) {
  const rootReal = realPath(repoRoot);
  let stat;
  try {
    stat = fs.statSync(rootReal);
  } catch {
    return { ok: false, error: { code: 'CWD_UNAVAILABLE', detail: 'Target repository directory is unavailable.' } };
  }
  if (!stat.isDirectory()) {
    return { ok: false, error: { code: 'CWD_UNAVAILABLE', detail: 'Target repository is not a directory.' } };
  }
  const headResult = await runGit(readonlyArgs(rootReal, ['rev-parse', '--verify', 'HEAD^{commit}']), {
    timeoutMs: 15000
  });
  if (!headResult.ok) {
    return {
      ok: false,
      error: { code: 'NO_HEAD', detail: failureReason(headResult, 'Target repository has no HEAD.') }
    };
  }
  const head = stdoutText(headResult).trim().split(/\r?\n/)[0];
  let ref = null;
  const refResult = await runGit(readonlyArgs(rootReal, ['symbolic-ref', '--short', '-q', 'HEAD']), {
    timeoutMs: 10000
  });
  if (refResult.ok) {
    ref = stdoutText(refResult).trim() || null;
  } else if (refResult.spawnError || refResult.timedOut) {
    return {
      ok: false,
      error: { code: 'GIT_PROBE_FAILED', detail: failureReason(refResult, 'Unable to read target branch.') }
    };
  }
  const safePaths = safeRepoRelativePaths(rootReal, paths);
  const entries = safePaths.map((relativePath) => hashPathEntry(rootReal, relativePath));

  let indexDigest = '';
  if (safePaths.length > 0) {
    const indexResult = await runGit(
      ['--literal-pathspecs', '-C', rootReal, 'ls-files', '-s', '-z', '--', ...safePaths],
      { timeoutMs: 15000, maxBytes: 4 * 1024 * 1024 }
    );
    if (!indexResult.ok) {
      return {
        ok: false,
        error: { code: 'GIT_PROBE_FAILED', detail: failureReason(indexResult, 'Unable to read target index entries.') }
      };
    }
    indexDigest = sha256Buffer(indexResult.stdout);
  }
  return {
    ok: true,
    snapshot: {
      root: rootReal,
      head,
      shortHead: head.slice(0, 7),
      ref,
      entries,
      indexDigest
    }
  };
}

function snapshotsEqual(a, b) {
  if (!a || !b) {
    return false;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

async function applyCheckBytes(repoRoot, patchBuffer) {
  return runGit(['-C', repoRoot, 'apply', '--check', '--whitespace=nowarn', '-'], {
    input: patchBuffer,
    timeoutMs: 30000,
    maxBytes: 2 * 1024 * 1024
  });
}

async function applyBytes(repoRoot, patchBuffer) {
  return runGit(['-C', repoRoot, 'apply', '--whitespace=nowarn', '-'], {
    input: patchBuffer,
    timeoutMs: 60000,
    maxBytes: 2 * 1024 * 1024
  });
}

function parseConflictFiles(diagnostic) {
  const found = [];
  const add = (value) => {
    const cleaned = String(value || '').trim().replace(/^['"]|['"]$/g, '');
    if (cleaned && !found.includes(cleaned)) {
      found.push(cleaned);
    }
  };
  for (const line of String(diagnostic || '').split(/\r?\n/)) {
    let match = line.match(/^error: patch failed: (.+?):\d+$/);
    if (match) {
      add(match[1]);
      continue;
    }
    match = line.match(/^error: (.+?): patch does not apply$/);
    if (match) {
      add(match[1]);
      continue;
    }
    match = line.match(/^error: cannot apply binary patch to '(.+?)'/);
    if (match) {
      add(match[1]);
      continue;
    }
    match = line.match(/^error: (.+?): (?:No such file or directory|already exists|does not exist)/);
    if (match) {
      add(match[1]);
    }
  }
  return found;
}

// Compatibility wrappers for older callers/tests.
async function applyPatch(repoRoot, patchPath) {
  if (!fs.existsSync(patchPath)) {
    throw new Error('Patch file does not exist.');
  }
  const buffer = fs.readFileSync(patchPath);
  const check = await applyCheckBytes(repoRoot, buffer);
  if (!check.ok) {
    throw new Error(failureReason(check, 'Patch does not apply cleanly'));
  }
  const applied = await applyBytes(repoRoot, buffer);
  if (!applied.ok) {
    throw new Error(failureReason(applied, 'git apply failed'));
  }
  return true;
}

module.exports = {
  MAX_PATCH_BYTES,
  sha256Buffer,
  realPath,
  isPathInside,
  runGit,
  stdoutText,
  stderrText,
  combinedDiagnostic,
  failureReason,
  probeWorkspace,
  isGitRepo,
  getRepoRoot,
  hasHead,
  createWorktree,
  verifyWorktree,
  captureDiff,
  captureDirectReference,
  listDiffPaths,
  parseNameStatusZ,
  verifyWorktreePatch,
  patchPathsForSpec,
  targetSnapshot,
  snapshotsEqual,
  getDirtySummary,
  applyCheckBytes,
  applyBytes,
  applyPatch,
  parseConflictFiles,
  computePatchStats,
  safeRepoRelativePaths
};