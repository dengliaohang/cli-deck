const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cliDeck', {
  getConfig: () => ipcRenderer.invoke('app:getConfig'),
  saveConfig: (config) => ipcRenderer.invoke('app:saveConfig', config),
  selectDirectory: (options) => ipcRenderer.invoke('app:selectDirectory', options),
  openPath: (targetPath) => ipcRenderer.invoke('app:openPath', targetPath),
  readClipboardText: () => ipcRenderer.invoke('app:readClipboardText'),
  writeClipboardText: (text) => ipcRenderer.invoke('app:writeClipboardText', text),
  getProjectMemory: (cwd) => ipcRenderer.invoke('memory:getProject', cwd),
  getProjectMemoryByKey: (projectKey) => ipcRenderer.invoke('memory:getProjectByKey', projectKey),
  listProjectMemories: (limit) => ipcRenderer.invoke('memory:listProjects', limit),
  searchProjectMemories: (options) => ipcRenderer.invoke('memory:searchProjects', options),
  exportProjectMemory: (projectKey, format) => ipcRenderer.invoke('memory:exportProject', { projectKey, format }),
  deleteProjectMemory: (projectKey, deleteSessionFiles) =>
    ipcRenderer.invoke('memory:deleteProject', { projectKey, deleteSessionFiles }),
  cleanupRawLogs: () => ipcRenderer.invoke('memory:cleanupRawLogs'),
  getMemoryLaunchConfig: (payload) =>
    ipcRenderer.invoke(
      'memory:getLaunchConfig',
      payload && typeof payload === 'object'
        ? { projectKey: payload.projectKey, sessionId: payload.sessionId }
        : {}
    ),
  probeAgents: () => ipcRenderer.invoke('workflow:probeAgents'),
  inspectWorkspace: (input) =>
    ipcRenderer.invoke(
      'workflow:inspectWorkspace',
      input && typeof input === 'object'
        ? { cwd: typeof input.cwd === 'string' ? input.cwd : '', useWorktree: input.useWorktree !== false }
        : {}
    ),
  getWorkflowState: () => ipcRenderer.invoke('workflow:getState'),
  startWorkflow: (input) => ipcRenderer.invoke('workflow:start', input),
  cancelWorkflow: (runId) => ipcRenderer.invoke('workflow:cancel', runId),
  getWorkflowDiff: (runId) => ipcRenderer.invoke('workflow:getDiff', runId),
  getWorkflowDiffInfo: (runId) => ipcRenderer.invoke('workflow:getDiffInfo', runId),
  prepareWorkflowApply: (payload) => {
    const runId = typeof payload === 'string' ? payload : payload && payload.runId;
    return ipcRenderer.invoke('workflow:prepareApply', { runId });
  },
  applyWorkflow: (payload) => ipcRenderer.invoke('workflow:apply', payload),
  createTerminal: (config) => ipcRenderer.invoke('terminal:create', config),
  writeTerminal: (id, data) => ipcRenderer.send('terminal:input', { id, data }),
  resizeTerminal: (id, cols, rows) => ipcRenderer.send('terminal:resize', { id, cols, rows }),
  closeTerminal: (id) => ipcRenderer.send('terminal:close', id),
  onTerminalData: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('terminal:data', listener);
    return () => ipcRenderer.off('terminal:data', listener);
  },
  onTerminalExit: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('terminal:exit', listener);
    return () => ipcRenderer.off('terminal:exit', listener);
  },
  onMemoryUpdated: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('memory:updated', listener);
    return () => ipcRenderer.off('memory:updated', listener);
  },
  onWorkflowState: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('workflow:state', listener);
    return () => ipcRenderer.off('workflow:state', listener);
  },
  onWorkflowEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('workflow:event', listener);
    return () => ipcRenderer.off('workflow:event', listener);
  }
});