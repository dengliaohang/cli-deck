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

app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('in-process-gpu');
if (process.env.CLI_DECK_PORTABLE_DATA === '1') {
  app.setPath('userData', path.join(__dirname, '..', '.localappdata', 'cli-deck'));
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

function createWindow() {
  const bounds = store.get('windowBounds') || {};
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.max(900, Math.min(Number(bounds.width) || 1240, Math.max(900, workArea.width - 24)));
  const height = Math.max(560, Math.min(Number(bounds.height) || 780, Math.max(560, workArea.height - 24)));
  mainWindow = new BrowserWindow({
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
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('resize', () => {
    if (!mainWindow?.isDestroyed()) {
      store.set('windowBounds', mainWindow.getBounds());
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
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

function windowBackgroundColor(theme) {
  const resolved = theme === 'light' || theme === 'dark' ? theme : nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  return resolved === 'light' ? '#ffffff' : '#212121';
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
  return getAppConfig();
}

function setupServices() {
  memoryService = createMemoryService({ getMemoryRoot, getMemoryConfig });
  ptyManager = createPtySessionManager({
    memory: memoryService,
    sendToRenderer
  });
  gateway = createGateway();
  workflow = createWorkflowEngine({
    userDataDir: app.getPath('userData'),
    gateway,
    onState: (run) => sendToRenderer('workflow:state', run),
    onEvent: (payload) => sendToRenderer('workflow:event', payload)
  });
}

function registerIpc() {
  ipcMain.handle('app:getConfig', () => getAppConfig());
  ipcMain.handle('app:saveConfig', (_event, config) => saveAppConfig(config));

  ipcMain.handle('app:selectDirectory', async (_event, options) => {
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

  ipcMain.handle('app:openPath', async (_event, targetPath) => {
    if (!targetPath || typeof targetPath !== 'string') {
      return false;
    }
    const resolvedPath = path.resolve(targetPath);
    if (!fs.existsSync(resolvedPath)) {
      throw new Error('Path does not exist.');
    }
    const error = await shell.openPath(resolvedPath);
    if (error) {
      throw new Error(error);
    }
    return true;
  });

  ipcMain.handle('app:readClipboardText', () => clipboard.readText());
  ipcMain.handle('app:writeClipboardText', (_event, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });

  ipcMain.handle('memory:getProject', (_event, cwd) => {
    if (!cwd || typeof cwd !== 'string') {
      return null;
    }
    return memoryService.loadProjectMemory(cwd);
  });
  ipcMain.handle('memory:getProjectByKey', (_event, projectKey) =>
    memoryService.loadProjectMemoryByKey(projectKey)
  );
  ipcMain.handle('memory:listProjects', (_event, limit) =>
    memoryService.listProjectMemories(Number(limit) || 30)
  );
  ipcMain.handle('memory:searchProjects', (_event, options) =>
    memoryService.searchProjectMemories(options || {})
  );
  ipcMain.handle('memory:exportProject', (_event, { projectKey, format }) =>
    memoryService.exportProjectMemory(projectKey, format)
  );
  ipcMain.handle('memory:deleteProject', (_event, { projectKey, deleteSessionFiles }) =>
    memoryService.deleteProjectMemory(projectKey, { deleteSessionFiles })
  );
  ipcMain.handle('memory:cleanupRawLogs', () => memoryService.cleanupExpiredRawLogs());


  ipcMain.handle('workflow:probeAgents', () => gateway.probeAgents());
  ipcMain.handle('workflow:getState', () => workflow.getState());
  ipcMain.handle('workflow:start', (_event, input) => workflow.start(input || {}));
  ipcMain.handle('workflow:cancel', (_event, runId) => workflow.cancel(runId));
  ipcMain.handle('workflow:getDiff', (_event, runId) => workflow.getDiff(runId));
  ipcMain.handle('workflow:apply', (_event, runId) => workflow.apply(runId));

  ipcMain.handle('terminal:create', (_event, config) => {
    if (!config?.command || typeof config.command !== 'string') {
      throw new Error('Command is required.');
    }
    return ptyManager.spawnSession(config);
  });
  ipcMain.on('terminal:input', (_event, { id, data }) => ptyManager.writeInput(id, data));
  ipcMain.on('terminal:resize', (_event, { id, cols, rows }) => ptyManager.resize(id, cols, rows));
  ipcMain.on('terminal:close', (_event, id) => ptyManager.close(id));
}

app.whenReady().then(async () => {
  setupServices();
  registerIpc();
  createWindow();
  memoryService.cleanupExpiredRawLogs();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});


app.on('before-quit', () => {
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