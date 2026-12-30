const { app, BrowserWindow, ipcMain, dialog, Menu, shell, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('./db');
const { createApi, localDate } = require('./api');
const { importWorkbook, importPreps, exportReport, exportCount, readCount, exportSales, exportTables } = require('./excel');
const receipts = require('./receipts');
const QRCode = require('qrcode');
const crypto = require('node:crypto');
const os = require('node:os');
const { createServer, createGate } = require('./server');
const { openTunnel } = require('./tunnel');
const { createRemote, makeCode, readCode } = require('./remote');
const { createStore } = require('./connection');
const cloud = require('./cloud-copy');
const { explain } = require('./errors');
const { labelOf } = require('./audit');
const { simple } = require('./plain-text');

let win;
let db;
let api;
let photos;
let store;
let gate;
let mode = ''; // main: جهاز الكافيه، remote: متوصل من بعيد، copy: آخر نسخة للعرض، new: لسه متحددش
let copyAt = null;

// JIREH_DATA_DIR للتجربة من غير ما نلمس بيانات المحل
app.setPath('userData', process.env.JIREH_DATA_DIR || path.join(app.getPath('appData'), 'JirehPOS'));
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });

function dailyBackup() {
  const dir = path.join(app.getPath('userData'), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `jireh-${localDate()}.db`);
  if (!fs.existsSync(file)) db.prepare('VACUUM INTO ?').run(file);
  fs.readdirSync(dir).filter((f) => /^jireh-.*\.db$/.test(f)).sort().slice(0, -30)
    .forEach((f) => fs.unlinkSync(path.join(dir, f)));
}

// طابعة واقفة أو مش متوصلة ممكن متردش خالص: بعد 20 ثانية بنقول إنها مطبعتش بدل ما الشاشة تستنى
const within = (job, ms = 20000) => {
  let timer;
  return Promise.race([job, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('printer timeout')), ms); })]).finally(() => clearTimeout(timer));
};

const sendToPrinter = (contents, printer, pageSize, landscape = false) => new Promise((resolve, reject) => {
  contents.print({ silent: !!printer, deviceName: printer || undefined, landscape, ...(pageSize ? { pageSize } : { margins: { marginType: 'none' } }) },
    (ok, reason) => (ok || reason === 'Print job canceled' ? resolve() : reject(new Error(reason))));
});

// شريط المعاينة: روابط عادية علشان الصفحة من غير جافاسكريبت، ومبيتطبعش
const PREVIEW_BAR = `<style>.pv{position:fixed;top:0;left:0;right:0;display:flex;gap:8px;justify-content:center;padding:8px;background:#3b2a20}
.pv a{color:#fff;background:#9a4429;padding:8px 22px;border-radius:8px;text-decoration:none;font:600 15px Tahoma}.pv a.no{background:#777}
@media screen{body{padding-top:62px!important}}@media print{.pv{display:none!important}}</style>
<div class="pv"><a href="https://jireh.invalid/print">🖨️ طباعة</a><a class="no" href="https://jireh.invalid/close">إغلاق</a></div>`;

// block=false: المعاينة بتفتح من غير ما تقفل البرنامج وراها
// preview: الطباعة اللي من الكاشير بتتعرض الأول. طلبات التابلت والموبايل بتتطبع على طول
async function printHtml(html, printer, pageSize, preview = true, landscape = false, block = true) {
  html = simple(html);
  const wide = pageSize === 'A4';
  const page = new BrowserWindow({
    show: false, title: 'معاينة الطباعة', width: wide ? (landscape ? 1220 : 900) : 430, height: 760, parent: preview ? win : undefined, modal: preview && block,
    webPreferences: { javascript: false },
  });
  page.removeMenu();
  try {
    const bar = html.includes('<html lang="en"') ? PREVIEW_BAR.replace('طباعة</a>', 'Print</a>').replace('إغلاق</a>', 'Close</a>') : PREVIEW_BAR;
    const content = preview ? html.replace(/(<\/style>)(?![\s\S]*<\/style>)/, `$1${bar}`) : html;
    await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(content)}`);
    if (!preview) return await within(sendToPrinter(page.webContents, printer, pageSize, landscape));
    await new Promise((resolve, reject) => {
      page.on('closed', resolve);
      page.webContents.on('before-input-event', (e, key) => { if (key.type === 'keyDown' && key.key === 'Escape') { e.preventDefault(); page.close(); } });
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
  const printer = settings.kitchenPrinter || settings.cashierPrinter;
  // من غير طابعة متحددة هيفتح نافذة طباعة على الكاشير ويعلّق التابلت
  if (!printer) throw new Error('no kitchen printer');
  return printHtml(receipts.kitchen(order, items, settings, title), printer, undefined, false);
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
function syncTunnel() {
  tunnel?.close();
  tunnel = null;
  const staff = !!store.read().host?.on;
  const guest = guestOnline();
  if (!staff && !guest) return;
  const host = store.host();
  if (host.relay) tunnel = openTunnel({ ...host, gate, staff, guest });
}

// نسخة Google Drive كل ربع ساعة لو في جديد
const copy = { at: null, error: '', seen: -1 };
function cloudCopy(force) {
  const { dir, pass } = store.read().copy || {};
  if (!dir || !pass || mode !== 'main') return;
  const changes = db.prepare('SELECT total_changes() AS n').get().n;
  if (!force && changes === copy.seen && !copy.error) return;
  try {
    const secret = store.open(pass);
    if (!secret) throw Object.assign(new Error(), { userMessage: 'كلمة سر النسخة محتاجة تتكتب تاني على الجهاز ده' });
    cloud.writeCopy({ db, dir, pass: secret, day: localDate(), temp: path.join(app.getPath('userData'), 'copy.tmp.db') });
    Object.assign(copy, { at: new Date().toISOString(), error: '', seen: changes });
  } catch (e) {
    copy.error = explain(e);
    if (force) throw e;
  }
}

const refuse = (message) => { throw Object.assign(new Error(message), { userMessage: message }); };
// عمليات الجهاز نفسه: شغال إزاي ومتوصل بإيه. شغالة في كل الأوضاع
const device = {
  connection() {
    if (mode === 'remote') return { mode, ...api.state(), hasLocal: hasLocal() };
    if (mode === 'copy') return { mode, at: copyAt, hasLocal: hasLocal() };
    return { mode };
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
    const { dir } = store.read().copy || {};
    return { on: h.on, relay: h.relay, code: h.relay ? makeCode(h) : '', ...(tunnel?.status() || { connected: false, error: '' }), on: h.on, online: gate.online(), copy: { dir: dir || '', at: copy.at, error: copy.error } };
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
  saveCopy({ dir, pass, off }) {
    needRemote();
    if (off) { store.save({ copy: null }); Object.assign(copy, { at: null, error: '', seen: -1 }); api.log('نسخة Google Drive', 'اتقفلت'); return; }
    if (!dir) refuse('اختار فولدر Google Drive الأول');
    if (path.resolve(dir).startsWith(path.resolve(app.getPath('userData')))) refuse('ده فولدر البرنامج نفسه — اختار فولدر جوه Google Drive');
    const old = store.read().copy?.pass;
    if (!pass && !old) refuse('اكتب كلمة سر للنسخة');
    if (pass && String(pass).length < 8) refuse('كلمة سر النسخة 8 حروف على الأقل');
    store.save({ copy: { dir, pass: pass ? store.seal(pass) : old } });
    cloudCopy(true);
    api.log('نسخة Google Drive', dir);
  },
};
const needRemote = () => { if (mode !== 'main') refuse('الشاشة دي من جهاز الكافيه نفسه'); requireUser('remote'); };
const makeSure = (url) => readCode(makeCode({ relay: url, id: '0'.repeat(32), secret: '0'.repeat(64) }));
const hasLocal = () => fs.existsSync(path.join(app.getPath('userData'), 'jireh.db'));
// محتاجة جهاز الكافيه نفسه (ملف الداتا أو شبكته)
const CAFE_ONLY = new Set(['network', 'photoQr', 'qrCodes', 'openQr', 'printQr', 'importSheet', 'backup']);
const ON_CAFE_PRINTER = new Set(['kitchen', 'void', 'remake']);

// عمليات محتاجة Electron (طباعة وملفات)
const native = {
  async print({ kind, orderId, items, shift, id, lang, auto }) {
    if (['salary', 'rent'].includes(kind)) requireUser('payroll_view');
    else requireUser();
    const settings = await api.call('settings');
    if (kind === 'daily') return printHtml(receipts.daily(await api.call('dayReport', { shiftId: id }), settings), settings.a4Printer, 'A4');
    if (kind === 'daySlip') return printHtml(receipts.daySlip(await api.call('dayReport', { shiftId: id }), settings), settings.cashierPrinter);
    if (kind === 'shift') return printHtml(receipts.shift(shift, settings), settings.cashierPrinter);
    if (kind === 'salary') return printHtml(receipts.salary((await api.call('payroll')).salaries.find((r) => r.id === id), settings), settings.cashierPrinter);
    if (kind === 'rent') return printHtml(receipts.rent((await api.call('payroll')).rents.find((r) => r.id === id), settings), settings.cashierPrinter);
    if (kind === 'booking') return printHtml(receipts.booking(await api.call('eventReceipt', { id }), settings, lang === 'en' ? await api.call('names') : null), settings.cashierPrinter);
    const order = await api.call('order', { id: orderId });
    if (kind === 'customer') {
      // لغة الزبون اللي فتح بيها المنيو، ولو مفتحوش يبقى لغة البرنامج
      await printHtml(receipts.customer(order, settings, (order.lang || lang) === 'en' ? await api.call('names') : null), settings.cashierPrinter);
      if (order.status === 'open') await api.call('markBilled', { orderId });
      return undefined;
    }
    const title = kind === 'void' ? 'إلغاء' : kind === 'remake' ? 'هالك — اعمله تاني' : 'المطبخ';
    const html = receipts.kitchen(order, api.withIngredients(items), settings, title);
    const printer = settings.kitchenPrinter || settings.cashierPrinter;
    if (!auto) return printHtml(html, printer);
    // موافقة على طلب زبون: بيتطبع علطول، ولو مفيش طابعة متحددة المعاينة بتفتح والبرنامج شغال وراها
    if (!printer) return printHtml(html, '', undefined, true, false, false);
    try { return await printHtml(html, printer, undefined, false); } catch (e) {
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
    if (!server?.listening) throw Object.assign(new Error(), { userMessage: serverError ? `سيرفر الموبايل مش شغال: ${serverError} (الإعدادات ← الموبايل والتابلت)` : 'شغّل «الدخول من الموبايل والتابلت» من الإعدادات ← الموبايل والتابلت الأول، والموبايل يكون على واي فاي المحل' });
    const ips = lanAddresses();
    const ip = ips.includes(settings.hostIp) ? settings.hostIp : ips[0];
    if (!ip) throw Object.assign(new Error(), { userMessage: 'الجهاز مش متوصل بشبكة' });
    const url = `http://${ip}:${portOf(settings)}/?page=snap&s=${token}`;
    return { url, img: await QRCode.toDataURL(url, { margin: 1, width: 360 }) };
  },
  async qrCodes() {
    requireUser('settings');
    const settings = readSettings();
    const ips = lanAddresses();
    const ip = ips.includes(settings.hostIp) ? settings.hostIp : ips[0];
    if (!ip) throw Object.assign(new Error(), { userMessage: 'الجهاز مش متوصل بشبكة' });
    const base = `http://${ip}:${portOf(settings)}/`;
    const online = guestOnline();
    const cafe = online ? store.host() : null;
    const tableBase = online ? `${cafe.relay}/` : base;
    const room = online ? `&c=${cafe.id}` : '';
    // البادج عليه عربي وإنجليزي مع بعض، علشان المصري والأجنبي يعرفوا يستخدموه
    const make = async (title, titleEn, hint, hintEn, url) => ({ title, titleEn, hint, hintEn, url, img: await QRCode.toDataURL(url, { margin: 1, width: 500 }) });
    return {
      ips,
      ip,
      running: !!server?.listening,
      online: online ? { connected: !!tunnel?.status().connected, error: tunnel?.status().error || '' } : null,
      lastPhone,
      tables: await Promise.all((await api.call('tableKeys')).map((t) => make(`ترابيزة ${t.table}`, `Table ${t.table}`,
        online ? 'صوّر الكود بالموبايل، شوف المنيو واطلب' : 'اتصل بواي فاي المحل، وصوّر الكود، واطلب',
        online ? 'Scan with your phone to see the menu and order' : 'Join our Wi-Fi, scan the code, then order', `${tableBase}?t=${t.table}&k=${t.key}${room}`))),
      staff: [await make('دخول الفريق', 'Staff login', 'اختار اسمك واكتب الرقم السري — من الموبايل أو التابلت', 'Choose your name and enter your PIN', base),
        await make('الحضور والإجازات', 'Attendance & leave', 'سجّل دخولك وخروجك واطلب إجازتك', 'Check in, check out and request leave', `${base}?page=attendance`)],
    };
  },
  // تقرير الفترة: A4 (بالعرض لو الجدول عريض) أو على ورق الريسيت
  async printReport({ paper, doc }) {
    requireUser();
    const settings = await api.call('settings');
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

const PRINT_KINDS = { daily: 'تقفيل اليوم A4', daySlip: 'تقفيل اليوم', shift: 'تقفيل اليوم', salary: 'إيصال مرتب', rent: 'إيصال إيجار', customer: 'فاتورة العميل', booking: 'ريسيت حجز', void: 'تيكت إلغاء', remake: 'تيكت هالك', kitchen: 'تيكت المطبخ' };
const saved = (_a, file) => String(file || '');
const NATIVE_LOG = {
  print: { text: (a) => [PRINT_KINDS[a.kind] || a.kind, a.orderId ? `أوردر ${a.orderId}` : '', a.kind === 'booking' ? `حجز #${a.id}` : ''].filter(Boolean).join(' — ') },
  printReport: { text: (a) => [a.doc?.title, a.doc?.range].filter(Boolean).join(' — ') },
  printQr: { text: (a) => (a.kind === 'staff' ? 'الفريق' : 'الترابيزات') },
  exportReport: { file: true, text: saved }, exportSales: { file: true, text: saved }, exportCount: { file: true, text: saved }, exportTable: { file: true, text: saved },
};

ipcMain.handle('api', async (_event, name, args) => {
  try {
    if (Object.hasOwn(device, name)) return { data: await device[name](args || {}) };
    if (mode === 'new') refuse('اختار الأول الجهاز ده هيشتغل إزاي');
    if (mode !== 'main' && CAFE_ONLY.has(name)) refuse('العملية دي من جهاز الكافيه بس');
    if (name === 'print' && ON_CAFE_PRINTER.has(args?.kind)) {
      if (mode === 'copy') refuse('دي نسخة للعرض بس');
      if (mode === 'remote') return { data: await api.call('print', args) };
    }
    const before = name === 'saveSettings' && mode === 'main' ? guestOnline() : null;
    const data = Object.hasOwn(native, name) ? await native[name](args || {}) : await api.call(name, args || {});
    // الطباعة والتصدير بيتسجلوا في سجل العمليات زي أي عملية
    if (NATIVE_LOG[name] && (data || !NATIVE_LOG[name].file)) api.log(labelOf(name), NATIVE_LOG[name].text(args || {}, data));
    if (name === 'saveSettings' && mode === 'main') { syncServer(); if (guestOnline() !== before) syncTunnel(); }
    return { data };
  } catch (e) {
    console.error(e);
    return { error: explain(e, name) };
  }
});

// بيقفل اللي شغال ويفتح بالوضع المطلوب، وبعدها الشاشة بتتحمل من جديد
async function begin(next, { file, pass } = {}) {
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
  win?.webContents.reload();
}

async function beginMain() {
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
  api = createApi(db, photos);
  // أول تشغيل: المنيو والوصفات والخامات جاهزين جوه البرنامج
  if (!db.prepare('SELECT 1 FROM products LIMIT 1').get()) {
    await importWorkbook(db, path.join(__dirname, '..', 'seed', 'data.xlsx'))
      .catch((e) => dialog.showErrorBox('Jireh POS', `المنيو متحملش: ${explain(e)}`));
  }
  if (!db.prepare('SELECT 1 FROM preps LIMIT 1').get()) {
    await importPreps(db, path.join(__dirname, '..', 'seed', 'data.xlsx')).catch((e) => console.error(e));
  }
  dailyBackup();
  gate = createGate({ api, printKitchen: printRemoteKitchen, printTicket: (order, items, kind) => printRemoteKitchen(order, items, kind === 'void' ? 'إلغاء' : kind === 'remake' ? 'هالك — اعمله تاني' : 'المطبخ') });
  syncServer();
  syncTunnel();
}

app.whenReady().then(async () => {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  store = createStore(app.getPath('userData'), safeStorage);
  for (const f of ['view.tmp.db', 'view.tmp.db-wal', 'view.tmp.db-shm']) fs.rmSync(path.join(app.getPath('userData'), f), { force: true });
  // البرنامج المتسطب من قبل كده بيفضل هو الجهاز الأساسي من غير سؤال
  const saved = store.read();
  let first = saved.mode || (hasLocal() ? 'main' : 'new');
  if (first === 'remote' && !store.open(saved.code)) first = 'new';
  await begin(first);
  setInterval(() => cloudCopy(), 15 * 60 * 1000);
  setTimeout(() => cloudCopy(), 60 * 1000);
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1366,
    height: 800,
    show: false,
    title: 'Jireh POS',
    // الرنة لازم توصل في وقتها حتى لو البرنامج متصغر
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  win.maximize();
  win.show();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (url.split(/[?#]/)[0] !== win.webContents.getURL().split(/[?#]/)[0]) e.preventDefault(); });
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
});

app.on('window-all-closed', () => app.quit());
