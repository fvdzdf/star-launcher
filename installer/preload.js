const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  win: a => ipcRenderer.send('win', a),
  info: () => ipcRenderer.invoke('inst:info'),
  free: d => ipcRenderer.invoke('inst:free', d),
  pick: d => ipcRenderer.invoke('inst:pick', d),
  install: o => ipcRenderer.invoke('inst:install', o),
  launch: e => ipcRenderer.send('inst:launch', e),
  openDir: d => ipcRenderer.send('inst:open', d),
  onProg: cb => ipcRenderer.on('prog', (_, m) => cb(m))
});
