const fs = require('node:fs');
const path = require('node:path');

function atomicReplace(target, data) {
  const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, data);
  try {
    fs.renameSync(tmp, target);
  } catch (firstError) {
    try {
      fs.rmSync(target, { force: true });
      fs.renameSync(tmp, target);
    } catch (secondError) {
      try {
        fs.copyFileSync(tmp, target);
        fs.rmSync(tmp, { force: true });
      } catch (thirdError) {
        try {
          fs.rmSync(tmp, { force: true });
        } catch {
          // ignore cleanup failure
        }
        throw thirdError || secondError || firstError;
      }
    }
  }
}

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

  // Strict save: throws on any persistence failure. Used for write intents and
  // application results where silent degradation is not acceptable.
  saveStrict(run) {
    this.ensureRunDir(run.id);
    const target = path.join(this.runDir(run.id), 'run.json');
    const payload = { ...run };
    delete payload.decision;
    atomicReplace(target, JSON.stringify(payload, null, 2));
  }

  // General progress persistence; callers may choose to degrade on failure.
  save(run) {
    this.saveStrict(run);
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
        if (parsed && typeof parsed === 'object' && parsed.id) {
          runs.push(parsed);
        }
      } catch {
        // corrupt run files are isolated and skipped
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

  writeArtifactBytes(runId, name, buffer) {
    const safeName = path.basename(String(name || 'artifact.bin'));
    this.ensureRunDir(runId);
    const filePath = path.join(this.runDir(runId), safeName);
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, buffer);
    try {
      fs.renameSync(tmp, filePath);
    } catch {
      try {
        fs.rmSync(filePath, { force: true });
        fs.renameSync(tmp, filePath);
      } catch (error) {
        try {
          fs.rmSync(tmp, { force: true });
        } catch {
          // ignore
        }
        throw error;
      }
    }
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

  readArtifactBuffer(runId, name) {
    const safeName = path.basename(String(name || ''));
    if (!safeName) {
      return null;
    }
    const filePath = path.join(this.runDir(runId), safeName);
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        return null;
      }
      return fs.readFileSync(filePath);
    } catch {
      return null;
    }
  }

  artifactExists(runId, name) {
    const safeName = path.basename(String(name || ''));
    if (!safeName) {
      return false;
    }
    try {
      return fs.statSync(path.join(this.runDir(runId), safeName)).isFile();
    } catch {
      return false;
    }
  }

  artifactStat(runId, name) {
    const safeName = path.basename(String(name || ''));
    if (!safeName) {
      return null;
    }
    try {
      const stat = fs.statSync(path.join(this.runDir(runId), safeName));
      if (!stat.isFile()) {
        return null;
      }
      return { size: stat.size, mtimeMs: stat.mtimeMs };
    } catch {
      return null;
    }
  }

  artifactPath(runId, name) {
    const safeName = path.basename(String(name || ''));
    return path.join(this.runDir(runId), safeName);
  }

  saveApplyRecord(runId, record) {
    this.ensureRunDir(runId);
    const target = path.join(this.runDir(runId), 'apply-record.json');
    atomicReplace(target, JSON.stringify(record, null, 2));
  }
}

module.exports = { WorkflowStore };