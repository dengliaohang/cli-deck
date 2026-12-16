const fs = require('node:fs');
const path = require('node:path');

class WorkflowStore {
  constructor({ userDataDir }) {
    this.baseDir = path.join(userDataDir, 'workflows');
    this.runsDir = path.join(this.baseDir, 'runs');
    this.worktreesDir = path.join(this.baseDir, 'worktrees');
  }

  ensureBaseDirs() {
    fs.mkdirSync(this.runsDir, { recursive: true });
    fs.mkdirSync(this.worktreesDir, { recursive: true });
  }

  runDir(runId) {
    return path.join(this.runsDir, String(runId));
  }

  ensureRunDir(runId) {
    fs.mkdirSync(this.runDir(runId), { recursive: true });
  }

  save(run) {
    this.ensureRunDir(run.id);
    const target = path.join(this.runDir(run.id), 'run.json');
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(run, null, 2), 'utf8');
    try {
      fs.renameSync(tmp, target);
    } catch {
      try {
        fs.rmSync(target, { force: true });
        fs.renameSync(tmp, target);
      } catch {
        fs.copyFileSync(tmp, target);
        fs.rmSync(tmp, { force: true });
      }
    }
  }

  loadAll() {
    if (!fs.existsSync(this.runsDir)) {
      return [];
    }
    const runs = [];
    let entries = [];
    try {
      entries = fs.readdirSync(this.runsDir, { withFileTypes: true });
    } catch {
      return [];
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const file = path.join(this.runsDir, entry.name, 'run.json');
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (parsed && parsed.id) {
          runs.push(parsed);
        }
      } catch {
        // ignore corrupt saved run
      }
    }
    runs.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
    return runs;
  }

  writeArtifact(runId, name, content) {
    const safeName = path.basename(String(name || 'artifact.txt'));
    this.ensureRunDir(runId);
    const filePath = path.join(this.runDir(runId), safeName);
    fs.writeFileSync(filePath, String(content ?? ''), 'utf8');
    return filePath;
  }

  readArtifact(runId, name) {
    const safeName = path.basename(String(name || ''));
    if (!safeName) {
      return '';
    }
    const filePath = path.join(this.runDir(runId), safeName);
    try {
      return fs.readFileSync(filePath, 'utf8');
    } catch {
      return '';
    }
  }

  artifactPath(runId, name) {
    const safeName = path.basename(String(name || ''));
    return path.join(this.runDir(runId), safeName);
  }
}

module.exports = { WorkflowStore };