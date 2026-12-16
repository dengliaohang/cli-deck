const fs = require('node:fs');
const path = require('node:path');
const { captureCommand } = require('../gateway/process');

async function git(args, options = {}) {
  return captureCommand('git', args, {
    cwd: options.cwd,
    env: options.env,
    timeoutMs: options.timeoutMs || 30000,
    maxBytes: options.maxBytes || 20 * 1024 * 1024
  });
}

async function isGitRepo(cwd) {
  const result = await git(['-C', cwd, 'rev-parse', '--is-inside-work-tree']);
  return result.ok && result.stdout.trim() === 'true';
}

async function getRepoRoot(cwd) {
  const result = await git(['-C', cwd, 'rev-parse', '--show-toplevel']);
  if (!result.ok) {
    throw new Error(result.error || 'Unable to resolve git repository root.');
  }
  return result.stdout.trim().replace(/\//g, path.sep);
}

async function hasHead(repoRoot) {
  const result = await git(['-C', repoRoot, 'rev-parse', '--verify', 'HEAD']);
  return result.ok;
}

async function createWorktree(repoRoot, worktreePath, branch) {
  if (fs.existsSync(worktreePath)) {
    throw new Error(`Worktree path already exists: ${worktreePath}`);
  }
  fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
  const result = await git(
    ['-C', repoRoot, 'worktree', 'add', '-b', branch, worktreePath, 'HEAD'],
    { timeoutMs: 60000 }
  );
  if (!result.ok) {
    throw new Error((result.stderr || result.stdout || result.error || 'git worktree add failed').trim());
  }
  return worktreePath;
}

async function captureDiff(workdir) {
  const head = await git(['-C', workdir, 'rev-parse', '--verify', 'HEAD']);
  if (!head.ok) {
    return { ok: false, diff: '', stat: '', error: 'Repository has no commits yet.' };
  }
  const intent = await git(['-C', workdir, 'add', '-A', '-N']);
  if (!intent.ok) {
    return {
      ok: false,
      diff: '',
      stat: '',
      error: (intent.stderr || intent.error || 'git add -N failed').trim()
    };
  }
  const diffResult = await git(['-C', workdir, 'diff', '--no-color', '--no-ext-diff', 'HEAD'], {
    maxBytes: 20 * 1024 * 1024
  });
  if (!diffResult.ok) {
    return {
      ok: false,
      diff: '',
      stat: '',
      error: (diffResult.stderr || diffResult.error || 'git diff failed').trim()
    };
  }
  const statResult = await git(['-C', workdir, 'diff', '--stat', 'HEAD']);
  return {
    ok: true,
    diff: diffResult.stdout,
    stat: statResult.ok ? statResult.stdout.trim() : '',
    error: ''
  };
}

async function applyPatch(repoRoot, patchPath) {
  if (!fs.existsSync(patchPath)) {
    throw new Error('Patch file does not exist.');
  }
  const check = await git(['-C', repoRoot, 'apply', '--check', patchPath]);
  if (!check.ok) {
    throw new Error(
      (check.stderr || check.stdout || check.error || 'Patch does not apply cleanly').trim()
    );
  }
  const apply = await git(['-C', repoRoot, 'apply', '--whitespace=nowarn', patchPath]);
  if (!apply.ok) {
    throw new Error(
      (apply.stderr || apply.stdout || apply.error || 'git apply failed').trim()
    );
  }
  return true;
}

module.exports = {
  isGitRepo,
  getRepoRoot,
  hasHead,
  createWorktree,
  captureDiff,
  applyPatch
};