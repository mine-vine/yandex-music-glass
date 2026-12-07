const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  act: (what) => ipcRenderer.send('act', what),
  seek: (fraction) => ipcRenderer.send('seek', fraction),
  volume: (delta) => ipcRenderer.send('volume', delta),
  compact: () => ipcRenderer.send('compact'),
  scale: (dir) => ipcRenderer.send('scale', dir),
  blur: () => ipcRenderer.send('blur'),
  drag: (phase, dx, dy) => ipcRenderer.send('drag', phase, dx, dy),
  close: () => ipcRenderer.send('close'),
  onState: (cb) => ipcRenderer.on('state', (_, s) => cb(s)),
  onMode: (cb) => ipcRenderer.on('mode', (_, m) => cb(m)),
});
