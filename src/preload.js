const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('capy', {
  init: () => ipcRenderer.invoke('init'),
  detectProviders: () => ipcRenderer.invoke('detect-providers'),
  refresh: id => ipcRenderer.invoke('refresh', id),
  saveProvider: (inst, secretPatch) => ipcRenderer.invoke('save-provider', inst, secretPatch),
  removeProvider: id => ipcRenderer.invoke('remove-provider', id),
  moveProvider: (id, dir) => ipcRenderer.invoke('move-provider', id, dir),
  savePrefs: prefs => ipcRenderer.invoke('save-prefs', prefs),
  onState: cb => ipcRenderer.on('state', (_e, s) => cb(s)),
  onIcons: cb => ipcRenderer.on('icons', (_e, m) => cb(m)),
  pickIcon: id => ipcRenderer.invoke('pick-icon', id),
  resetIcon: id => ipcRenderer.invoke('reset-icon', id),
  onConfig: cb => ipcRenderer.on('config', (_e, c) => cb(c)),
  barSize: w => ipcRenderer.send('bar-size', w),
  barClick: () => ipcRenderer.send('bar-click'),
  barMenu: () => ipcRenderer.send('bar-menu'),
  openLog: () => ipcRenderer.send('open-log'),
  testNotify: () => ipcRenderer.send('test-notify'),
  hide: () => ipcRenderer.send('hide'),
  quit: () => ipcRenderer.send('quit'),
  openUrl: url => ipcRenderer.send('open-url', url),
});
