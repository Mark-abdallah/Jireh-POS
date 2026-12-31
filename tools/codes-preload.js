const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('codes', { do: (name, args) => ipcRenderer.invoke('do', name, args) });
