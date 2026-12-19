const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('./db');
const { createApi, localDate } = require('./api');
const { importWorkbook, importPreps, exportReport } = require('./excel');
const receipts = require('./receipts');
const QRCode = require('qrcode');
const crypto = require('node:crypto');
const os = require('node:os');
const { createServer } = require('./server');
const license = require('./license');

let win;
let db;
let api;
// gate: البرنامج مش متفعّل على الجهاز ده، فمفيش غير شاشة التفعيل. licensed: بيانات الترخيص
let gate = null;
let licensed = null;

// JIREH_DATA_DIR للتجربة من غير ما نلمس بيانات المحل
app.setPath('userData', process.env.JIREH_DATA_DIR || path.join(app.getPath('appData'), 'JirehPOS'));
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });

// التحديث: لو الإصدار اتغير، بناخد نسخة من البيانات قبل ما الإصدار الجديد يعدّل في شكلها
function backupBeforeUpdate(file) {
  if (!fs.existsSync(file)) return;
  const { DatabaseSync } = require('node:sqlite');
  const old = new DatabaseSync(file);
  try {
    const row = old.prepare("SELECT value FROM settings WHERE key='appVersion'").get();
    const from = row?.value || 'قديم';
    if (from === app.getVersion()) return;
    const dir = path.join(app.getPath('userData'), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, `before-update-${from}-to-${app.getVersion()}-${Date.now()}.db`);
    old.prepare('VACUUM INTO ?').run(target);
  } catch (e) {
    console.error('backup before update', e);
  } finally {
    old.close();
  }
}

function dailyBackup() {
  const dir = path.join(app.getPath('userData'), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `jireh-${localDate()}.db`);
  if (!fs.existsSync(file)) db.prepare('VACUUM INTO ?').run(file);
  fs.readdirSync(dir).filter((f) => /^jireh-.*\.db$/.test(f)).sort().slice(0, -30)
    .forEach((f) => fs.unlinkSync(path.join(dir, f)));
}

const sendToPrinter = (contents, printer, pageSize, landscape = false) => new Promise((resolve, reject) => {
  contents.print({ silent: !!printer, deviceName: printer || undefined, landscape, ...(pageSize ? { pageSize } : { margins: { marginType: 'none' } }) },
    (ok, reason) => (ok || reason === 'Print job canceled' ? resolve() : reject(new Error(reason))));
});

// شريط المعاينة: روابط عادية علشان الصفحة من غير جافاسكريبت، ومبيتطبعش
const PREVIEW_BAR = `<style>.pv{position:fixed;top:0;left:0;right:0;display:flex;gap:8px;justify-content:center;padding:8px;background:#3b2a20}
.pv a{color:#fff;background:#9a4429;padding:8px 22px;border-radius:8px;text-decoration:none;font:600 15px Tahoma}.pv a.no{background:#777}
@media screen{body{padding-top:62px!important}}@media print{.pv{display:none!important}}</style>
<div class="pv"><a href="https://jireh.invalid/print">🖨️ طباعة</a><a class="no" href="https://jireh.invalid/close">إغلاق</a></div>`;

// preview: الطباعة اللي من الكاشير بتتعرض الأول. طلبات التابلت والموبايل بتتطبع على طول
async function printHtml(html, printer, pageSize, preview = true, landscape = false) {
  const wide = pageSize === 'A4';
  const page = new BrowserWindow({
    show: false, title: 'معاينة الطباعة', width: wide ? (landscape ? 1220 : 900) : 430, height: 760, parent: preview ? win : undefined, modal: preview,
    webPreferences: { javascript: false },
  });
  page.removeMenu();
  try {
    const content = preview ? html.replace(/(<\/style>)(?![\s\S]*<\/style>)/, `$1${PREVIEW_BAR}`) : html;
    await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(content)}`);
    if (!preview) return await sendToPrinter(page.webContents, printer, pageSize, landscape);
    await new Promise((resolve, reject) => {
      page.on('closed', resolve);
      page.webContents.on('will-navigate', (e, url) => {
        e.preventDefault();
        if (url.endsWith('/close')) return page.close();
        sendToPrinter(page.webContents, printer, pageSize, landscape).then(() => page.close(), reject);
      });
      page.show();
    });
  } finally {
    if (!page.isDestroyed()) page.destroy();
  }
}

// عناوين الشبكة اللي الموبايل يقدر يوصلها، الواي فاي الأول (169.254 معناها مفيش شبكة)
const lanAddresses = () => Object.entries(os.networkInterfaces())
  .flatMap(([name, list]) => list.filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => ({ ip: i.address, rank: /wi-?fi|wlan|wireless/i.test(name) ? 0 : 1 })))
  .sort((a, b) => a.rank - b.rank)
  .map((i) => i.ip);

// لازم حد داخل، ولو العملية ليها صلاحية لازم تكون مفتوحة له (واحدة من اللي متحددة تكفي)
const requireUser = (...features) => {
  const user = api.currentUser();
  if (!user || (features.length && !features.some((f) => api.can(f)))) {
    throw Object.assign(new Error(), { userMessage: 'مش مسموح لك بالعملية دي — صاحب البيزنس يقدر يفتحها من الصلاحيات' });
  }
};

let server = null;
let serverError = '';
let lastPhone = null;
const portOf = (settings) => Number(settings.port) || 8080;
const readSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));

// طلب من التابلت أو الموبايل متطبعش: ننبه الكاشير
async function printRemoteKitchen(order, items) {
  try {
    await printKitchen(order, items);
  } catch (e) {
    api.flag(`تيكت المطبخ متطبعش — أوردر #${order.id}${order.table_no ? ` ترابيزة ${order.table_no}` : ''}`);
    throw e;
  }
}

function printKitchen(order, items) {
  const settings = readSettings();
  items = api.withIngredients(items);
  const printer = settings.kitchenPrinter || settings.cashierPrinter;
  // من غير طابعة متحددة هيفتح نافذة طباعة على الكاشير ويعلّق التابلت
  if (!printer) throw new Error('no kitchen printer');
  return printHtml(receipts.kitchen(order, items, settings), printer, undefined, false);
}

// تشغيل أو إيقاف سيرفر التابلت حسب الإعدادات
function syncServer() {
  const settings = readSettings();
  server?.close();
  server?.closeAllConnections();
  server = null;
  serverError = '';
  if (settings.tablets !== '1') return;
  server = createServer({ api, dist: path.join(__dirname, '..', 'dist'), printKitchen: printRemoteKitchen });
  // آخر جهاز من برّه اتصل، علشان نعرف الموبايل بيوصل ولا لأ
  server.on('connection', (socket) => {
    const ip = String(socket.remoteAddress).replace('::ffff:', '');
    const own = Object.values(os.networkInterfaces()).flat().some((i) => i.address === ip);
    if (!own && ip !== '::1') lastPhone = { ip, at: new Date().toLocaleTimeString('ar-EG') };
  });
  server.on('error', (e) => { serverError = e.code === 'EADDRINUSE' ? 'المنفذ مستخدم من برنامج تاني — غيّر رقمه' : e.message; });
  server.listen(portOf(settings), '0.0.0.0');
}

// عمليات محتاجة Electron (طباعة وملفات)
const native = {
  async print({ kind, orderId, items, shift, id }) {
    if (['salary', 'rent'].includes(kind)) requireUser('payroll_view');
    else requireUser();
    const settings = api.call('settings');
    if (kind === 'daily') return printHtml(receipts.daily(api.call('dayReport', { shiftId: id }), settings), settings.a4Printer, 'A4');
    if (kind === 'daySlip') return printHtml(receipts.daySlip(api.call('dayReport', { shiftId: id }), settings), settings.cashierPrinter);
    if (kind === 'shift') return printHtml(receipts.shift(shift, settings), settings.cashierPrinter);
    if (kind === 'salary') return printHtml(receipts.salary(api.call('payroll').salaries.find((r) => r.id === id), settings), settings.cashierPrinter);
    if (kind === 'rent') return printHtml(receipts.rent(api.call('payroll').rents.find((r) => r.id === id), settings), settings.cashierPrinter);
    const order = api.call('order', { id: orderId });
    if (kind === 'customer') {
      await printHtml(receipts.customer(order, settings), settings.cashierPrinter);
      if (order.status === 'open') api.call('markBilled', { orderId });
      return undefined;
    }
    const title = kind === 'void' ? 'إلغاء' : 'المطبخ';
    return printHtml(receipts.kitchen(order, api.withIngredients(items), settings, title), settings.kitchenPrinter || settings.cashierPrinter);
  },
  network() {
    requireUser('settings');
    const port = portOf(readSettings());
    const urls = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${port}`);
    return { running: !!server?.listening, error: serverError, urls };
  },
  async qrCodes() {
    requireUser('settings');
    const settings = readSettings();
    const ips = lanAddresses();
    const ip = ips.includes(settings.hostIp) ? settings.hostIp : ips[0];
    if (!ip) throw Object.assign(new Error(), { userMessage: 'الجهاز مش متوصل بشبكة' });
    const base = `http://${ip}:${portOf(settings)}/`;
    const make = async (title, hint, url) => ({ title, hint, url, img: await QRCode.toDataURL(url, { margin: 1, width: 500 }) });
    return {
      ips,
      ip,
      running: !!server?.listening,
      lastPhone,
      tables: await Promise.all(api.call('tableKeys').map((t) => make(`ترابيزة ${t.table}`, 'اتصل بواي فاي المحل وصوّر الكود واطلب', `${base}?t=${t.table}&k=${t.key}`))),
      staff: [await make('دخول الفريق', 'اختار اسمك واكتب الرقم السري — من الموبايل أو التابلت', base),
        await make('الحضور والإجازات', 'سجّل دخولك وخروجك واطلب إجازتك', `${base}?page=attendance`)],
    };
  },
  // تقرير الفترة: A4 (بالعرض لو الجدول عريض) أو على ورق الريسيت
  async printReport({ paper, doc }) {
    requireUser('reports', 'employees');
    const settings = api.call('settings');
    if (paper === 'slip') return printHtml(receipts.reportSlip(doc, settings), settings.cashierPrinter);
    const landscape = doc.tables.some((t) => t.headers.length + (t.bars ? 1 : 0) > 8);
    return printHtml(receipts.reportA4(doc, settings, landscape), settings.a4Printer, 'A4', true, landscape);
  },
  async openQr({ url }) {
    const codes = await native.qrCodes();
    // بنفتح روابط الأكواد بس
    if ([...codes.tables, ...codes.staff].some((c) => c.url === url)) await shell.openExternal(url);
  },
  async printQr({ kind }) {
    const codes = await native.qrCodes();
    const settings = readSettings();
    await printHtml(receipts.qrSheet(kind === 'staff' ? codes.staff : codes.tables, settings), settings.a4Printer, 'A4');
  },
  async printers() {
    requireUser('settings');
    return (await win.webContents.getPrintersAsync()).map((p) => p.name);
  },
  async importSheet() {
    requireUser('settings');
    const picked = await dialog.showOpenDialog(win, { filters: [{ name: 'Excel', extensions: ['xlsx'] }], properties: ['openFile'] });
    if (picked.canceled) return null;
    db.prepare('VACUUM INTO ?').run(path.join(app.getPath('userData'), 'backups', `before-import-${Date.now()}.db`));
    const result = await importWorkbook(db, picked.filePaths[0]);
    // التحضيرات بتتقري مرة واحدة بس (القراية التانية كانت هتكرر مكوناتها)
    if (!db.prepare('SELECT 1 FROM preps LIMIT 1').get()) result.preps = await importPreps(db, picked.filePaths[0]);
    api.log('استيراد من الشيت', `${result.products} منتج`);
    return result;
  },
  async exportReport({ from, to }) {
    const report = api.call('report', { from, to });
    const picked = await dialog.showSaveDialog(win, { defaultPath: `تقرير-${from}-${to}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (picked.canceled) return null;
    const { salaries, rents } = api.call('payroll');
    await exportReport({ ...report, salaries, rents }, picked.filePath);
    return picked.filePath;
  },
  // ملف فاضي بنفس شكل شيت المنيو، المحل يملاه ويستورده
  async saveTemplate() {
    requireUser('settings');
    const picked = await dialog.showSaveDialog(win, { defaultPath: 'قالب-المنيو.xlsx', filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (picked.canceled) return null;
    fs.copyFileSync(path.join(__dirname, '..', 'seed', 'template.xlsx'), picked.filePath);
    return picked.filePath;
  },
  // استرجاع نسخة: بنحفظ الوضع الحالي الأول، ونبدّل الملف، والبرنامج يفتح تاني
  async restore() {
    requireUser('settings');
    const dir = path.join(app.getPath('userData'), 'backups');
    const picked = await dialog.showOpenDialog(win, { defaultPath: dir, filters: [{ name: 'Backup', extensions: ['db'] }], properties: ['openFile'] });
    if (picked.canceled) return null;
    const file = picked.filePaths[0];
    const target = path.join(app.getPath('userData'), 'jireh.db');
    if (path.resolve(file).toLowerCase() === target.toLowerCase()) throw Object.assign(new Error(), { userMessage: 'اختار ملف نسخة احتياطية، مش ملف البرنامج نفسه' });
    let check;
    try {
      const { DatabaseSync } = require('node:sqlite');
      check = new DatabaseSync(file, { readOnly: true });
      const tables = check.prepare("SELECT count(*) AS c FROM sqlite_master WHERE type='table' AND name IN ('users','orders','settings','products')").get().c;
      if (tables !== 4 || !check.prepare('SELECT 1 FROM users LIMIT 1').get()) throw new Error('not ours');
    } catch {
      throw Object.assign(new Error(), { userMessage: 'الملف ده مش نسخة احتياطية من البرنامج' });
    } finally {
      check?.close();
    }
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['استرجاع', 'إلغاء'], defaultId: 1, cancelId: 1, title: 'استرجاع نسخة احتياطية',
      message: `استرجاع "${path.basename(file)}"؟`,
      detail: 'أي حاجة اتسجلت بعد وقت النسخة دي هتتشال. هنحفظ نسخة من الوضع الحالي الأول علشان لو احتجتها، والبرنامج هيقفل ويفتح تاني لوحده.',
    });
    if (response !== 0) return null;
    fs.mkdirSync(dir, { recursive: true });
    db.prepare('VACUUM INTO ?').run(path.join(dir, `before-restore-${Date.now()}.db`));
    server?.close();
    db.close();
    for (const ext of ['-wal', '-shm']) fs.rmSync(target + ext, { force: true });
    fs.copyFileSync(file, target);
    app.relaunch();
    app.exit(0);
    return true;
  },
  licenseInfo() {
    requireUser('settings');
    return { ...licensed, version: app.getVersion() };
  },
  async backup() {
    requireUser('settings');
    const picked = await dialog.showSaveDialog(win, { defaultPath: `jireh-backup-${localDate()}.db`, filters: [{ name: 'Backup', extensions: ['db'] }] });
    if (picked.canceled) return null;
    fs.rmSync(picked.filePath, { force: true });
    db.prepare('VACUUM INTO ?').run(picked.filePath);
    api.log('نسخة احتياطية', picked.filePath);
    return picked.filePath;
  },
};

ipcMain.handle('api', async (_event, name, args) => {
  try {
    if (gate) {
      if (name === 'licenseStatus') return { data: gate };
      if (name !== 'activate') return { error: 'البرنامج محتاج تفعيل' };
      await license.activate(app.getPath('userData'), args?.key || '');
      setTimeout(() => { app.relaunch(); app.exit(0); }, 1500);
      return { data: true };
    }
    const data = Object.hasOwn(native, name) ? await native[name](args || {}) : api.call(name, args || {});
    if (name === 'saveSettings') syncServer();
    return { data };
  } catch (e) {
    console.error(e);
    return { error: e.userMessage || `حصل خطأ: ${e.message}` };
  }
});

function openWindow(search) {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1366,
    height: 800,
    show: false,
    title: 'Jireh POS',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.maximize();
  win.show();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (url.split(/[?#]/)[0] !== win.webContents.getURL().split(/[?#]/)[0]) e.preventDefault(); });
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), search ? { search } : undefined);
}

app.whenReady().then(async () => {
  // من غير ترخيص للجهاز ده: لا بيانات ولا سيرفر للموبايل، شاشة التفعيل بس
  const lic = await license.check(app.getPath('userData'));
  if (!lic.ok) {
    gate = lic;
    openWindow('activate');
    return;
  }
  licensed = lic;
  backupBeforeUpdate(path.join(app.getPath('userData'), 'jireh.db'));
  db = openDb(path.join(app.getPath('userData'), 'jireh.db'));
  db.prepare("INSERT INTO settings VALUES ('appVersion', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(app.getVersion());
  const photoDir = path.join(app.getPath('userData'), 'attendance');
  fs.mkdirSync(photoDir, { recursive: true });
  api = createApi(db, {
    save: (dataUrl) => {
      const name = `${localDate()}-${crypto.randomBytes(6).toString('hex')}.jpg`;
      fs.writeFileSync(path.join(photoDir, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
      return name;
    },
    read: (name) => {
      try {
        return `data:image/jpeg;base64,${fs.readFileSync(path.join(photoDir, path.basename(name)), 'base64')}`;
      } catch {
        return null;
      }
    },
  });
  // المحل اللي كان شغال قبل ما الشعار يبقى متغير بياخد شعاره القديم مرة واحدة.
  // المحل الجديد بيبدأ فاضي ويحط اسمه وشعاره ومنيوه بنفسه
  if (!db.prepare("SELECT 1 FROM settings WHERE key='logo'").get()) {
    const existing = db.prepare('SELECT 1 FROM users LIMIT 1').get();
    db.prepare('INSERT INTO settings VALUES (?,?)').run('logo', existing ? receipts.LOGO : '');
    if (existing) db.prepare("INSERT INTO settings VALUES ('cafeName','Jireh') ON CONFLICT(key) DO NOTHING").run();
  }
  dailyBackup();
  syncServer();
  openWindow();
});

app.on('window-all-closed', () => app.quit());
