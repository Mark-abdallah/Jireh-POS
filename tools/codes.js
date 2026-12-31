// شباك إصدار أكواد التفعيل: عند صاحب البرنامج بس، ومش بيتشحن مع البرنامج
const { app, BrowserWindow, ipcMain, clipboard, Menu } = require('electron');
const os = require('node:os');
const path = require('node:path');
const { issue, issued } = require('./license');

// بيانات الشباك المؤقتة بعيد عن داتا البرنامج
app.setPath('userData', path.join(os.tmpdir(), 'jireh-codes'));
if (!app.requestSingleInstanceLock()) app.exit(0);

const actions = {
  issue: (args) => { const made = issue(args); clipboard.writeText(made.key); return made; },
  issued: () => issued(),
  copy: ({ text }) => clipboard.writeText(String(text)),
};
ipcMain.handle('do', (_e, name, args) => {
  try { return { data: Object.hasOwn(actions, name) ? actions[name](args || {}) : null }; } catch (e) { return { error: e.userMessage || String(e.message) }; }
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({ width: 860, height: 760, title: 'اكواد التفعيل', webPreferences: { preload: path.join(__dirname, 'codes-preload.js') } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'codes.html'));
});
app.on('window-all-closed', () => app.quit());
