const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gptSet', {
  // MCP 多实例管理
  listMcpInstances: () => ipcRenderer.invoke('mcp:list'),
  createMcpInstance: (input) => ipcRenderer.invoke('mcp:create', input),
  updateMcpInstance: (id, input) => ipcRenderer.invoke('mcp:update', id, input),
  deleteMcpInstance: (id) => ipcRenderer.invoke('mcp:delete', id),
  pickMcpWorkspace: (defaultPath) => ipcRenderer.invoke('mcp:pickWorkspace', defaultPath),
  findMcpPort: (preferred) => ipcRenderer.invoke('mcp:findPort', preferred),
  startMcpInstance: (id) => ipcRenderer.invoke('mcp:start', id),
  stopMcpInstance: (id) => ipcRenderer.invoke('mcp:stop', id),
  restartMcpInstance: (id) => ipcRenderer.invoke('mcp:restart', id),
  startMcpTunnel: (id) => ipcRenderer.invoke('mcp:startTunnel', id),
  stopMcpTunnel: (id) => ipcRenderer.invoke('mcp:stopTunnel', id),
  startAllMcp: () => ipcRenderer.invoke('mcp:startAll'),
  stopAllMcp: () => ipcRenderer.invoke('mcp:stopAll'),
  rotateMcpToken: (id) => ipcRenderer.invoke('mcp:rotateToken', id),
  openExtension: () => ipcRenderer.invoke('mcp:openExtension'),

  // 浏览器环境管理
  list: () => ipcRenderer.invoke('environments:list'),
  create: (input) => ipcRenderer.invoke('environments:create', input),
  update: (id, input) => ipcRenderer.invoke('environments:update', id, input),
  copy: (id) => ipcRenderer.invoke('environments:copy', id),
  setArchived: (id, archived) => ipcRenderer.invoke('environments:setArchived', id, archived),
  open: (id) => ipcRenderer.invoke('environments:open', id),
  wipe: (id) => ipcRenderer.invoke('environments:wipe', id),
  cleanCache: () => ipcRenderer.invoke('environments:cleanCache'),
  remove: (id) => ipcRenderer.invoke('environments:delete', id),
  importConfig: () => ipcRenderer.invoke('environments:import'),
  exportConfig: () => ipcRenderer.invoke('environments:export'),
  importSessions: () => ipcRenderer.invoke('environments:importSessions'),
  exportSessions: () => ipcRenderer.invoke('environments:exportSessions'),

  // 可扩展插件市场与多窗口工作台
  getPluginState: () => ipcRenderer.invoke('plugin:getState'),
  pickPluginDownloadDir: (defaultPath) => ipcRenderer.invoke('plugin:pickDownloadDir', defaultPath),
  setPluginDownloadDir: (dirPath) => ipcRenderer.invoke('plugin:setDownloadDir', dirPath),
  openPluginDownloadDir: (dirPath) => ipcRenderer.invoke('plugin:openDownloadDir', dirPath),
  openPluginsDir: () => ipcRenderer.invoke('plugin:openPluginsDir'),
  savePlugin: (input) => ipcRenderer.invoke('plugin:savePlugin', input),
  setPluginInstalled: (pluginId, installed) => ipcRenderer.invoke('plugin:setInstalled', pluginId, installed),
  deletePlugin: (pluginId) => ipcRenderer.invoke('plugin:deletePlugin', pluginId),
  refreshPluginStore: () => ipcRenderer.invoke('plugin:refreshStore'),
  installPluginFromStore: (pluginId) => ipcRenderer.invoke('plugin:installFromStore', pluginId),
  installPluginFromUrl: (directUrl) => ipcRenderer.invoke('plugin:installFromUrl', directUrl),
  updatePluginStoreSources: (rawSources) => ipcRenderer.invoke('plugin:updateStoreSources', rawSources),
  resetPluginStoreSources: () => ipcRenderer.invoke('plugin:resetStoreSources'),
  importPlugin: () => ipcRenderer.invoke('plugin:importPlugin'),
  exportPlugin: (pluginId) => ipcRenderer.invoke('plugin:exportPlugin', pluginId),
  openPluginFile: (filePath) => ipcRenderer.invoke('plugin:openFile', filePath),
  showPluginFileInFolder: (filePath) => ipcRenderer.invoke('plugin:showFileInFolder', filePath),
  runPluginImageBatch: (payload) => ipcRenderer.invoke('plugin:runImageBatch', payload),
  extractEnvironmentToken: (environmentId, options) => ipcRenderer.invoke('plugin:extractToken', environmentId, options),
  openPluginDevTools: (environmentIds) => ipcRenderer.invoke('plugin:openDevTools', environmentIds),
  saveConsoleLog: (textContent) => ipcRenderer.invoke('plugin:saveConsoleLog', textContent),
  onPluginImageProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('plugin:imageProgress', listener);
    return () => ipcRenderer.removeListener('plugin:imageProgress', listener);
  },
  onExternalConsoleResult: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('plugin:externalConsoleResult', listener);
    return () => ipcRenderer.removeListener('plugin:externalConsoleResult', listener);
  },
  onOAuthCallbackCaptured: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('plugin:oauthCallbackCaptured', listener);
    return () => ipcRenderer.removeListener('plugin:oauthCallbackCaptured', listener);
  },
  // KeepChatGPT 独立增强功能中心
  getKeepState: () => ipcRenderer.invoke('keep:getState'),
  updateKeepConfig: (patch) => ipcRenderer.invoke('keep:updateConfig', patch),
  resetKeepRules: () => ipcRenderer.invoke('keep:resetRules'),
  applyKeepToEnvironments: (payload) => ipcRenderer.invoke('keep:applyToEnvironments', payload),
  // 可配置 IP 自动时区对齐插件
  getRegionAlignConfig: () => ipcRenderer.invoke('region:getConfig'),
  updateRegionAlignConfig: (patch) => ipcRenderer.invoke('region:updateConfig', patch),
  resetRegionAlignConfig: () => ipcRenderer.invoke('region:resetConfig'),
  // 远端账号云登录与同步插件
  getRemoteAuthConfig: () => ipcRenderer.invoke('remoteAuth:getConfig'),
  updateRemoteAuthConfig: (patch) => ipcRenderer.invoke('remoteAuth:updateConfig', patch),
  resetRemoteAuthConfig: () => ipcRenderer.invoke('remoteAuth:resetConfig'),
  testRemoteAuthConnection: (overrideConfig) => ipcRenderer.invoke('remoteAuth:testConnection', overrideConfig),
  listRemoteAccounts: (options) => ipcRenderer.invoke('remoteAuth:listAccounts', options),
  pullRemoteAccountLogin: (options) => ipcRenderer.invoke('remoteAuth:pullLogin', options),
  pushEnvironmentToRemote: (environmentId, options) => ipcRenderer.invoke('remoteAuth:pushEnvironment', environmentId, options),
  createRemoteAccountDirect: (input) => ipcRenderer.invoke('remoteAuth:createAccount', input),
  deleteRemoteAccount: (remoteAccountId) => ipcRenderer.invoke('remoteAuth:deleteAccount', remoteAccountId),
  onRemoteAuthSyncEvent: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('remoteAuth:syncEvent', listener);
    return () => ipcRenderer.removeListener('remoteAuth:syncEvent', listener);
  },
});
