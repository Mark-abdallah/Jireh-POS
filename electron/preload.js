const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pos', {
  call: async (name, args) => {
    const { data, error } = await ipcRenderer.invoke('api', name, args);
    if (error) throw new Error(error);
    return data;
  },
});
