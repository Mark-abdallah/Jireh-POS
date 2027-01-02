const { app, BrowserWindow, ipcMain, dialog, Menu, shell, safeStorage, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('./db');
const { createApi, localDate } = require('./api');
const { readAdmin } = require('./admin');
const { importWorkbook, importPreps, exportReport, exportCount, readCount, exportSales, exportTables, exportRecipes, readRecipes, recipeFile } = require('./excel');
const receipts = require('./receipts');
const crypto = require('node:crypto');
const os = require('node:os');
const { createServer, createGate } = require('./server');
const { openTunnel, phoneKey } = require('./tunnel');
const { createRemote, makeCode, readCode } = require('./remote');
const { createStore, RELAY } = require('./connection');
const { askPhone } = require('./phone-activation');
const cloud = require('./cloud-copy');
const restore = require('./restore');
const { explain } = require('./errors');
const { labelOf } = require('./audit');
const { simple } = require('./plain-text');
const createProblems = require('./problems');
const license = require('./license');
const createUpdate = require('./update');
const daily = require('./daily-copy');
const backups = require('./backup-job');

let win;
let db;
let api;
let photos;
let store;
let gate;
let mode = ''; // main: جهاز الكافيه، remote: متوصل من بعيد، copy: آخر نسخة للعرض، new: لسه متحددش
let copyAt = null;
// locked: البرنامج مش متفعّل على الجهاز ده، فمفيش غير شاشة التفعيل. licensed: بيانات الترخيص
let locked = null;
let licensed = null;

// نسخة التجربة (scripts/dev-build.js): داتا ومنفذ لوحدها، فتشتغل جنب نسخة الكافيه على نفس الجهاز
const DEV = require('../package.json').channel === 'dev';
// JIREH_DATA_DIR للتجربة من غير ما نلمس بيانات الكافيه
app.setPath('userData', process.env.JIREH_DATA_DIR || path.join(app.getPath('appData'), DEV ? 'JirehPOS-Dev' : 'JirehPOS'));
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });

// النسخة اليومية: واحدة جنب الداتا وواحدة مشفرة لفولدر Google Drive، كل واحدة مرة في اليوم.
// بنبص كل دقيقة لو الميعاد جه. اللي متاخدتش بتتجرب تاني كل 10 دقايق لحد ما تتاخد
const liveFile = () => path.join(app.getPath('userData'), 'jireh.db');
const tried = {};
const running = new Set();
function dailyCopy() {
  if (mode !== 'main' || !db) return;
  const dir = app.getPath('userData');
  const at = db.prepare("SELECT value FROM settings WHERE key='backupAt'").get()?.value;
  const cloudSet = store.read().copy;
  const turn = async (name, taken, job) => {
    if (running.has(name) || Date.now() - (tried[name] || 0) < 10 * 60 * 1000 || !daily.due(new Date(), at, taken)) return;
    running.add(name);
    try { await job(); tried[name] = 0; } catch (e) {
      tried[name] = Date.now();
      problems?.write(`${name} متاخدتش`, e.userMessage || e.message);
    } finally { running.delete(name); }
  };
  turn('النسخة اليومية', daily.last(dir), () => backups.toFile(liveFile(), path.join(dir, daily.FILE)));
  if (cloudSet?.dir) turn('نسخة Google Drive', Date.parse(cloudSet.at) || 0, cloudCopy);
}

// نسخة بتاريخ كل يوم في فولدر backups، آخر 30
function dailyBackup() {
  backups.toFile(liveFile(), path.join(app.getPath('userData'), 'backups', `jireh-${localDate()}.db`), { once: true, keep: { prefix: 'jireh-', count: 30 } })
    .catch((e) => problems?.write('نسخة فولدر backups متاخدتش', e.message));
}

// طابعة واقفة أو مش متوصلة ممكن متردش خالص: بعد 20 ثانية بنقول إنها مطبعتش بدل ما الشاشة تستنى
const within = (job, ms = 20000) => {
  let timer;
  return Promise.race([job, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('printer timeout')), ms); })]).finally(() => clearTimeout(timer));
};

const sendToPrinter = (contents, printer, pageSize, landscape = false) => new Promise((resolve, reject) => {
  // ورق الريسيت بمقاس الرول المتحدد في الطابعة. من غيرها Electron بيعتبره A4 والكلام بيقع بره الرول، فالورقة بتطلع فاضية
  contents.print({ silent: !!printer, deviceName: printer || undefined, landscape, ...(pageSize ? { pageSize } : { usePrinterDefaultPageSize: true, margins: { marginType: 'none' } }) },
    (ok, reason) => (ok || reason === 'Print job canceled' ? resolve() : reject(new Error(reason))));
});

// المعاينة بتظهر جوه البرنامج نفسه (PrintPreview.jsx). ممنوع نافذة بتقفل اللي وراها، كانت بتقفل البرنامج كله لحد ما تتقفل
const previews = new Map(); // رقم المعاينة → الورقة واللي مستنيها
let previewCount = 0;

// ورقة مخفية بتتطبع على طابعة متحددة، من غير أي شباك
async function printNow(html, printer, pageSize, landscape = false, ms = 20000) {
  const page = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await within(sendToPrinter(page.webContents, printer, pageSize, landscape), ms);
  } finally {
    if (!page.isDestroyed()) page.destroy();
  }
}

// preview: الطباعة اللي من الكاشير بتتعرض الأول. طلبات التابلت والموبايل بتتطبع على طول
// quiet: سطر صغير بدل المعاينة، لحد ما الكاشير يفتحها
async function printHtml(html, printer, pageSize, { preview = true, landscape = false, quiet = false, title = '' } = {}) {
  html = simple(html);
  if (!preview) return printNow(html, printer, pageSize, landscape);
  previewCount += 1;
  const id = previewCount;
  return new Promise((resolve) => {
    previews.set(id, { html, pageSize, landscape, resolve });
    win.webContents.send('preview', { id, html, printer: printer || '', wide: pageSize === 'A4', landscape, quiet, title: simple(title) });
  });
}
const closePreviews = () => { for (const p of previews.values()) p.resolve(); previews.clear(); };

const previewActions = {
  async printers() {
    const list = await win.webContents.getPrintersAsync();
    return { names: list.map((p) => p.name), main: list.find((p) => p.isDefault)?.name || '' };
  },
  async print({ id, printer }) {
    const p = previews.get(id);
    if (!p) refuse('المعاينة دي اتقفلت — اطبع من جديد');
    if (!printer) refuse('اختار الطابعة');
    try {
      await printNow(p.html, String(printer), p.pageSize, p.landscape, 90000);
    } catch (e) {
      console.error(e);
      refuse(`الورقة متطبعتش على ${printer} — اتأكد إن الطابعة شغالة ومتوصلة`);
    }
    previews.delete(id);
    p.resolve();
  },
  close({ id }) {
    previews.get(id)?.resolve();
    previews.delete(id);
  },
};
ipcMain.handle('preview', async (_event, action, args) => {
  try {
    if (!Object.hasOwn(previewActions, action)) refuse('عملية غير معروفة');
    return { data: await previewActions[action](args || {}) };
  } catch (e) {
    return { error: explain(e, 'print') };
  }
});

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
    throw Object.assign(new Error(), { userMessage: 'مش مسموح لك بالعملية دي — الأدمن يقدر يفتحها من الصلاحيات' });
  }
};

let server = null;
let serverError = '';
let lastPhone = null;
const portOf = (settings) => (Number(settings.port) || 8080) + (DEV ? 1 : 0);
const readSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));

// طلب من التابلت أو الموبايل متطبعش: ننبه الكاشير
async function printRemoteKitchen(order, items, title) {
  try {
    await printKitchen(order, items, title);
  } catch (e) {
    api.flag(`تيكت المطبخ متطبعش — أوردر #${order.id}${order.table_no ? ` ترابيزة ${order.table_no}` : ''}`);
    throw e;
  }
}

function printKitchen(order, items, title) {
  const settings = readSettings();
  items = api.withIngredients(items);
  if (!items.length) return undefined;
  const printer = settings.kitchenPrinter || settings.cashierPrinter;
  // من غير طابعة متحددة هيفتح نافذة طباعة على الكاشير ويعلّق التابلت
  if (!printer) throw new Error('no kitchen printer');
  return printHtml(receipts.kitchen(order, items, settings, title), printer, undefined, { preview: false });
}

// تشغيل أو إيقاف سيرفر التابلت حسب الإعدادات
function syncServer() {
  const settings = readSettings();
  server?.close();
  server?.closeAllConnections();
  server = null;
  serverError = '';
  if (settings.tablets !== '1') return;
  server = createServer({ api, dist: path.join(__dirname, '..', 'dist'), gate });
  // آخر جهاز من برّه اتصل، علشان نعرف الموبايل بيوصل ولا لأ
  server.on('connection', (socket) => {
    const ip = String(socket.remoteAddress).replace('::ffff:', '');
    const own = Object.values(os.networkInterfaces()).flat().some((i) => i.address === ip);
    if (!own && ip !== '::1') lastPhone = { ip, at: new Date().toLocaleTimeString('ar-EG') };
  });
  server.on('error', (e) => { serverError = e.code === 'EADDRINUSE' ? 'المنفذ مستخدم من برنامج تاني — غيّر رقمه' : explain(e); });
  server.listen(portOf(settings), '0.0.0.0');
}

// الدخول من بعيد: اتصال واحد بالوسيط طول ما الإعداد مفتوح
let tunnel = null;
// لينك الترابيزة بيفتح من باقة الموبايل
const guestOnline = () => { const s = readSettings(); return s.guestOnline === '1' && s.guestOrders === '1'; };
// كود الفريق بيفتح من أي مكان بالنت، إلا لو اتقفل من «الموبايل والتابلت». الحضور بيفضل على شبكة الكافيه بس
const staffOnline = () => { const s = readSettings(); return s.tablets === '1' && s.staffOnline !== '0'; };
const tunnelNeeds = () => `${guestOnline()} ${staffOnline()}`;
let needs = '';
function syncTunnel() {
  needs = tunnelNeeds();
  tunnel?.close();
  tunnel = null;
  const staff = !!store.read().host?.on;
  const guest = guestOnline();
  const phones = staffOnline();
  if (!staff && !guest && !phones) return;
  const host = store.host();
  if (host.relay) tunnel = openTunnel({ ...host, gate, staff, guest, phones });
}

// نسخة Google Drive. وقت آخر نسخة بيتحفظ على الجهاز، فلو البرنامج اتقفل بيعرف إنها فاتت
const copy = { error: '', failing: 0 };
async function cloudCopy() {
  const { dir, pass } = store.read().copy || {};
  try {
    const secret = store.open(pass);
    if (!secret) throw Object.assign(new Error(), { userMessage: 'كلمة سر النسخة محتاجة تتكتب تاني على الجهاز ده' });
    await backups.toDrive(liveFile(), { dir, pass: secret, day: localDate(), temp: path.join(app.getPath('userData'), 'copy.tmp.db') });
    // ممكن تكون اتقفلت أو اتغيرت والنسخة بتتعمل
    const now = store.read().copy;
    if (now?.dir === dir && now.pass === pass) store.save({ copy: { ...now, at: new Date().toISOString() } });
    Object.assign(copy, { error: '', failing: 0 });
  } catch (e) {
    copy.error = explain(e);
    copy.failing ||= Date.now();
    throw e;
  }
}

const refuse = (message) => { throw Object.assign(new Error(message), { userMessage: message }); };
// قبل التحديث: نسخة من الداتا بتاعة الجهاز ده، وبنسيب آخر 5
const update = createUpdate({
  version: app.getVersion(),
  installed: app.isPackaged,
  refuse,
  async prepare(from, to) {
    if (mode === 'main') await backups.toFile(liveFile(), path.join(app.getPath('userData'), 'backups', `before-update-${from}-to-${to}.db`), { keep: { prefix: 'before-update-', count: 5 } });
    if (mode !== 'copy') api.log('تحديث البرنامج', `${from} ← ${to}`);
  },
});

// عمليات الجهاز نفسه: شغال إزاي ومتوصل بإيه. شغالة في كل الأوضاع
const device = {
  // أي حساب يشوف هو على آخر نسخة ولا لأ. التسطيب بيقفل البرنامج، فلصلاحية الإعدادات بس
  updateInfo() { requireUser(); return update.info(); },
  checkUpdate() { requireUser(); return update.check(); },
  installUpdate() { requireUser('settings'); return update.install(); },
  // الترخيص للجهاز اللي قدامك، سواء جهاز الكافيه أو جهاز متوصل بيه من بعيد
  licenseInfo() {
    requireUser('settings');
    return licensed;
  },
  async renewLicense({ key }) {
    requireUser('settings');
    licensed = await license.activate(app.getPath('userData'), key);
    api.log('تفعيل البرنامج', licensed.expires ? `لحد ${licensed.expires}` : 'دايم');
    return licensed;
  },
  connection() {
    if (mode === 'remote') return { mode, ...api.state(), hasLocal: hasLocal() };
    if (mode === 'copy') return { mode, at: copyAt, hasLocal: hasLocal() };
    return { mode, dev: DEV };
  },
  async connectTo({ code }) {
    if (mode === 'main') requireUser('settings');
    readCode(code);
    // بنجرب الكود قبل ما نقفل حاجة
    await createRemote({ code }).call('status');
    store.save({ mode: 'remote', code: store.seal(String(code).trim()) });
    await begin('remote');
  },
  async useMain() {
    if (!['new', 'remote', 'copy'].includes(mode)) return;
    store.save({ mode: 'main' });
    await begin('main');
  },
  async reconnect() {
    if (!store.read().code) refuse('مفيش كود اتصال متسجل على الجهاز ده');
    await begin('remote');
  },
  async openCopy({ pass }) {
    if (mode === 'main') requireUser('settings');
    const picked = await dialog.showOpenDialog(win, { defaultPath: store.read().copyFrom || undefined, filters: [{ name: 'Jireh copy', extensions: ['jpc'] }], properties: ['openFile'] });
    if (picked.canceled) return null;
    const file = picked.filePaths[0];
    cloud.decrypt(fs.readFileSync(file), pass);
    store.save({ copyFrom: path.dirname(file) });
    await begin('copy', { file, pass });
    return true;
  },
  // شاشة «الدخول من بعيد» على جهاز الكافيه
  remoteAccess() {
    needRemote();
    const h = store.host();
    const { dir, at } = store.read().copy || {};
    return { on: h.on, relay: h.relay, code: h.relay ? makeCode(h) : '', ...(tunnel?.status() || { connected: false, error: '' }), on: h.on, online: gate.online(), copy: { dir: dir || '', at: at || null, error: copy.error } };
  },
  saveRemoteAccess({ on, relay, fresh }) {
    needRemote();
    const url = String(relay ?? store.host().relay).trim().replace(/\/+$/, '');
    if (on && !url) refuse('اكتب عنوان الوسيط الأول');
    if (url) makeSure(url);
    const was = store.host();
    if (fresh) store.host(true);
    store.setHost({ on: !!on, relay: url });
    if (fresh || !on) gate.dropRemote();
    syncTunnel();
    api.log('الدخول من بعيد', [fresh ? 'كود جديد — القديم اتوقف' : '', was.on !== !!on ? (on ? 'اتفتح' : 'اتقفل') : ''].filter(Boolean).join('، ') || 'تعديل');
  },
  async pickCopyDir() {
    needRemote();
    const picked = await dialog.showOpenDialog(win, { title: 'فولدر Google Drive', properties: ['openDirectory'] });
    return picked.canceled ? null : picked.filePaths[0];
  },
  async saveCopy({ dir, pass, off }) {
    needRemote();
    if (off) { store.save({ copy: null }); Object.assign(copy, { error: '', failing: 0 }); api.log('نسخة Google Drive', 'اتقفلت'); return; }
    if (!dir) refuse('اختار فولدر Google Drive الأول');
    if (path.resolve(dir).startsWith(path.resolve(app.getPath('userData')))) refuse('ده فولدر البرنامج نفسه — اختار فولدر جوه Google Drive');
    const old = store.read().copy?.pass;
    if (!pass && !old) refuse('اكتب كلمة سر للنسخة');
    if (pass && String(pass).length < 8) refuse('كلمة سر النسخة 8 حروف على الأقل');
    store.save({ copy: { dir, pass: pass ? store.seal(pass) : old } });
    await cloudCopy();
    api.log('نسخة Google Drive', dir);
  },
};
const needRemote = () => { if (mode !== 'main') refuse('الشاشة دي من جهاز الكافيه نفسه'); requireUser('remote'); };
const makeSure = (url) => readCode(makeCode({ relay: url, id: '0'.repeat(32), secret: '0'.repeat(64) }));
const hasLocal = () => fs.existsSync(path.join(app.getPath('userData'), 'jireh.db'));
// محتاجة جهاز الكافيه نفسه (ملف الداتا أو شبكته)
const CAFE_ONLY = new Set(['network', 'photoQr', 'qrCodes', 'openQr', 'printQr', 'importSheet', 'backup', 'backups', 'dailyCopyInfo', 'checkBackup', 'dropBackup', 'restoreBackup', 'salesToClear', 'clearSales']);
const ON_CAFE_PRINTER = new Set(['kitchen', 'void', 'remake']);

// الاسترجاع بيغيّر كل حاجة: لصاحب البيزنس أو المبرمج، أو المحاسب لو مفيش حد منهم
let chosen = null;
let ready = null;
const mayRestore = () => {
  const user = api.currentUser();
  return ['owner', 'programmer'].includes(user.role) || (user.role === 'accountant' && !db.prepare("SELECT 1 FROM users WHERE role IN ('owner','programmer') AND active=1").get());
};
const canRestore = () => {
  requireUser('settings');
  if (!mayRestore()) refuse('استرجاع النسخ لصاحب البيزنس أو المبرمج بس');
  return api.currentUser();
};

// مسح البيع: للأدمن بس، أو صاحب البيزنس لو البرنامج مفيهوش أدمن
const beforeImport = () => backups.toFile(liveFile(), path.join(app.getPath('userData'), 'backups', `before-import-${Date.now()}.db`));
const canClear = () => {
  requireUser('settings');
  const { role } = api.currentUser();
  if (role !== 'programmer' && !(role === 'owner' && !db.prepare("SELECT 1 FROM users WHERE role='programmer' AND active=1").get())) refuse('مسح عمليات البيع للأدمن بس');
};

// كل ورق غير تيكت المطبخ. call: بصلاحيات اللي طلب الطباعة، من الجهاز أو من موبايله
async function paperOf({ kind, orderId, shift, id, lang }, settings, call) {
  const slip = (html, done) => ({ html, printer: settings.cashierPrinter, done });
  if (kind === 'daily') return { html: receipts.daily(await call('dayReport', { shiftId: id }), settings), printer: settings.a4Printer, size: 'A4' };
  if (kind === 'daySlip') return slip(receipts.daySlip(await call('dayReport', { shiftId: id }), settings));
  if (kind === 'shift') return slip(receipts.shift(shift, settings));
  if (kind === 'salary') return slip(receipts.salary((await call('payroll')).salaries.find((r) => r.id === id), settings));
  if (kind === 'rent') return slip(receipts.rent((await call('payroll')).rents.find((r) => r.id === id), settings));
  if (kind === 'booking') return slip(receipts.booking(await call('eventReceipt', { id }), settings, lang === 'en' ? await call('names') : null));
  if (kind !== 'customer') return null;
  const order = await call('order', { id: orderId });
  // لغة العميل اللي فتح بيها المنيو، ولو مفتحوش يبقى لغة البرنامج
  return slip(receipts.customer(order, settings, (order.lang || lang) === 'en' ? await call('names') : null), order.status === 'open' ? () => call('markBilled', { orderId }) : null);
}
function reportPaper({ paper, doc }, settings) {
  if (paper === 'slip') return { html: receipts.reportSlip(doc, settings), printer: settings.cashierPrinter };
  const landscape = doc.tables.some((t) => t.headers.length + (t.bars ? 1 : 0) > 8);
  return { html: receipts.reportA4(doc, settings, landscape), printer: settings.a4Printer, size: 'A4', landscape };
}
// من الموبايل: بيتطبع علطول على طابعة الكافيه، فلازم تكون متحددة
async function printFromPhone(name, args, session) {
  if (['salary', 'rent'].includes(args.kind) && !session.can('payroll_view')) refuse('مش مسموح لك بالعملية دي — الأدمن يقدر يفتحها من الصلاحيات');
  const settings = readSettings();
  const paper = name === 'printReport' ? reportPaper(args, settings) : await paperOf(args, settings, (n, a) => session.call(n, a));
  if (!paper) refuse('الورقة دي بتتطبع من جهاز الكاشير بس');
  if (!paper.printer) refuse(`حدد ${paper.size ? 'طابعة التقارير A4' : 'طابعة الكاشير'} من الإعدادات على جهاز الكافيه، وبعدها اطبع من الموبايل`);
  try { await printHtml(paper.html, paper.printer, paper.size, { preview: false, landscape: !!paper.landscape }); } catch (e) {
    console.error(e);
    refuse(`الورقة متطبعتش على ${paper.printer} — اتأكد إن الطابعة شغالة ومتوصلة`);
  }
  await paper.done?.();
  session.log(labelOf(name), NATIVE_LOG[name].text(args, true));
}

// عمليات محتاجة Electron (طباعة وملفات)
const native = {
  async print(args) {
    const { kind, orderId, items, auto } = args;
    if (['salary', 'rent'].includes(kind)) requireUser('payroll_view');
    else requireUser();
    const settings = await api.call('settings');
    const paper = await paperOf(args, settings, (name, a) => api.call(name, a));
    if (paper) {
      await printHtml(paper.html, paper.printer, paper.size);
      await paper.done?.();
      return undefined;
    }
    const order = await api.call('order', { id: orderId });
    const title = kind === 'void' ? 'إلغاء' : kind === 'remake' ? 'هالك — اعمله تاني' : 'المطبخ';
    const list = api.withIngredients(items);
    if (!list.length) return undefined; // خدمات بس (زي الواي فاي): مفيش شغل للمطبخ
    const html = receipts.kitchen(order, list, settings, title);
    const printer = settings.kitchenPrinter || settings.cashierPrinter;
    if (!auto) return printHtml(html, printer);
    // موافقة على طلب عميل: بيتطبع علطول، ولو مفيش طابعة متحددة بيظهر سطر صغير يطبع منه وقت ما يحب
    if (!printer) return printHtml(html, '', undefined, { quiet: true, title: `تيكت المطبخ — أوردر #${order.id}${order.table_no ? ` ترابيزة ${order.table_no}` : ''}` });
    try { return await printHtml(html, printer, undefined, { preview: false }); } catch (e) {
      api.flag(`تيكت المطبخ متطبعش — أوردر #${order.id}${order.table_no ? ` ترابيزة ${order.table_no}` : ''}`);
      throw Object.assign(e, { userMessage: `تيكت أوردر #${order.id} متطبعش — اتأكد إن الطابعة شغالة ومتوصلة` });
    }
  },
  network() {
    requireUser('settings');
    const port = portOf(readSettings());
    const urls = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${port}`);
    return { running: !!server?.listening, error: serverError, urls };
  },
  // كود الموبايل لصورة الريسيت: لازم سيرفر الموبايل يكون شغال
  async photoQr({ token }) {
    requireUser();
    if (!/^[a-f0-9]{24}$/.test(String(token || ''))) throw Object.assign(new Error(), { userMessage: 'الكود مش صالح' });
    const settings = readSettings();
    if (!server?.listening) throw Object.assign(new Error(), { userMessage: serverError ? `سيرفر الموبايل مش شغال: ${serverError} (الإعدادات ← الموبايل والتابلت)` : 'شغّل «الدخول من الموبايل والتابلت» من الإعدادات ← الموبايل والتابلت الأول، والموبايل يكون على واي فاي الكافيه' });
    const ips = lanAddresses();
    const ip = ips.includes(settings.hostIp) ? settings.hostIp : ips[0];
    if (!ip) throw Object.assign(new Error(), { userMessage: 'الجهاز مش متوصل بشبكة' });
    const url = `http://${ip}:${portOf(settings)}/?page=snap&s=${token}`;
    return { url, img: await require('qrcode').toDataURL(url, { margin: 1, width: 360 }) };
  },
  async qrCodes() {
    requireUser('settings');
    const settings = readSettings();
    const ips = lanAddresses();
    const ip = ips.includes(settings.hostIp) ? settings.hostIp : ips[0];
    if (!ip) throw Object.assign(new Error(), { userMessage: 'الجهاز مش متوصل بشبكة' });
    const base = `http://${ip}:${portOf(settings)}/`;
    const online = guestOnline();
    const far = staffOnline();
    const cafe = online || far ? store.host() : null;
    const tableBase = online ? `${cafe.relay}/` : base;
    const room = online ? `&c=${cafe.id}` : '';
    // البادج عليه عربي وإنجليزي مع بعض، علشان المصري والأجنبي يعرفوا يستخدموه
    const make = async (title, titleEn, hint, hintEn, url) => ({ title, titleEn, hint, hintEn, url, img: await require('qrcode').toDataURL(url, { margin: 0, width: 500 }) });
    return {
      ips,
      ip,
      running: !!server?.listening,
      far,
      online: online || far ? { connected: !!tunnel?.status().connected, error: tunnel?.status().error || '' } : null,
      lastPhone,
      tables: await Promise.all((await api.call('tableKeys')).map(async (t) => ({ number: t.table, ...await make(`ترابيزة ${t.table}`, `Table ${t.table}`,
        online ? 'صوّر الكود، شوف المنيو واطلب' : 'اتصل بواي فاي الكافيه وصوّر الكود',
        online ? 'Scan to see the menu and order' : 'Join our Wi-Fi and scan the code', `${tableBase}?t=${t.table}&k=${t.key}${room}`) }))),
      counter: [await make('اطلب تيك أواي', 'Order takeaway',
        online ? 'صوّر الكود واختار طلبك براحتك' : 'اتصل بواي فاي الكافيه وصوّر الكود',
        online ? 'Scan and choose your takeaway' : 'Join our Wi-Fi and scan the code', `${tableBase}?t=0&k=${await api.call('counterKey')}${room}`)],
      staff: [await make('دخول الفريق', 'Staff login', far ? 'من أي مكان بالنت: اختار اسمك واكتب الباسورد' : 'اختار اسمك واكتب الباسورد', 'Choose your name, enter your password', far ? `${cafe.relay}/team#${cafe.id}.${phoneKey(cafe.secret)}` : base),
        await make('الحضور والإجازات', 'Attendance & leave', 'لازم تكون على واي فاي الكافيه', 'Shop Wi-Fi only', `${base}?page=attendance`)],
    };
  },
  // تقرير الفترة: A4 (بالعرض لو الجدول عريض) أو على ورق الريسيت
  async printReport(args) {
    requireUser();
    const paper = reportPaper(args, await api.call('settings'));
    return printHtml(paper.html, paper.printer, paper.size, paper.size ? { landscape: paper.landscape } : {});
  },
  async openQr({ url }) {
    const codes = await native.qrCodes();
    // بنفتح روابط الأكواد بس
    if ([...codes.tables, ...codes.counter, ...codes.staff].some((c) => c.url === url)) await shell.openExternal(url);
  },
  async printQr({ kind }) {
    const codes = await native.qrCodes();
    const settings = readSettings();
    await printHtml(receipts.qrSheet(codes[kind] || codes.tables, settings), settings.a4Printer, 'A4');
  },
  async printers() {
    requireUser('settings');
    return (await win.webContents.getPrintersAsync()).map((p) => p.name);
  },
  async importSheet() {
    requireUser('settings');
    const picked = await dialog.showOpenDialog(win, { filters: [{ name: 'Excel', extensions: ['xlsx'] }], properties: ['openFile'] });
    if (picked.canceled) return null;
    await backups.toFile(liveFile(), path.join(app.getPath('userData'), 'backups', `before-import-${Date.now()}.db`));
    const result = await importWorkbook(db, picked.filePaths[0]);
    api.log('استيراد من الشيت', `${result.products} منتج`);
    return result;
  },
  async exportReport({ from, to }) {
    const report = await api.call('report', { from, to });
    const picked = await dialog.showSaveDialog(win, { defaultPath: `تقرير-${from}-${to}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (picked.canceled) return null;
    const { salaries, rents } = await api.call('payroll');
    await exportReport({ ...report, salaries, rents }, picked.filePath);
    return picked.filePath;
  },
  // الجرد: تصدير ورقة للعدّ، واستيرادها بعد ما تتملى (بتتحمّل في الشاشة للمراجعة قبل الاعتماد)
  async exportCount({ actual = {} } = {}) {
    requireUser('inventory');
    const rows = (await api.call('stockCountData')).rows.map((r) => ({ ...r, actual: actual[r.id] }));
    const picked = await dialog.showSaveDialog(win, { defaultPath: `جرد-${localDate()}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (picked.canceled) return null;
    await exportCount(rows, picked.filePath);
    return picked.filePath;
  },
  async importCount() {
    requireUser('inventory');
    const picked = await dialog.showOpenDialog(win, { filters: [{ name: 'Excel', extensions: ['xlsx'] }], properties: ['openFile'] });
    if (picked.canceled) return null;
    const rows = (await api.call('stockCountData')).rows;
    const found = {};
    const unknown = [];
    for (const r of await readCount(picked.filePaths[0])) {
      const ing = rows.find((x) => x.id === r.id && (!r.name || simple(x.name) === simple(r.name))) || rows.find((x) => simple(x.name) === simple(r.name || ''));
      if (!ing) unknown.push(r.name || String(r.id));
      else if (r.actual < 0) unknown.push(`${ing.name} (رقم بالسالب)`);
      else found[ing.id] = String(r.actual);
    }
    return { actual: found, unknown };
  },
  async exportRecipes({ id, form } = {}) {
    requireUser('recipes');
    const data = await api.call('recipeSheet', { id, form });
    const picked = await dialog.showSaveDialog(win, { defaultPath: recipeFile(data, localDate()), filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (picked.canceled) return null;
    await exportRecipes(data, picked.filePath);
    return picked.filePath;
  },
  async readRecipes() {
    requireUser('recipes');
    const picked = await dialog.showOpenDialog(win, { filters: [{ name: 'Excel', extensions: ['xlsx'] }], properties: ['openFile'] });
    return picked.canceled ? null : readRecipes(picked.filePaths[0]);
  },
  // نسخة قبل الحفظ، لأن ملف واحد ممكن يغيّر وصفات كتير
  async importRecipes(args) {
    requireUser('recipes');
    if (mode === 'main') await beforeImport();
    return api.call('importRecipes', args);
  },
  async exportSales({ from, to }) {
    const data = await api.call('salesSheet', { from, to });
    const picked = await dialog.showSaveDialog(win, { defaultPath: `شيت-المبيعات-${from}-${to}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (picked.canceled) return null;
    await exportSales(data, picked.filePath, (file) => photos.read(file));
    return picked.filePath;
  },
  // تصدير جدول ظاهر على الشاشة (سجل العمليات) لملف Excel
  async exportTable({ doc, name }) {
    requireUser('reports');
    const picked = await dialog.showSaveDialog(win, { defaultPath: `${String(name || 'تقرير').replace(/[\\/:*?"<>|]/g, '-')}.xlsx`, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (picked.canceled) return null;
    await exportTables(doc, picked.filePath);
    return picked.filePath;
  },
  // استرجاع نسخة: فحص، وبعدها تأكيد، وبعدها تبديل
  backups() {
    requireUser('settings');
    if (!mayRestore()) return null;
    const root = app.getPath('userData');
    const beside = daily.last(root);
    return [...(beside ? [{ name: daily.FILE, at: beside, kind: 'اليومية جنب الداتا' }] : []), ...restore.list(path.join(root, 'backups'))].sort((a, b) => b.at - a.at);
  },
  dailyCopyInfo() {
    requireUser('settings');
    const root = app.getPath('userData');
    return { at: api.call('settings').backupAt || daily.NOON, last: daily.last(root), file: path.join(root, daily.FILE), drive: { dir: store.read().copy?.dir || '', at: store.read().copy?.at || null, error: copy.error } };
  },
  async checkBackup({ name, pick, again, pass }) {
    canRestore();
    const root = app.getPath('userData');
    if (pick) {
      const picked = await dialog.showOpenDialog(win, { filters: [{ name: 'Backup', extensions: ['db', 'jpc'] }], properties: ['openFile'] });
      if (picked.canceled) return null;
      chosen = picked.filePaths[0];
    } else if (!again) chosen = name === daily.FILE ? path.join(root, daily.FILE) : path.join(root, 'backups', path.basename(String(name || '')));
    if (!chosen) refuse('اختار النسخة من جديد');
    if (/\.jpc$/i.test(chosen) && !pass) return { locked: true, name: path.basename(chosen) };
    if (path.resolve(chosen) === path.resolve(root, 'jireh.db')) refuse('دي الداتا الشغالة نفسها مش نسخة');
    ready = null;
    const backup = restore.prepare({ file: chosen, pass, dir: root });
    ready = path.basename(chosen);
    return { name: ready, backup, now: restore.summary(db) };
  },
  dropBackup() {
    canRestore();
    ready = null;
    restore.cancel(app.getPath('userData'));
  },
  async restoreBackup() {
    const by = canRestore();
    if (!ready) refuse('اختار النسخة من جديد');
    const now = new Date();
    restore.stage({ db, dir: app.getPath('userData'), by: by.name, role: by.role, at: `${localDate()} ${now.toTimeString().slice(0, 8)}`, name: ready });
    ready = null;
    await begin('main');
  },
  salesToClear() {
    canClear();
    return require('./clear-sales')(db).summary();
  },
  // النسخة الأول: لو متاخدتش مفيش حاجة بتتمسح
  async clearSales({ word }) {
    canClear();
    if (word !== 'امسح') refuse('اكتب كلمة امسح للتأكيد');
    const name = `before-clear-${Date.now()}.db`;
    await backups.toFile(liveFile(), path.join(app.getPath('userData'), 'backups', name));
    canClear(); // المستخدم ممكن يكون خرج والنسخة بتتاخد
    const was = require('./clear-sales')(db).clear();
    api.log('مسح عمليات البيع', `${was.orders} أوردر (${was.paid} مدفوع بإجمالي ${was.total}، ${was.cancelled} ملغي) من ${String(was.from).slice(0, 10)} لـ ${String(was.to).slice(0, 10)} — النسخة قبل المسح: ${name}`);
    return { orders: was.orders, backup: name };
  },
  async backup() {
    requireUser('settings');
    const picked = await dialog.showSaveDialog(win, { defaultPath: `jireh-backup-${localDate()}.db`, filters: [{ name: 'Backup', extensions: ['db'] }] });
    if (picked.canceled) return null;
    if (path.resolve(picked.filePath) === path.resolve(liveFile())) refuse('ده ملف الداتا الشغالة نفسه — اختار اسم أو مكان تاني للنسخة');
    await backups.toFile(liveFile(), picked.filePath);
    api.log('نسخة احتياطية', picked.filePath);
    return picked.filePath;
  },
};

const PRINT_KINDS = { daily: 'تقفيل اليوم A4', daySlip: 'تقفيل اليوم', shift: 'تقفيل اليوم', salary: 'إيصال مرتب', rent: 'إيصال إيجار', customer: 'فاتورة العميل', booking: 'ريسيت حجز', void: 'تيكت إلغاء', remake: 'تيكت هالك', kitchen: 'تيكت المطبخ' };
const saved = (_a, file) => String(file || '');
const NATIVE_LOG = {
  print: { text: (a) => [PRINT_KINDS[a.kind] || a.kind, a.orderId ? `أوردر ${a.orderId}` : '', a.kind === 'booking' ? `حجز #${a.id}` : ''].filter(Boolean).join(' — ') },
  printReport: { text: (a) => [a.doc?.title, a.doc?.range].filter(Boolean).join(' — ') },
  printQr: { text: (a) => (a.kind === 'staff' ? 'الفريق' : 'الترابيزات') },
  exportRecipes: { file: true, text: saved }, exportReport: { file: true, text: saved }, exportSales: { file: true, text: saved }, exportCount: { file: true, text: saved }, exportTable: { file: true, text: saved },
};

// الشاشة وقفت شوية وكملت: بتبلغ عن نفسها
ipcMain.on('slow', (_event, details) => problems?.write('الشاشة وقفت', details));

// الكود المكتوب باليد والموافقة من الموبايل ممكن ييجوا مع بعض: واحد بس اللي بيفتح البرنامج
let unlocking = false;
async function unlock(key) {
  if (unlocking) refuse('البرنامج بيتفعّل دلوقتي');
  unlocking = true;
  try {
    licensed = await license.activate(app.getPath('userData'), key);
    locked = null;
    await launch();
    setTimeout(showApp, 1500);
  } finally { unlocking = false; }
}

ipcMain.handle('api', async (_event, name, args) => {
  try {
    if (locked) {
      if (name === 'licenseStatus') return { data: locked };
      if (name === 'askPhone') {
        const { state, key } = await askPhone({ relay: process.env.JIREH_RELAY || RELAY, machine: locked.machineCode, name: String(args?.name || ''), fetch: net.fetch });
        if (state === 'approved' && locked) await unlock(key);
        return { data: { state } };
      }
      if (name !== 'activate') refuse('البرنامج محتاج تفعيل');
      await unlock(args?.key || '');
      return { data: true };
    }
    if (Object.hasOwn(device, name)) return { data: await device[name](args || {}) };
    if (mode === 'new') refuse('اختار الأول الجهاز ده هيشتغل إزاي');
    if (mode !== 'main' && CAFE_ONLY.has(name)) refuse('العملية دي من جهاز الكافيه بس');
    if (name === 'print' && ON_CAFE_PRINTER.has(args?.kind)) {
      if (mode === 'copy') refuse('دي نسخة للعرض بس');
      if (mode === 'remote') return { data: await api.call('print', args) };
    }
    const data = Object.hasOwn(native, name) ? await native[name](args || {}) : await api.call(name, args || {});
    // الطباعة والتصدير بيتسجلوا في سجل العمليات زي أي عملية
    if (NATIVE_LOG[name] && (data || !NATIVE_LOG[name].file)) api.log(labelOf(name), NATIVE_LOG[name].text(args || {}, data));
    if (name === 'saveSettings' && mode === 'main') { syncServer(); if (tunnelNeeds() !== needs) syncTunnel(); }
    if (name === 'alerts') return { data: [...deviceAlerts(), ...data] };
    return { data };
  } catch (e) {
    console.error(e);
    return { error: explain(e, name) };
  }
});

// نسخة Google Drive واقفة بقالها أكتر من نص ساعة (أول الفتح Google Drive نفسه بيكون لسه بيفتح)
function deviceAlerts() {
  if (!api.can('settings')) return [];
  const list = [];
  const { available, latest } = update.info();
  if (available) list.push({ key: `update-${latest}`, text: `⬆️ في نسخة جديدة من البرنامج: ${latest} — دوس هنا علشان تحدّث`, go: ['update'] });
  if (licensed?.expires && license.daysLeft(licensed.expires) <= 10) list.push(licenseAlert());
  if (mode === 'main' && copy.error && Date.now() - copy.failing > 30 * 60 * 1000) list.push({ key: `drive-${localDate()}`, text: `نسخة Google Drive واقفة: ${copy.error}`, go: ['settings', 'الدخول من بعيد'] });
  return list;
}

function licenseAlert() {
  const left = license.daysLeft(licensed.expires);
  return { key: `license-${licensed.expires}-${left}`, text: left < 0 ? `ترخيص البرنامج خلص يوم ${licensed.expires} — لازم كود جديد قبل ما تقفل البرنامج` : `ترخيص البرنامج هيخلص يوم ${licensed.expires} — اطلب كود جديد` };
}

// بيقفل اللي شغال ويفتح بالوضع المطلوب، وبعدها الشاشة بتتحمل من جديد
async function begin(next, { file, pass, quiet = false } = {}) {
  const old = db;
  tunnel?.close();
  tunnel = null;
  server?.close();
  server?.closeAllConnections();
  server = null;
  gate = null;
  mode = next;
  db = null;
  api = null;
  copyAt = null;
  await backups.idle(); // نسخة شغالة في الخلفية ماسكة الملف
  old?.close();
  if (next === 'main') await beginMain();
  if (next === 'remote') {
    const { code, printers } = store.read();
    api = createRemote({ code: store.open(code), printers: printers || {}, savePrinters: (values) => store.save({ printers: values }) });
    photos = { read: () => null };
  }
  if (next === 'copy') {
    const opened = cloud.openCopy({ file, pass, temp: path.join(app.getPath('userData'), 'view.tmp.db') });
    ({ db, api } = opened);
    copyAt = opened.at.toISOString();
    photos = { read: () => null };
  }
  if (!quiet) win?.webContents.reload();
}

async function beginMain() {
  restore.apply(app.getPath('userData'));
  // أول تشغيل على جهاز جديد: المنيو والوصفات والبيانات الأساسية اللي نزلت مع النسخة، من غير حسابات ولا عمليات
  const starter = path.join(__dirname, '..', 'seed', 'start.db');
  if (!hasLocal() && fs.existsSync(starter)) fs.writeFileSync(path.join(app.getPath('userData'), 'jireh.db'), fs.readFileSync(starter));
  db = openDb(path.join(app.getPath('userData'), 'jireh.db'));
  const userRoot = app.getPath('userData');
  const photoDir = path.join(userRoot, 'attendance');
  fs.mkdirSync(photoDir, { recursive: true });
  photos = {
    // الصور بتتحفظ في فولدرات: الحضور لكل شهر ولكل موظف، وإثباتات المصروفات لكل شهر. الاسم فيه التاريخ والوقت
    save: (dataUrl, { folder = 'attendance', group = '', label = '' } = {}) => {
      const clean = (v) => String(v).replace(/[\\/:*?"<>|]/g, ' ').trim();
      const month = localDate().slice(0, 7);
      const dir = path.join(userRoot, folder, month, ...(group ? [clean(group)] : []));
      fs.mkdirSync(dir, { recursive: true });
      const time = new Date().toTimeString().slice(0, 8).replace(/:/g, '-');
      const name = `${clean(label) || 'photo'}_${localDate()}_${time}_${crypto.randomBytes(2).toString('hex')}.jpg`;
      fs.writeFileSync(path.join(dir, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
      return path.relative(userRoot, path.join(dir, name)).split(path.sep).join('/');
    },
    read: (name) => {
      try {
        const full = String(name).includes('/') ? path.resolve(userRoot, name) : path.join(photoDir, path.basename(name));
        // مفيش قراءة برّه فولدرات الصور
        if (!['attendance', 'proofs'].some((d) => full.startsWith(path.join(userRoot, d) + path.sep))) return null;
        return `data:image/jpeg;base64,${fs.readFileSync(full, 'base64')}`;
      } catch {
        return null;
      }
    },
  };
  api = createApi(db, photos, { admin: readAdmin(path.join(__dirname, 'admin.json')) });
  // أول تشغيل: المنيو والوصفات والخامات جاهزين جوه البرنامج
  if (!db.prepare('SELECT 1 FROM products LIMIT 1').get()) {
    await importWorkbook(db, path.join(__dirname, '..', 'seed', 'data.xlsx'))
      .catch((e) => dialog.showErrorBox('Jireh POS', `المنيو متحملش: ${explain(e)}`));
  }
  if (!db.prepare('SELECT 1 FROM preps LIMIT 1').get()) {
    await importPreps(db, path.join(__dirname, '..', 'seed', 'data.xlsx')).catch((e) => console.error(e));
  }
  dailyBackup();
  dailyCopy();
  // الرد يوصل للموبايل الأول، وبعدين الاتصال يتجدد لو الإعداد محتاج كده
  const onSettings = () => setTimeout(() => { if (mode === 'main' && tunnelNeeds() !== needs) syncTunnel(); }, 1500);
  gate = createGate({ api, updates: update, beforeImport, onSettings, printPaper: printFromPhone, printKitchen: printRemoteKitchen, printTicket: (order, items, kind) => printRemoteKitchen(order, items, kind === 'void' ? 'إلغاء' : kind === 'remake' ? 'هالك — اعمله تاني' : 'المطبخ') });
  syncServer();
  syncTunnel();
}

let problems = null;
app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') problems?.write('جزء من البرنامج وقع', `${d.type} ${d.name || ''} ${d.reason} ${d.exitCode}`); });

// آخر يوم شغل متسجل في الداتا: بيكشف الرجوع بالتاريخ لو ملف آخر يوم اتمسح
function lastWork() {
  if (!hasLocal()) return '';
  let file;
  try {
    file = new (require('node:sqlite').DatabaseSync)(path.join(app.getPath('userData'), 'jireh.db'), { readOnly: true });
    return String(file.prepare('SELECT MAX(at) AS v FROM audit_log').get().v || '').slice(0, 10);
  } catch { return ''; } finally { file?.close(); }
}

// بعد ما نتأكد إن الجهاز متفعّل
async function launch() {
  for (const f of ['view.tmp.db', 'view.tmp.db-wal', 'view.tmp.db-shm']) fs.rmSync(path.join(app.getPath('userData'), f), { force: true });
  // البرنامج المتسطب من قبل كده بيفضل هو الجهاز الأساسي من غير سؤال
  const saved = store.read();
  let first = saved.mode || (hasLocal() ? 'main' : 'new');
  if (first === 'remote' && !store.open(saved.code)) first = 'new';
  await begin(first, { quiet: true });
  setInterval(dailyCopy, 60 * 1000);
  // نسخة جديدة؟ مرة واحدة بعد الفتح بنص دقيقة. بيظهر تنبيه في الجرس بس، ومفيش حاجة بتنزل لوحدها
  setTimeout(update.quietCheck, 30 * 1000);
  setTimeout(confirmLicense, 45 * 1000);
}
const page = (search) => win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), search ? { search } : undefined);
const showApp = () => page();

// الفتح السريع بيقرا بصمة الجهاز من الريجستري. دي بتتأكد من الهاردوير نفسه وهو شغال
async function confirmLicense() {
  const result = await license.check(app.getPath('userData'), { full: true }).catch(() => ({ ok: true }));
  if (result.ok || result.expired || result.reason !== 'كود التفعيل ده لجهاز تاني') return;
  await begin('new', { quiet: true });
  locked = result;
  page('activate');
}

app.whenReady().then(async () => {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  problems = createProblems(path.join(app.getPath('userData'), 'problems.log'));
  problems.watch();
  store = createStore(app.getPath('userData'), safeStorage);
  // من غير ترخيص للجهاز ده: لا داتا ولا سيرفر للموبايل، شاشة التفعيل بس
  const lic = await license.check(app.getPath('userData'), { lastWork });
  if (lic.ok) { licensed = lic; await launch(); } else locked = lic;
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1366,
    height: 800,
    show: false,
    title: DEV ? `Jireh POS — نسخة تجربة ${app.getVersion()}` : 'Jireh POS',
    // الرنة لازم توصل في وقتها حتى لو البرنامج متصغر
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  if (DEV) win.on('page-title-updated', (e) => e.preventDefault()); // العنوان يفضل مكتوب فيه إنها تجربة
  win.maximize();
  win.show();
  // السكرول يشتغل من أول ما البرنامج يفتح أو يرجع من تحديث، من غير ما حد يدوس عليه الأول
  win.focus();
  win.webContents.once('did-finish-load', () => { if (win.isFocused()) win.webContents.focus(); });
  // تحديث الشاشة بيقفل أي معاينة مفتوحة، علشان محدش يفضل مستنيها
  win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) closePreviews(); });
  // الشاشة تاخد السكرول أول ما الشباك يبقى قدامك، من غير دوسة جواها
  win.on('focus', () => win.webContents.focus());
  win.on('unresponsive', () => problems.write('الشاشة مش بترد', win.getTitle()));
  win.on('responsive', () => problems.write('الشاشة رجعت ترد'));
  win.webContents.on('render-process-gone', (_e, d) => { problems.write('الشاشة وقعت واتفتحت تاني', `${d.reason} ${d.exitCode}`); if (d.reason !== 'clean-exit') win.webContents.reload(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (url.split(/[?#]/)[0] !== win.webContents.getURL().split(/[?#]/)[0]) e.preventDefault(); });
  page(locked ? 'activate' : '');
});

app.on('window-all-closed', () => app.quit());
