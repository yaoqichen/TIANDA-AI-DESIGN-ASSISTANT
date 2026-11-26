const { contextBridge, ipcRenderer } = require('electron');
const token = process.argv.find(value => value.startsWith('--tianda-token='))?.split('=')[1] || '';
contextBridge.exposeInMainWorld('tianda', {
  token,
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (value) => ipcRenderer.invoke('settings:save', value),
});
