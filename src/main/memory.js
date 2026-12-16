const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  normalizeCwd,
  stripAnsi,
  normalizeRecordedInput,
  isMemoryCommandCandidate,
  classifyTool,
  formatDuration,
  detectFailureHints,
  classifyFailureCategory
} = require('../shared/session-utils');

function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function limitArray(values, limit) {
  return values.slice(0, limit);
}

function isDirectory(targetPath) {
  try {
    return fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

function isFile(targetPath) {
  try {
    return fs.statSync(targetPath).isFile();
  } catch {
    return false;
  }
}

const SAFE_SESSION_ID = /^[A-Za-z0-9_-]{1,120}$/;

function createMemoryService({ getMemoryRoot, getMemoryConfig }) {
  function getProjectKey(cwd) {
    return crypto.createHash('sha256').update(normalizeCwd(cwd).toLowerCase()).digest('hex').slice(0, 20);
  }

  function getProjectMemoryPath(cwd) {
    return path.join(getMemoryRoot(), 'projects', `${getProjectKey(cwd)}.json`);
  }

  function getProjectMemoryPathByKey(projectKey) {
    const safeKey = String(projectKey || '').replace(/[^a-f0-9]/gi, '').slice(0, 64);
    if (!safeKey) {
      throw new Error('Project key is required.');
    }
    return path.join(getMemoryRoot(), 'projects', `${safeKey}.json`);
  }

  function ensureMemoryDirectories(sessionDate) {
    const root = getMemoryRoot();
    const dirs = [
      root,
      path.join(root, 'projects'),
      path.join(root, 'exports'),
      path.join(root, 'sessions'),
      path.join(root, 'sessions', sessionDate)
    ];
    for (const dir of dirs) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  function quoteDisplayArg(value) {
    const text = String(value);
    if (text === '') {
      return '""';
    }
    if (!/[\s"']/.test(text)) {
      return text;
    }
    if (!text.includes('"')) {
      return `"${text}"`;
    }
    if (!text.includes("'")) {
      return `'${text}'`;
    }
    return `"${text.replaceAll('"', '\\"')}"`;
  }

  function toCommandLine(command, args, structured = false) {
    if (structured) {
      const parts = [];
      const commandText = String(command ?? '');
      if (commandText) {
        parts.push(quoteDisplayArg(commandText));
      }
      for (const arg of Array.isArray(args) ? args : []) {
        parts.push(quoteDisplayArg(arg));
      }
      return parts.join(' ');
    }
    return [command, ...(Array.isArray(args) ? args : [])].filter(Boolean).join(' ');
  }

  function isInsideMemoryRoot(targetPath) {
    if (!targetPath || typeof targetPath !== 'string') {
      return false;
    }
    const root = path.resolve(getMemoryRoot());
    const resolved = path.resolve(targetPath);
    const rel = path.relative(process.platform === 'win32' ? root.toLowerCase() : root, process.platform === 'win32' ? resolved.toLowerCase() : resolved);
    return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
  }

  function annotateSessionEntry(entry) {
    if (!entry || typeof entry !== 'object') {
      return entry;
    }
    const logPath = typeof entry.logPath === 'string' ? entry.logPath : '';
    const safe = isInsideMemoryRoot(logPath);
    const exists = safe && isFile(logPath);
    let logSize = 0;
    if (exists) {
      try {
        logSize = fs.statSync(logPath).size;
      } catch {
        logSize = 0;
      }
    }
    return { ...entry, logExists: exists, logSize };
  }

  function annotateProjectMemory(memory) {
    if (!memory || typeof memory !== 'object') {
      return memory;
    }
    return {
      ...memory,
      recentSessions: Array.isArray(memory.recentSessions)
        ? memory.recentSessions.map(annotateSessionEntry)
        : [],
      recentSummaries: Array.isArray(memory.recentSummaries)
        ? memory.recentSummaries.map(annotateSessionEntry)
        : []
    };
  }

  function cleanupExpiredRawLogs() {
    const memoryConfig = getMemoryConfig();
    const sessionsRoot = path.join(getMemoryRoot(), 'sessions');
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const result = { deletedLogs: 0, removedDirectories: 0 };

    if (!fs.existsSync(sessionsRoot)) {
      return result;
    }

    try {
      for (const dateEntry of fs.readdirSync(sessionsRoot, { withFileTypes: true })) {
        if (!dateEntry.isDirectory()) {
          continue;
        }
        const sessionDir = path.join(sessionsRoot, dateEntry.name);
        for (const fileEntry of fs.readdirSync(sessionDir, { withFileTypes: true })) {
          if (!fileEntry.isFile() || !fileEntry.name.endsWith('.log')) {
            continue;
          }
          const logPath = path.join(sessionDir, fileEntry.name);
          const metaPath = logPath.replace(/\.log$/i, '.json');
          const meta = readJsonFile(metaPath, null);
          const stat = fs.statSync(logPath);
          const referenceTime = meta?.endTime ? new Date(meta.endTime).getTime() : stat.mtimeMs;
          const retentionDays =
            meta?.status === 'failed'
              ? memoryConfig.failedRawLogRetentionDays
              : memoryConfig.rawLogRetentionDays;

          if (Number.isFinite(referenceTime) && now - referenceTime > retentionDays * dayMs) {
            fs.unlinkSync(logPath);
            result.deletedLogs += 1;
          }
        }
        if (fs.readdirSync(sessionDir).length === 0) {
          fs.rmdirSync(sessionDir);
          result.removedDirectories += 1;
        }
      }
    } catch (error) {
      console.error('Failed to clean expired raw logs.', error);
    }
    return result;
  }

  function writeRecorderLog(recorder, value, options = {}) {
    if (!recorder?.writeStream) {
      return;
    }
    const text = String(value || '');
    const force = options.force === true;
    const byteLength = Buffer.byteLength(text, 'utf8');

    if (!force && !recorder.rawLogsEnabled) {
      return;
    }
    if (!force && recorder.logBytes + byteLength > recorder.maxLogBytes) {
      if (!recorder.rawLogTruncated) {
        const notice = `\n\n[raw log limit reached]\nCLI Deck stopped writing raw terminal output after ${recorder.maxLogBytes} bytes. Session summary and project memory will continue.\n`;
        recorder.writeStream.write(notice);
        recorder.logBytes += Buffer.byteLength(notice, 'utf8');
        recorder.rawLogTruncated = true;
      }
      return;
    }
    recorder.writeStream.write(text);
    recorder.logBytes += byteLength;
  }

  function createSessionRecorder({ id, title, command, args, cwd, structured = false }) {
    const startTime = new Date();
    const sessionDate = startTime.toISOString().slice(0, 10);
    ensureMemoryDirectories(sessionDate);
    const memoryConfig = getMemoryConfig();

    const sessionDir = path.join(getMemoryRoot(), 'sessions', sessionDate);
    const logPath = path.join(sessionDir, `${id}.log`);
    const metaPath = path.join(sessionDir, `${id}.json`);
    const normalizedCwd = normalizeCwd(cwd);
    const recorder = {
      id,
      title,
      command,
      args,
      cwd: normalizedCwd,
      commandLine: toCommandLine(command, args, structured === true),
      startTime: startTime.toISOString(),
      startMs: startTime.getTime(),
      logPath,
      metaPath,
      writeStream: fs.createWriteStream(logPath, { flags: 'a', encoding: 'utf8' }),
      rawLogsEnabled: memoryConfig.rawLogsEnabled,
      maxLogBytes: memoryConfig.maxLogBytes,
      logBytes: 0,
      rawLogTruncated: false,
      recentOutputLines: [],
      outputCarry: '',
      inputChunks: 0,
      inputBuffer: '',
      userCommands: []
    };

    writeRecorderLog(
      recorder,
      [
        `# CLI Deck session ${id}`,
        `started: ${recorder.startTime}`,
        `title: ${title}`,
        `cwd: ${normalizedCwd}`,
        `command: ${recorder.commandLine}`,
        `rawLogsEnabled: ${recorder.rawLogsEnabled}`,
        `maxLogBytes: ${recorder.maxLogBytes}`,
        '',
        recorder.rawLogsEnabled ? '[output]' : '[raw logging disabled]',
        ''
      ].join('\n'),
      { force: true }
    );
    return recorder;
  }

  function recordOutput(recorder, data) {
    if (!recorder) {
      return;
    }
    writeRecorderLog(recorder, data);
    const clean = stripAnsi(data);
    const combined = recorder.outputCarry + clean;
    const lines = combined.split('\n');
    recorder.outputCarry = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) {
        recorder.recentOutputLines.push(trimmed);
      }
    }
    if (recorder.recentOutputLines.length > 80) {
      recorder.recentOutputLines = recorder.recentOutputLines.slice(-80);
    }
  }

  function recordInput(recorder, data) {
    if (!recorder) {
      return;
    }
    recorder.inputChunks += 1;
    writeRecorderLog(recorder, `\n\n[input ${new Date().toISOString()}]\n${data}\n[output]\n`);

    for (const char of String(data || '')) {
      if (char === '\r' || char === '\n') {
        const command = recorder.inputBuffer.trim();
        if (isMemoryCommandCandidate(command)) {
          recorder.userCommands.unshift(normalizeRecordedInput(command));
          recorder.userCommands = [...new Set(recorder.userCommands)].slice(0, 20);
        }
        recorder.inputBuffer = '';
        continue;
      }
      if (char === '\u007f' || char === '\b') {
        recorder.inputBuffer = recorder.inputBuffer.slice(0, -1);
        continue;
      }
      if (char >= ' ') {
        recorder.inputBuffer += char;
      }
    }
  }

  function buildSessionSummary(recorder, exitCode, signal) {
    const endTime = new Date();
    const durationMs = endTime.getTime() - recorder.startMs;
    const status = signal ? 'stopped' : exitCode === 0 ? 'succeeded' : 'failed';
    const recentOutputLines = recorder.recentOutputLines.slice(-12);
    const failureHints = detectFailureHints(recorder.recentOutputLines);
    const failureCategory = classifyFailureCategory(failureHints);
    const textParts = [
      `${recorder.title} ${status} after ${formatDuration(durationMs)}.`,
      `Command: ${recorder.commandLine}.`,
      `Working directory: ${recorder.cwd}.`
    ];

    if (recorder.userCommands.length > 0) {
      textParts.push(`Recent input: ${recorder.userCommands.slice(0, 3).join(' | ')}.`);
    }
    if (failureHints.length > 0) {
      textParts.push(`Failure hint: ${failureHints[failureHints.length - 1]}.`);
    }

    return {
      id: recorder.id,
      title: recorder.title,
      command: recorder.command,
      args: recorder.args,
      commandLine: recorder.commandLine,
      cwd: recorder.cwd,
      tool: classifyTool(recorder.command),
      status,
      exitCode,
      signal,
      startTime: recorder.startTime,
      endTime: endTime.toISOString(),
      durationMs,
      durationText: formatDuration(durationMs),
      inputChunks: recorder.inputChunks,
      userCommands: recorder.userCommands.slice(0, 20),
      recentOutputLines,
      failureHints,
      failureCategory,
      logPath: recorder.logPath,
      metaPath: recorder.metaPath,
      rawLogsEnabled: recorder.rawLogsEnabled,
      rawLogTruncated: recorder.rawLogTruncated,
      logBytes: recorder.logBytes,
      maxLogBytes: recorder.maxLogBytes,
      text: textParts.join(' ')
    };
  }

  function loadProjectMemory(cwd) {
    const normalizedCwd = normalizeCwd(cwd);
    const projectPath = getProjectMemoryPath(normalizedCwd);
    const memory = readJsonFile(projectPath, null);
    if (memory) {
      return annotateProjectMemory(memory);
    }
    return {
      cwd: normalizedCwd,
      projectKey: getProjectKey(normalizedCwd),
      firstSeen: null,
      lastSeen: null,
      sessionCount: 0,
      toolUsage: {},
      frequentCommands: [],
      knownFailures: [],
      recentSessions: [],
      recentSummaries: []
    };
  }

  function compactProjectMemory(memory) {
    return {
      cwd: memory.cwd,
      projectKey: memory.projectKey,
      firstSeen: memory.firstSeen,
      lastSeen: memory.lastSeen,
      sessionCount: Number(memory.sessionCount || 0),
      toolUsage: memory.toolUsage || {},
      frequentCommands: Array.isArray(memory.frequentCommands) ? memory.frequentCommands.slice(0, 5) : [],
      knownFailures: Array.isArray(memory.knownFailures) ? memory.knownFailures.slice(0, 3) : [],
      recentSessions: Array.isArray(memory.recentSessions)
        ? memory.recentSessions.slice(0, 5).map(annotateSessionEntry)
        : [],
      recentSummaries: Array.isArray(memory.recentSummaries)
        ? memory.recentSummaries.slice(0, 5).map(annotateSessionEntry)
        : []
    };
  }

  function listProjectMemories(limit = 30) {
    const projectsDir = path.join(getMemoryRoot(), 'projects');
    if (!fs.existsSync(projectsDir)) {
      return [];
    }
    const memories = [];
    try {
      for (const entry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) {
          continue;
        }
        const memory = readJsonFile(path.join(projectsDir, entry.name), null);
        if (memory?.cwd) {
          memories.push(compactProjectMemory(memory));
        }
      }
    } catch (error) {
      console.error('Failed to list project memories.', error);
    }
    return memories
      .sort((a, b) => new Date(b.lastSeen || 0).getTime() - new Date(a.lastSeen || 0).getTime())
      .slice(0, limit);
  }

  function loadProjectMemoryByKey(projectKey) {
    const memory = readJsonFile(getProjectMemoryPathByKey(projectKey), null);
    return memory?.cwd ? annotateProjectMemory(memory) : null;
  }

  function getMemoryLaunchConfig(input = {}) {
    const safeKey = String(input.projectKey || '').replace(/[^a-f0-9]/gi, '').slice(0, 64);
    const sessionId = typeof input.sessionId === 'string' ? input.sessionId : '';
    if (!safeKey || !sessionId || !SAFE_SESSION_ID.test(sessionId)) {
      throw new Error('projectKey and sessionId are required.');
    }
    const memory = loadProjectMemoryByKey(safeKey);
    if (!memory) {
      throw new Error('Project memory was not found.');
    }
    const recentSessions = Array.isArray(memory.recentSessions) ? memory.recentSessions : [];
    const recentSummaries = Array.isArray(memory.recentSummaries) ? memory.recentSummaries : [];
    const member = recentSessions.find((item) => item && item.id === sessionId) || null;
    const summaryMember = recentSummaries.find((item) => item && item.id === sessionId) || null;
    if (!member && !summaryMember) {
      throw new Error('Session was not found in this project.');
    }

    if (member && member.startTime) {
      const startMs = new Date(member.startTime).getTime();
      if (Number.isFinite(startMs)) {
        const utcDay = new Date(startMs).toISOString().slice(0, 10);
        const candidate = path.join(getMemoryRoot(), 'sessions', utcDay, `${sessionId}.json`);
        if (isInsideMemoryRoot(candidate)) {
          const meta = readJsonFile(candidate, null);
          if (
            meta &&
            meta.id === sessionId &&
            typeof meta.command === 'string' &&
            meta.command.trim() &&
            Array.isArray(meta.args) &&
            meta.args.every((arg) => typeof arg === 'string') &&
            typeof meta.cwd === 'string' &&
            meta.cwd.trim()
          ) {
            const metaStartMs = new Date(meta.startTime).getTime();
            const metaDay = Number.isFinite(metaStartMs)
              ? new Date(metaStartMs).toISOString().slice(0, 10)
              : '';
            const expectedPath = path.join(getMemoryRoot(), 'sessions', metaDay, `${sessionId}.json`);
            const samePath = path.resolve(expectedPath) === path.resolve(candidate);
            const sameProject = getProjectKey(meta.cwd) === safeKey;
            const sameStart = Number.isFinite(metaStartMs) && Math.abs(metaStartMs - startMs) < 1000;
            if (samePath && sameProject && sameStart) {
              return {
                source: 'structured',
                command: meta.command,
                args: meta.args.slice(),
                cwd: meta.cwd,
                title: meta.title || member.title || '',
                commandLine: meta.commandLine || member.commandLine || '',
                requiresReview: false,
                cwdExists: isDirectory(meta.cwd),
                sessionId,
                projectKey: safeKey,
                startTime: meta.startTime,
                logExists: isFile(meta.logPath) && isInsideMemoryRoot(meta.logPath)
              };
            }
          }
        }
      }
    }

    const legacyFrom = member || summaryMember;
    const legacyCwd = legacyFrom.cwd || memory.cwd;
    return {
      source: 'legacy',
      commandLine: legacyFrom.commandLine || '',
      cwd: legacyCwd,
      title: legacyFrom.title || '',
      requiresReview: true,
      cwdExists: isDirectory(legacyCwd),
      sessionId,
      projectKey: safeKey
    };
  }

  function searchProjectMemories(options = {}) {
    const query = String(options.query || '').trim().toLowerCase();
    const tool = String(options.tool || 'all').trim().toLowerCase();
    const status = String(options.status || 'all').trim().toLowerCase();
    const failureCategory = String(options.failureCategory || 'all').trim().toLowerCase();
    const limit = Math.min(Math.max(Number(options.limit) || 100, 1), 500);

    return listProjectMemories(500)
      .filter((memory) => {
        if (query) {
          const haystack = [
            memory.cwd,
            ...(memory.frequentCommands || []).map((item) => item.command),
            ...(memory.knownFailures || []).map((item) => item.text),
            ...(memory.recentSummaries || []).map((item) => item.text)
          ]
            .join('\n')
            .toLowerCase();
          if (!haystack.includes(query)) {
            return false;
          }
        }
        if (tool !== 'all' && Number(memory.toolUsage?.[tool] || 0) <= 0) {
          return false;
        }
        if (status !== 'all') {
          const summaries = Array.isArray(memory.recentSummaries) ? memory.recentSummaries : [];
          if (!summaries.some((summary) => String(summary.status || '').toLowerCase() === status)) {
            return false;
          }
        }
        if (failureCategory !== 'all') {
          const failures = Array.isArray(memory.knownFailures) ? memory.knownFailures : [];
          const summaries = Array.isArray(memory.recentSummaries) ? memory.recentSummaries : [];
          if (
            !failures.some((failure) => String(failure.category || '').toLowerCase() === failureCategory) &&
            !summaries.some((summary) => String(summary.failureCategory || '').toLowerCase() === failureCategory)
          ) {
            return false;
          }
        }
        return true;
      })
      .slice(0, limit);
  }

  function sessionSummaryToMarkdown(summary) {
    const lines = [
      `### ${summary.title || summary.id}`,
      '',
      `- Status: ${summary.status || 'unknown'}`,
      `- Command: \`${summary.commandLine || ''}\``,
      `- Started: ${summary.startTime || ''}`,
      `- Ended: ${summary.endTime || ''}`,
      `- Duration: ${summary.durationText || ''}`,
      `- Log: \`${summary.logPath || ''}\``
    ];
    if (summary.failureCategory) {
      lines.push(`- Failure category: ${summary.failureCategory}`);
    }
    if (Array.isArray(summary.failureHints) && summary.failureHints.length > 0) {
      lines.push('', 'Failure hints:');
      for (const hint of summary.failureHints) {
        lines.push(`- ${hint}`);
      }
    }
    if (Array.isArray(summary.recentOutputLines) && summary.recentOutputLines.length > 0) {
      lines.push('', 'Recent output:', '```text', ...summary.recentOutputLines, '```');
    }
    return lines.join('\n');
  }

  function projectMemoryToMarkdown(memory) {
    const lines = [
      '# CLI Deck memory',
      '',
      `Project: \`${memory.cwd}\``,
      '',
      `- Sessions: ${memory.sessionCount || 0}`,
      `- First seen: ${memory.firstSeen || ''}`,
      `- Last seen: ${memory.lastSeen || ''}`,
      '',
      '## Tool usage'
    ];
    const toolEntries = Object.entries(memory.toolUsage || {});
    if (toolEntries.length === 0) {
      lines.push('- None');
    } else {
      for (const [tool, count] of toolEntries) {
        lines.push(`- ${tool}: ${count}`);
      }
    }
    lines.push('', '## Frequent commands');
    const commands = Array.isArray(memory.frequentCommands) ? memory.frequentCommands : [];
    if (commands.length === 0) {
      lines.push('- None');
    } else {
      for (const command of commands) {
        lines.push(`- \`${command.command}\` (${command.count})`);
      }
    }
    lines.push('', '## Known failures');
    const failures = Array.isArray(memory.knownFailures) ? memory.knownFailures : [];
    if (failures.length === 0) {
      lines.push('- None');
    } else {
      for (const failure of failures) {
        lines.push(`- [${failure.category || 'general'}] ${failure.text}`);
      }
    }
    lines.push('', '## Recent sessions');
    const summaries = Array.isArray(memory.recentSessions) ? memory.recentSessions : [];
    if (summaries.length === 0) {
      lines.push('- None');
    } else {
      for (const summary of summaries) {
        lines.push('', sessionSummaryToMarkdown(summary));
      }
    }
    return `${lines.join('\n')}\n`;
  }

  function exportProjectMemory(projectKey, format = 'json') {
    const memory = loadProjectMemoryByKey(projectKey);
    if (!memory) {
      throw new Error('Project memory was not found.');
    }
    const extension = format === 'markdown' ? 'md' : 'json';
    const safeName = path.basename(memory.cwd).replace(/[^\w.-]+/g, '-') || 'project';
    const outputDir = path.join(getMemoryRoot(), 'exports');
    fs.mkdirSync(outputDir, { recursive: true });
    const filePath = path.join(outputDir, `${safeName}-${memory.projectKey}.${extension}`);
    const content = format === 'markdown' ? projectMemoryToMarkdown(memory) : `${JSON.stringify(memory, null, 2)}\n`;
    fs.writeFileSync(filePath, content, 'utf8');
    return { filePath, format: extension };
  }

  function deleteProjectMemory(projectKey, options = {}) {
    const memory = loadProjectMemoryByKey(projectKey);
    if (!memory) {
      return { deletedProject: false, deletedSessionFiles: 0 };
    }
    const memoryPath = getProjectMemoryPathByKey(projectKey);
    let deletedSessionFiles = 0;
    if (options.deleteSessionFiles === true) {
      const sessionIds = new Set([
        ...(memory.recentSessions || []).map((item) => item.id),
        ...(memory.recentSummaries || []).map((item) => item.id)
      ]);
      const sessionsRoot = path.join(getMemoryRoot(), 'sessions');
      if (fs.existsSync(sessionsRoot)) {
        for (const dateEntry of fs.readdirSync(sessionsRoot, { withFileTypes: true })) {
          if (!dateEntry.isDirectory()) {
            continue;
          }
          const sessionDir = path.join(sessionsRoot, dateEntry.name);
          for (const fileEntry of fs.readdirSync(sessionDir, { withFileTypes: true })) {
            if (!fileEntry.isFile()) {
              continue;
            }
            const id = fileEntry.name.replace(/\.(json|log)$/i, '');
            if (sessionIds.has(id)) {
              fs.unlinkSync(path.join(sessionDir, fileEntry.name));
              deletedSessionFiles += 1;
            }
          }
        }
      }
    }
    fs.unlinkSync(memoryPath);
    return { deletedProject: true, deletedSessionFiles };
  }

  function incrementFrequentCommand(commands, commandLine) {
    if (!isMemoryCommandCandidate(commandLine)) {
      return commands;
    }
    const value = normalizeRecordedInput(commandLine);
    const next = [...commands];
    const existing = next.find((item) => item.command === value);
    if (existing) {
      existing.count += 1;
      existing.lastUsed = new Date().toISOString();
    } else {
      next.push({ command: value, count: 1, lastUsed: new Date().toISOString() });
    }
    return next
      .sort((a, b) => b.count - a.count || String(b.lastUsed).localeCompare(String(a.lastUsed)))
      .slice(0, 20);
  }

  function updateProjectMemory(summary) {
    const now = new Date().toISOString();
    const memory = loadProjectMemory(summary.cwd);
    memory.firstSeen = memory.firstSeen || summary.startTime || now;
    memory.lastSeen = now;
    memory.sessionCount = Number(memory.sessionCount || 0) + 1;
    memory.toolUsage = {
      ...(memory.toolUsage || {}),
      [summary.tool]: Number(memory.toolUsage?.[summary.tool] || 0) + 1
    };

    let frequentCommands = Array.isArray(memory.frequentCommands)
      ? memory.frequentCommands.filter((item) => isMemoryCommandCandidate(item.command))
      : [];
    frequentCommands = incrementFrequentCommand(frequentCommands, summary.commandLine);
    for (const command of summary.userCommands || []) {
      frequentCommands = incrementFrequentCommand(frequentCommands, command);
    }

    const recentSession = {
      id: summary.id,
      title: summary.title,
      commandLine: summary.commandLine,
      status: summary.status,
      exitCode: summary.exitCode,
      startTime: summary.startTime,
      endTime: summary.endTime,
      durationText: summary.durationText,
      logPath: summary.logPath,
      rawLogTruncated: summary.rawLogTruncated
    };
    const recentSummary = {
      id: summary.id,
      time: summary.endTime,
      title: summary.title,
      commandLine: summary.commandLine,
      cwd: summary.cwd,
      status: summary.status,
      durationText: summary.durationText,
      userCommands: Array.isArray(summary.userCommands) ? summary.userCommands.slice(0, 3) : [],
      failureHint:
        Array.isArray(summary.failureHints) && summary.failureHints.length > 0
          ? summary.failureHints[summary.failureHints.length - 1]
          : '',
      text: summary.text,
      logPath: summary.logPath,
      rawLogTruncated: summary.rawLogTruncated,
      failureHints: summary.failureHints,
      failureCategory: summary.failureCategory
    };

    const knownFailures = Array.isArray(memory.knownFailures) ? memory.knownFailures : [];
    for (const hint of summary.failureHints || []) {
      if (!knownFailures.some((item) => item.text === hint)) {
        knownFailures.unshift({
          text: hint,
          category: summary.failureCategory || 'general',
          sessionId: summary.id,
          time: summary.endTime
        });
      }
    }

    memory.frequentCommands = frequentCommands;
    memory.knownFailures = limitArray(knownFailures, 20);
    memory.recentSessions = limitArray([recentSession, ...(memory.recentSessions || [])], 20);
    memory.recentSummaries = limitArray([recentSummary, ...(memory.recentSummaries || [])], 20);
    writeJsonFile(getProjectMemoryPath(summary.cwd), memory);
    return memory;
  }

  function finalizeSessionRecorder(recorder, exitCode, signal) {
    if (!recorder) {
      return null;
    }
    const summary = buildSessionSummary(recorder, exitCode, signal);
    try {
      writeRecorderLog(
        recorder,
        `\n\n[exit]\ncode: ${exitCode}\nsignal: ${signal || ''}\nended: ${summary.endTime}\n`,
        { force: true }
      );
      recorder.writeStream.end();
    } catch (error) {
      console.error('Failed to close session log.', error);
    }
    try {
      writeJsonFile(recorder.metaPath, summary);
      return updateProjectMemory(summary);
    } catch (error) {
      console.error('Failed to persist session memory.', error);
      return null;
    }
  }

  return {
    getProjectKey,
    getProjectMemoryPath,
    getMemoryLaunchConfig,
    getProjectMemoryPathByKey,
    cleanupExpiredRawLogs,
    createSessionRecorder,
    recordOutput,
    recordInput,
    buildSessionSummary,
    loadProjectMemory,
    compactProjectMemory,
    listProjectMemories,
    loadProjectMemoryByKey,
    searchProjectMemories,
    sessionSummaryToMarkdown,
    projectMemoryToMarkdown,
    exportProjectMemory,
    deleteProjectMemory,
    updateProjectMemory,
    finalizeSessionRecorder
  };
}

module.exports = {
  createMemoryService,
  readJsonFile,
  writeJsonFile
};