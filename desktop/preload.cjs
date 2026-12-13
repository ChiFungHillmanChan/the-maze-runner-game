const { contextBridge, ipcRenderer } = require('electron');

// No file paths, native modules, credentials or raw IPC handles are exposed to page code.
const keys = new Set(ipcRenderer.sendSync('profile', 'keys'));
contextBridge.exposeInMainWorld('unsupervisedStorage', {
  getItem(key) {
    if (!keys.has(key)) return localStorage.getItem(key);
    return ipcRenderer.sendSync('profile', 'get', key);
  },
  setItem(key, raw) {
    if (!keys.has(key)) return localStorage.setItem(key, raw);
    if (!ipcRenderer.sendSync('profile', 'set', key, raw)) throw Error('Save failed');
  },
  removeItem(key) {
    if (!keys.has(key)) return localStorage.removeItem(key);
    if (!ipcRenderer.sendSync('profile', 'remove', key)) throw Error('Save removal failed');
  },
});
