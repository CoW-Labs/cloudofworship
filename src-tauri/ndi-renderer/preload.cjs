const {contextBridge,ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('cowNdi', {
  onScene(callback) {
    ipcRenderer.on('scene', (_event,scene) => callback(scene));
    ipcRenderer.send('ready');
  },
  playback(payload) { ipcRenderer.send('playback',payload); },
});
