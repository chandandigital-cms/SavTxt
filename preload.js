// The only door between the page and the vault. The page gets these few calls and nothing else:
// no file system, no Node, no keys.
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('vault', {
  status: call('vault:status'),
  create: call('vault:create'),
  unlock: call('vault:unlock'),
  lock: call('vault:lock'),
  saveNote: call('vault:save-note'),
  // used while the window is closing, when there is no time to wait for a promise
  saveNoteSync: (note) => ipcRenderer.sendSync('vault:save-note-sync', note),
  saveNotes: call('vault:save-notes'),
  deleteNotes: call('vault:delete-notes'),
  exportBackup: call('backup:export'),
  pickBackup: call('backup:pick'),
  restoreBackup: call('backup:restore'),
  revealFile: call('backup:reveal'),
  onBackupProgress: (fn) => ipcRenderer.on('backup:progress', (e, p) => fn(p)),
  saveFolders: call('vault:save-folders'),
  changePassword: call('vault:change-password'),
  reveal: call('vault:reveal'),
  pickUpdate: call('update:pick'),
  installUpdate: call('update:install'),
  onLockRequest: (fn) => ipcRenderer.on('vault:lock-now', () => fn()),
});
