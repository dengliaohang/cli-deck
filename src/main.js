const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, screen, shell } = require('electron');
const Store = require('electron-store');
const { normalizeCwd, splitCommandLine } = require('./shared/session-utils');
const { createMemoryService } = require('./main/memory');
const { createPtySessionManager } = require('./main/pty-sessions');
const { createGateway } = require('./main/gateway/agent-gateway');
const { createWorkflowEngine } = require('./main/workflow/engine');
const { serializeError, WorkflowError } = require('./main/workflow/error');

app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('in-process-gpu');

const isolatedUserData = typeof process.env.CLI_DECK_USER_DATA === 'string' ? process.env.CLI_DECK_USER_DATA.trim() : '';
if (isolatedUserData) {
  app.setPath('userData', path.resolve(isolatedUserData));
} else if (process.env.CLI_DECK_PORTABLE_DATA === '1') {
  app.setPath('userData', path.join(__dirname, '..', '.localappdata', 'cli-deck'));
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

const store = new Store({
  defaults: {
    windowBounds: { width: 1240, height: 780 },
    language: 'auto',
    theme: 'auto',
    presets: [
      { name: 'Codex', command: 'codex', args: [] },
      { name: 'OpenCode', command: 'opencode', args: [] },
      { name: 'Claude Code', command: 'claude', args: [] },
      { name: 'Kimi Code', command: 'kimi', args: [] }
    ],
    memory: {
      rawLogsEnabled: true,
      maxLogBytes: 20 * 1024 * 1024,
      rawLogRetentionDays: 30,
      failedRawLogRetentionDays: 60
    }
  }
});

const defaultPresets = [
  { name: 'Codex', command: 'codex', args: [] },
  { name: 'OpenCode', command: 'opencode', args: [] },
  { name: 'Claude Code', command: 'claude', args: [] },
  { name: 'Kimi Code', command: 'kimi', args: [] }
];

const DEFAULT_MEMORY_LIMITS = {
  rawLogsEnabled: true,
  maxLogBytes: 20 * 1024 * 1024,
  rawLogRetentionDays: 30,
  failedRawLogRetentionDays: 60
};

let mainWindow = null;
let memoryService = null;
let ptyManager = null;
let gateway = null;
let workflow = null;
let windowSequence = 0;

function windowBackgroundColor(theme) {
  const resolved = theme === 'light' || theme === 'dark' ? theme : nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  return resolved === 'light' ? '#F6F8FC' : '#10141D';
}

function createWindow() {
  const bounds = store.get('windowBounds') || {};
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(900, Math.min(Number(bounds.width) || 1240, Math.max(900, workArea.width - 24)));
  const height = Math.max(560, Math.min(Number(bounds.height) || 780, Math.max(560, workArea.height - 24)));
  const windowId = `win-${++windowSequence}`;
  const win = new BrowserWindow({
    width,
    height,
    minWidth: 900,
    minHeight: 560,
    title: 'CLI Deck',
    backgroundColor: windowBackgroundColor(normalizeTheme(store.get('theme'))),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  win.__cliDeckWindowId = windowId;
  win.webContents.__cliDeckWindowId = windowId;
  mainWindow = win;

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.on('resize', () => {
    if (!win.isDestroyed()) {
      store.set('windowBounds', win.getBounds());
    }
  });

  win.on('closed', () => {
    try {
      workflow?.clearWindow(windowId);
    } catch {
      // ignore cleanup errors
    }
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
}

function isTrustedSender(event) {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return false;
    }
    const wc = mainWindow.webContents;
    if (!event || event.sender !== wc) {
      return false;
    }
    const frame = event.senderFrame;
    if (!frame) {
      return false;
    }
    if (wc.mainFrame && frame !== wc.mainFrame) {
      return false;
    }
    // The main frame must be our packaged HTML document (or the dev file URL).
    const url = String(frame.url || '');
    if (url && !url.startsWith('file://')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function windowIdOf(event) {
  if (event && event.sender && event.sender.__cliDeckWindowId) {
    return event.sender.__cliDeckWindowId;
  }
  if (mainWindow && !mainWindow.isDestroyed() && event && event.sender === mainWindow.webContents) {
    return mainWindow.__cliDeckWindowId;
  }
  return 'unknown';
}

function senderError() {
  return new WorkflowError('FORBIDDEN_SENDER', 'This request did not come from the CLI Deck main window.');
}

// Registers an IPC handler that only accepts calls from the loaded main window
// main frame. The callback receives (event, ...args).
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrustedSender(event)) {
      throw senderError();
    }
    return fn(event, ...args);
  });
}

function envelope(fn) {
  return async (...args) => {
    try {
      const data = await fn(...args);
      return { ok: true, data };
    } catch (error) {
      return { ok: false, error: serializeError(error) };
    }
  };
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function getMemoryRoot() {
  return path.join(app.getPath('userData'), 'memory');
}

function getMemoryConfig() {
  const configured = store.get('memory') || {};
  const maxLogBytes = Number(configured.maxLogBytes);
  const rawLogRetentionDays = Number(configured.rawLogRetentionDays);
  const failedRawLogRetentionDays = Number(configured.failedRawLogRetentionDays);

  return {
    rawLogsEnabled: configured.rawLogsEnabled !== false,
    maxLogBytes:
      Number.isFinite(maxLogBytes) && maxLogBytes > 0 ? maxLogBytes : DEFAULT_MEMORY_LIMITS.maxLogBytes,
    rawLogRetentionDays:
      Number.isFinite(rawLogRetentionDays) && rawLogRetentionDays > 0
        ? rawLogRetentionDays
        : DEFAULT_MEMORY_LIMITS.rawLogRetentionDays,
    failedRawLogRetentionDays:
      Number.isFinite(failedRawLogRetentionDays) && failedRawLogRetentionDays > 0
        ? failedRawLogRetentionDays
        : DEFAULT_MEMORY_LIMITS.failedRawLogRetentionDays
  };
}

function sanitizePresets(value) {
  const presets = Array.isArray(value) ? value : defaultPresets;
  return presets
    .map((preset) => ({
      name: String(preset?.name || preset?.command || '').trim(),
      command: String(preset?.command || '').trim(),
      args: Array.isArray(preset?.args)
        ? preset.args.map((arg) => String(arg))
        : splitCommandLine(String(preset?.args || ''))
    }))
    .filter((preset) => preset.command);
}

function normalizeLanguage(value) {
  return value === 'zh' || value === 'en' || value === 'auto' ? value : 'auto';
}

function normalizeTheme(value) {
  return value === 'light' || value === 'dark' || value === 'auto' ? value : 'auto';
}

function getAppConfig() {
  return {
    language: normalizeLanguage(store.get('language')),
    theme: normalizeTheme(store.get('theme')),
    presets: sanitizePresets(store.get('presets')),
    defaultCwd: store.get('defaultCwd') || os.homedir(),
    memory: getMemoryConfig()
  };
}

function saveAppConfig(config = {}) {
  if (typeof config.language === 'string') {
    store.set('language', normalizeLanguage(config.language));
  }
  if (typeof config.theme === 'string') {
    store.set('theme', normalizeTheme(config.theme));
  }
  if (Array.isArray(config.presets)) {
    store.set('presets', sanitizePresets(config.presets));
  }
  if (typeof config.defaultCwd === 'string') {
    const value = config.defaultCwd.trim();
    store.set('defaultCwd', value ? normalizeCwd(value) : os.homedir());
  }
  if (config.memory && typeof config.memory === 'object') {
    const current = getMemoryConfig();
    const next = {
      rawLogsEnabled: config.memory.rawLogsEnabled !== false,
      maxLogBytes: Number(config.memory.maxLogBytes),
      rawLogRetentionDays: Number(config.memory.rawLogRetentionDays),
      failedRawLogRetentionDays: Number(config.memory.failedRawLogRetentionDays)
    };
    store.set('memory', {
      rawLogsEnabled: next.rawLogsEnabled,
      maxLogBytes:
        Number.isFinite(next.maxLogBytes) && next.maxLogBytes > 0 ? next.maxLogBytes : current.maxLogBytes,
      rawLogRetentionDays:
        Number.isFinite(next.rawLogRetentionDays) && next.rawLogRetentionDays > 0
          ? next.rawLogRetentionDays
          : current.rawLogRetentionDays,
      failedRawLogRetentionDays:
        Number.isFinite(next.failedRawLogRetentionDays) && next.failedRawLogRetentionDays > 0
          ? next.failedRawLogRetentionDays
          : current.failedRawLogRetentionDays
    });
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(windowBackgroundColor(normalizeTheme(store.get('theme'))));
  }
  return getAppConfig();
}

function setupServices() {
  memoryService = createMemoryService({ getMemoryRoot, getMemoryConfig });
  ptyManager = createPtySessionManager({
    memory: memoryService,
    sendToRenderer
  });
  gateway = createGateway({
    probeTimeoutMs: Number(process.env.CLI_DECK_TEST_PROBE_TIMEOUT_MS) > 0 ? Number(process.env.CLI_DECK_TEST_PROBE_TIMEOUT_MS) : undefined
  });
  const staleStateHistory = new Map();
  workflow = createWorkflowEngine({
    userDataDir: app.getPath('userData'),
    gateway,
    previewTtlMs: Number(process.env.CLI_DECK_TEST_PREVIEW_TTL_MS) > 0 ? Number(process.env.CLI_DECK_TEST_PREVIEW_TTL_MS) : undefined,
    onState: (run) => {
      sendToRenderer('workflow:state', run);
      // Test-only injection for out-of-order snapshot delivery (never enabled in normal runs).
      if (process.env.CLI_DECK_TEST_REPLAY_STALE_STATE !== '1' || !run || typeof run.id !== 'string') {
        return;
      }
      const previous = staleStateHistory.get(run.id);
      staleStateHistory.set(run.id, run);
      if (previous && Number(previous.revision) < Number(run.revision)) {
        console.log(`test-stale-state-replayed ${run.id} ${previous.revision}->${run.revision}`);
        setTimeout(() => {
          try {
            sendToRenderer('workflow:state', previous);
          } catch {
            // ignore
          }
        }, 250);
      }
    },
    onEvent: (payload) => sendToRenderer('workflow:event', payload)
  });
}

function registerIpc() {
  handle('app:getConfig', () => getAppConfig());
  handle('app:saveConfig', (_event, config) => saveAppConfig(config && typeof config === 'object' ? config : {}));

  handle('app:selectDirectory', async (_event, options) => {
    if (process.env.CLI_DECK_TEST_CANCEL_DIRECTORY === '1') {
      return null;
    }
    if (!mainWindow || mainWindow.isDestroyed()) {
      return null;
    }
    const requestedTitle =
      options && typeof options.title === 'string' ? options.title.trim().slice(0, 120) : '';
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: requestedTitle || 'Select working directory'
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  handle('app:openPath', async (_event, targetPath) => {
    if (!targetPath || typeof targetPath !== 'string') {
      return false;
    }
    const resolvedPath = path.resolve(targetPath);
    if (!fs.existsSync(resolvedPath)) {
      throw new WorkflowError('PATH_NOT_FOUND', 'Path does not exist.');
    }
    const error = await shell.openPath(resolvedPath);
    if (error) {
      throw new WorkflowError('OPEN_PATH_FAILED', 'Unable to open the path.', {}, error);
    }
    return true;
  });

  handle('app:readClipboardText', () => clipboard.readText());
  handle('app:writeClipboardText', (_event, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });

  handle('memory:getProject', (_event, cwd) => {
    if (!cwd || typeof cwd !== 'string') {
      return null;
    }
    return memoryService.loadProjectMemory(cwd);
  });
  handle('memory:getProjectByKey', (_event, projectKey) =>
    memoryService.loadProjectMemoryByKey(projectKey)
  );
  handle('memory:listProjects', (_event, limit) =>
    memoryService.listProjectMemories(Number(limit) || 30)
  );
  handle('memory:searchProjects', (_event, options) =>
    memoryService.searchProjectMemories(options || {})
  );
  handle('memory:exportProject', (_event, payload) => {
    const { projectKey, format } = payload && typeof payload === 'object' ? payload : {};
    return memoryService.exportProjectMemory(projectKey, format);
  });
  handle('memory:deleteProject', (_event, payload) => {
    const { projectKey, deleteSessionFiles } = payload && typeof payload === 'object' ? payload : {};
    return memoryService.deleteProjectMemory(projectKey, { deleteSessionFiles: deleteSessionFiles === true });
  });
  handle('memory:cleanupRawLogs', () => memoryService.cleanupExpiredRawLogs());
  handle(
    'memory:getLaunchConfig',
    envelope((_event, input) => memoryService.getMemoryLaunchConfig(input && typeof input === 'object' ? input : {}))
  );

  let probeCalls = 0;
  handle('workflow:probeAgents', async () => {
    probeCalls += 1;
    if (probeCalls === 1) {
      const delayMs = Number(process.env.CLI_DECK_TEST_PROBE_DELAY_FIRST_MS);
      if (Number.isFinite(delayMs) && delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, 10000)));
      }
    }
    return gateway.probeAgents();
  });
  handle('workflow:getState', () => workflow.getState());
  handle('workflow:start', async (event, input) => {
    try {
      return await workflow.start(input && typeof input === 'object' ? input : {}, { windowId: windowIdOf(event) });
    } catch (error) {
      return { ok: false, error: serializeError(error) };
    }
  });
  handle('workflow:cancel', (_event, runId) => workflow.cancel(runId));
  handle('workflow:getDiff', (_event, runId) => workflow.getDiff(runId));
  let testDiffInfoRequests = 0;
  handle(
    'workflow:getDiffInfo',
    envelope(async (_event, runId) => {
      const info = workflow.getDiffInfo(typeof runId === 'string' ? runId : '');
      testDiffInfoRequests += 1;
      // Test-only injection for a late, superseded diff response (never enabled in normal runs).
      if (testDiffInfoRequests === 1) {
        const delayMs = Number(process.env.CLI_DECK_TEST_FIRST_DIFF_DELAY_MS);
        if (Number.isFinite(delayMs) && delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, 10000)));
        }
      }
      return info;
    })
  );
  let inspectCalls = 0;
  handle(
    'workflow:inspectWorkspace',
    envelope(async (event, input) => {
      inspectCalls += 1;
      if (inspectCalls === 1) {
        const delayMs = Number(process.env.CLI_DECK_TEST_INSPECT_DELAY_FIRST_MS);
        if (Number.isFinite(delayMs) && delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, 10000)));
        }
      }
      return workflow.inspectWorkspace(input && typeof input === 'object' ? input : {}, { windowId: windowIdOf(event) });
    })
  );
  handle(
    'workflow:prepareApply',
    envelope((event, payload) => {
      const runId =
        typeof payload === 'string' ? payload : payload && typeof payload === 'object' ? payload.runId : '';
      return workflow.prepareApply(typeof runId === 'string' ? runId : '', { windowId: windowIdOf(event) });
    })
  );
  handle(
    'workflow:apply',
    envelope((event, payload) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        // Legacy apply(runId) call shape: pass through so the service rejects it
        // with a stable TICKET_INVALID error.
        const runId = typeof payload === 'string' ? payload : '';
        return workflow.apply(runId, payload, { windowId: windowIdOf(event) });
      }
      const runId = typeof payload.runId === 'string' ? payload.runId : '';
      return workflow.apply(runId, payload, { windowId: windowIdOf(event) });
    })
  );

  handle('terminal:create', async (_event, config) => {
    if (!config || typeof config !== 'object' || typeof config.command !== 'string' || !config.command.trim()) {
      throw new WorkflowError('COMMAND_REQUIRED', 'Command is required.');
    }
    if (typeof config.cwd !== 'string' || !config.cwd.trim()) {
      throw new WorkflowError('CWD_REQUIRED', 'Working directory is required.');
    }
    const safeConfig = {
      command: config.command,
      args: Array.isArray(config.args) ? config.args.map((arg) => String(arg)) : [],
      cwd: typeof config.cwd === 'string' ? config.cwd : '',
      name: typeof config.name === 'string' ? config.name : '',
      cols: Number(config.cols) || 100,
      rows: Number(config.rows) || 30,
      memoryEnabled: config.memoryEnabled !== false,
      structured: config.structured !== false
    };
    return ptyManager.spawnSession(safeConfig);
  });
  ipcMain.on('terminal:input', (event, payload) => {
    if (!isTrustedSender(event)) {
      return;
    }
    const { id, data } = payload && typeof payload === 'object' ? payload : {};
    ptyManager.writeInput(id, data);
  });
  ipcMain.on('terminal:resize', (event, payload) => {
    if (!isTrustedSender(event)) {
      return;
    }
    const { id, cols, rows } = payload && typeof payload === 'object' ? payload : {};
    ptyManager.resize(id, cols, rows);
  });
  ipcMain.on('terminal:close', (event, id) => {
    if (!isTrustedSender(event)) {
      return;
    }
    ptyManager.close(id);
  });
}

if (hasSingleInstanceLock) {
  app.whenReady().then(async () => {
    setupServices();
    registerIpc();
    createWindow();
    try {
      memoryService.cleanupExpiredRawLogs();
    } catch {
      // cleanup failure must not block startup
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });

  app.on('before-quit', () => {
    ptyManager?.closeAll();
    workflow?.shutdown();
    gateway?.shutdown();
  });

  app.on('window-all-closed', () => {
    ptyManager?.closeAll();
    workflow?.shutdown();
    gateway?.shutdown();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}