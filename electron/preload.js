const { contextBridge, ipcRenderer } = require('electron');

const ask = async (channel, name, args) => {
  const { data, error } = await ipcRenderer.invoke(channel, name, args);
  if (error) throw new Error(error);
  return data;
};
contextBridge.exposeInMainWorld('pos', {
  call: (name, args) => ask('api', name, args),
  // معاينة الطباعة: البرنامج بيبعت الورقة، والشاشة بترد طباعة أو إغلاق
  onPreview: (fn) => {
    const listen = (_event, job) => fn(job);
    ipcRenderer.on('preview', listen);
    return () => ipcRenderer.removeListener('preview', listen);
  },
  preview: (action, args) => ask('preview', action, args),
  slow: (details) => ipcRenderer.send('slow', String(details).slice(0, 200)),
});
