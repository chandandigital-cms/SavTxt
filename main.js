const { app, BrowserWindow, Menu, shell, session, ipcMain, dialog, powerMonitor } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { Vault } = require('./vault');
const { verifyInstaller, isNewer } = require('./update');
const { writeBackup, readBackup, openBackup, restoreBackup } = require('./backup');

// dev and test runs only: keep test vaults away from the real one
if (!app.isPackaged && process.env.SAVTXT_DATA) app.setPath('userData', process.env.SAVTXT_DATA);
// dev and test runs only: answer file dialogs with this path, so tests can drive the real flows
const TEST_FILE = !app.isPackaged && process.env.SAVTXT_TEST_FILE;

async function askSavePath(options) {
  if (TEST_FILE) return TEST_FILE;
  const r = await dialog.showSaveDialog(win, options);
  return r.canceled ? null : r.filePath;
}
async function askOpenPath(options) {
  if (TEST_FILE) return TEST_FILE;
  const r = await dialog.showOpenDialog(win, { ...options, properties: ['openFile'] });
  return r.canceled ? null : r.filePaths[0];
}

// one window only; a second launch just focuses the first
if (!app.requestSingleInstanceLock()) app.quit();

// AppData\Roaming\SavTxt\vault: local to this PC, not inside OneDrive-synced Documents
const vault = new Vault(path.join(app.getPath('userData'), 'vault'));
let win = null;
let failedUnlocks = 0;

// ---------- vault calls from the page ----------
const fromApp = (e) => (e.senderFrame?.url || '').startsWith('file:');

function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    if (!fromApp(e)) throw new Error('DENIED');
    return fn(...args);
  });
}

handle('vault:status', () => ({ exists: vault.exists(), unlocked: vault.unlocked, version: app.getVersion() }));
handle('vault:create', async (pw) => { await vault.create(pw); return vault.loadAll(); });
// growing pause after wrong guesses, on top of scrypt's own cost
const passwordBackoff = () => new Promise((r) => setTimeout(r, Math.min(failedUnlocks, 10) * 500));

handle('vault:unlock', async (pw) => {
  await passwordBackoff();
  try {
    await vault.unlock(pw);
  } catch (err) {
    failedUnlocks++;
    throw err;
  }
  failedUnlocks = 0;
  return vault.loadAll();
});
handle('vault:lock', () => vault.lock());
handle('vault:save-note', (note) => vault.saveNote(note));
handle('vault:save-notes', (notes) => vault.saveNotes(notes));
handle('vault:delete-notes', (ids) => vault.deleteNotes(ids));
handle('vault:save-folders', (list) => vault.saveFolders(list));
handle('vault:change-password', (oldPw, newPw) => vault.changePassword(oldPw, newPw));
handle('vault:reveal', () => shell.openPath(vault.dir));

// ---------- backups ----------
let pendingBackup = null;
let backupBusy = false;
const producedFiles = new Set(); // only paths the app itself wrote may be shown in Explorer

async function oneAtATime(fn) {
  if (backupBusy) throw new Error('BUSY');
  backupBusy = true;
  try { return await fn(); } finally { backupBusy = false; }
}
const reportProgress = (label) => (done, total) => {
  if (win && !win.isDestroyed()) win.webContents.send('backup:progress', { label, done, total });
};
// preferences are plain settings; keep only simple values with simple names
const cleanPrefs = (p) => Object.fromEntries(Object.entries(p && typeof p === 'object' ? p : {})
  .filter(([k, v]) => /^\w{1,32}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof v))
  .slice(0, 32));

handle('backup:export', (prefs) => oneAtATime(async () => {
  if (!vault.unlocked) throw new Error('LOCKED');
  const day = new Date().toISOString().slice(0, 10);
  const file = await askSavePath({
    title: 'Save a SavTxt backup',
    defaultPath: path.join(app.getPath('documents'), `SavTxt backup ${day}.savtxt`),
    filters: [{ name: 'SavTxt backup', extensions: ['savtxt'] }],
  });
  if (!file) throw new Error('CANCELLED');
  const out = await writeBackup(file, vault, {
    prefs: cleanPrefs(prefs), appVersion: app.getVersion(), onProgress: reportProgress('Writing backup'),
  });
  producedFiles.add(out.file);
  return out;
}));

handle('backup:pick', () => oneAtATime(async () => {
  const file = await askOpenPath({
    title: 'Choose a SavTxt backup',
    filters: [{ name: 'SavTxt backup', extensions: ['savtxt'] }],
  });
  if (!file) throw new Error('CANCELLED');
  pendingBackup = null;
  pendingBackup = readBackup(file); // format, version and every checksum, before any password
  return { ...pendingBackup.summary, name: path.basename(file) };
}));

handle('backup:restore', ({ password, mode, prefs } = {}) => oneAtATime(async () => {
  if (!pendingBackup) throw new Error('NO_BACKUP');
  if (!vault.unlocked) throw new Error('LOCKED');
  await passwordBackoff();
  let data;
  try {
    data = await openBackup(pendingBackup, password);
    failedUnlocks = 0;
  } catch (err) {
    if (err.message === 'WRONG_PASSWORD') failedUnlocks++;
    throw err;
  }
  const report = await restoreBackup(vault, data, mode, {
    recoveryDir: path.join(vault.dir, 'recovery'),
    prefs: cleanPrefs(prefs),
    appVersion: app.getVersion(),
    onProgress: reportProgress('Restoring notes'),
  });
  pendingBackup = null;
  if (report.recoveryFile) producedFiles.add(report.recoveryFile);
  return { report, data: vault.loadAll(), prefs: mode === 'replace' ? cleanPrefs(data.prefs) : null };
}));

handle('backup:reveal', (file) => {
  if (producedFiles.has(file)) shell.showItemInFolder(file);
});

// ---------- signed offline updates ----------
let pendingUpdate = null;

handle('update:pick', async () => {
  const src = await askOpenPath({
    title: 'Choose a SavTxt update',
    filters: [{ name: 'SavTxt installer', extensions: ['exe'] }],
  });
  if (!src) throw new Error('CANCELLED');
  let info;
  try { info = JSON.parse(fs.readFileSync(src + '.sig', 'utf8')); } catch { throw new Error('NO_SIGNATURE'); }

  // check a private copy, so the file cannot be swapped between the check and the install
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'savtxt-update-'));
  const copy = path.join(dir, 'SavTxt-Setup.exe');
  try {
    fs.copyFileSync(src, copy);
    const version = await verifyInstaller(copy, info, fs.readFileSync(path.join(__dirname, 'update-pub.pem'), 'utf8'));
    if (!isNewer(version, app.getVersion())) throw new Error('NOT_NEWER');
    pendingUpdate = { file: copy, version };
    return { current: app.getVersion(), version };
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
});

handle('update:install', () => {
  if (!pendingUpdate) throw new Error('NO_UPDATE');
  vault.lock();
  spawn(pendingUpdate.file, [], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.quit(), 300);
});

ipcMain.on('vault:save-note-sync', (e, note) => {
  try {
    if (!fromApp(e)) throw new Error('DENIED');
    vault.saveNote(note);
    e.returnValue = true;
  } catch {
    e.returnValue = false;
  }
});

// Windows lock or sleep: let the page save, then lock. Force it if the page does not answer.
function requestLock() {
  if (!vault.unlocked || !win) return;
  win.webContents.send('vault:lock-now');
  setTimeout(() => {
    if (vault.unlocked) { vault.lock(); win.reload(); }
  }, 3000);
}

async function openLink(url) {
  if (!/^(https?:|mailto:)/i.test(url)) return;
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Open in browser', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: 'Open this link in your web browser?',
    detail: url,
  });
  if (response === 0) shell.openExternal(url);
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);

  // fully offline: the app itself may load nothing from the network, ever
  session.defaultSession.webRequest.onBeforeRequest((d, cb) =>
    cb({ cancel: !/^(file|data|blob|devtools):/i.test(d.url) }));
  // no camera, mic or location; only clipboard writes for the Copy button
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'));

  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 520,
    minHeight: 500,
    title: 'SavTxt',
    backgroundColor: '#0f0f10',
    // the multi-size .ico gives Windows a sharp title bar and taskbar icon at every scale
    icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      devTools: !app.isPackaged,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    openLink(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:')) return;
    e.preventDefault();
    openLink(url);
  });

  // Electron has no right-click menu by default
  win.webContents.on('context-menu', (e, p) => {
    const items = p.dictionarySuggestions.slice(0, 5).map((s) => ({ label: s, click: () => win.webContents.replaceMisspelling(s) }));
    if (items.length) items.push({ type: 'separator' });
    items.push(
      { role: 'cut', enabled: p.editFlags.canCut },
      { role: 'copy', enabled: p.editFlags.canCopy },
      { role: 'paste', enabled: p.editFlags.canPaste },
      { type: 'separator' },
      { role: 'selectAll' }
    );
    Menu.buildFromTemplate(items).popup();
  });

  powerMonitor.on('lock-screen', requestLock);
  powerMonitor.on('suspend', requestLock);

  win.loadFile(path.join(__dirname, 'index.html'));

  app.on('second-instance', () => {
    if (win.isMinimized()) win.restore();
    win.focus();
  });
});

app.on('before-quit', () => vault.lock());
app.on('window-all-closed', () => app.quit());
