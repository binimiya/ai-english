const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('aiEnglishSystem', {
  openSpeechSettings: () => ipcRenderer.invoke('system:open-speech-settings'),
})

contextBridge.exposeInMainWorld('aiEnglishUpdater', {
  info: () => ipcRenderer.invoke('update:info'),
  check: () => ipcRenderer.invoke('update:check'),
  download: () => ipcRenderer.invoke('update:download'),
  restart: () => ipcRenderer.invoke('update:restart'),
  onProgress: (cb) => {
    const listener = (_event, data) => cb(data)
    ipcRenderer.on('update:progress', listener)
    return () => ipcRenderer.removeListener('update:progress', listener)
  },
})
