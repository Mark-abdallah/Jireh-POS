// اللي كان ثابت في الكود وبقى من البرنامج: طرق الدفع وأنواع اللبن واسترجاع النسخ
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const { encrypt } = require('../electron/cloud-copy');
const restore = require('../electron/restore');

function setup(file = ':memory:') {
  const db = openDb(file);
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec(`INSERT INTO products (id, name, price, category) VALUES (1, 'لاتيه', 100, 'قهوة');
    INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'لبن كامل الدسم', 'مل', 0.05, 10000), (2, 'لبن شوفان', 'مل', 0.2, 10000), (3, 'بن', 'كيلو', 1, 1000), (4, 'مشروب اللوز', 'جرام', 0.3, 5000), (5, 'لبن مكثف', 'جرام', 1, 100);
    INSERT INTO recipes VALUES (1, 1, 200), (1, 3, 18);`);
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  const sell = (method, extra = {}) => {
    const o = api.call('newOrder', { type: 'تيك أواي' });
    api.call('addItem', { orderId: o.id, productId: 1, ...extra });
    const due = api.call('order', { id: o.id }).due;
    api.call('pay', { orderId: o.id, payments: [{ method, amount: due }] });
    return { id: o.id, due };
  };
  return { db, api, sell, stock: (id) => db.prepare('SELECT stock FROM ingredients WHERE id=?').get(id).stock };
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('payment methods: a new one sells, a rename follows old money, and one in use can only be turned off', () => {
  const { db, api, sell } = setup();
  const rows = () => api.call('payMethods').map((m) => ({ was: m.name, name: m.name, nameEn: m.nameEn, active: m.active }));
  assert.deepEqual(api.call('menu').methods, ['كاش', 'فيزا', 'إنستاباي', 'فودافون كاش']);
  assert.throws(() => sell('تحويل بنكي'), /غير معروفة/);
  api.call('savePayMethods', { rows: [...rows(), { name: 'تحويل بنكي', nameEn: 'Bank transfer', active: true }] });
  assert.equal(api.call('names')['تحويل بنكي'], 'Bank transfer');
  sell('تحويل بنكي'); sell('فيزا'); sell('كاش');
  assert.equal(api.call('drawer').cashSales, 100);
  api.call('addExpense', { category: 'كهرباء', amount: 50, method: 'فيزا', note: '' });
  // اتنين يبدلوا أسمائهم مع بعض، والفلوس القديمة تمشي مع كل واحدة
  api.call('savePayMethods', { rows: rows().map((r) => ({ ...r, name: { 'فيزا': 'ماكينة البنك', 'تحويل بنكي': 'فيزا' }[r.name] || r.name })) });
  const by = Object.fromEntries(api.call('report', { from: today(), to: today() }).byMethod.map((m) => [m.method, m.amount]));
  assert.deepEqual(by, { 'كاش': 100, 'ماكينة البنك': 100, 'فيزا': 100 });
  assert.equal(db.prepare("SELECT method FROM expenses WHERE category='كهرباء'").get().method, 'ماكينة البنك');
  // المستخدمة بتتقفل بس، وبتفضل في التقارير
  assert.throws(() => api.call('savePayMethods', { rows: rows().filter((r) => r.name !== 'فيزا') }), /اقفلها/);
  api.call('savePayMethods', { rows: rows().filter((r) => r.name !== 'فودافون كاش').map((r) => (r.name === 'فيزا' ? { ...r, active: false } : r)) });
  assert.deepEqual(api.call('menu').methods, ['كاش', 'ماكينة البنك', 'إنستاباي']);
  assert.throws(() => sell('فيزا'), /غير معروفة/);
  assert.ok(api.call('salesSheet', { from: today(), to: today() }).methods.includes('فيزا'));
  assert.equal(api.call('report', { from: today(), to: today() }).byMethod.length, 3);
  // الكاش والآجل محجوزين
  assert.throws(() => api.call('savePayMethods', { rows: rows().map((r) => (r.name === 'كاش' ? { ...r, active: false } : r)) }), /الكاش/);
  assert.throws(() => api.call('savePayMethods', { rows: rows().filter((r) => r.name !== 'كاش') }), /الكاش/);
  assert.throws(() => api.call('savePayMethods', { rows: [...rows(), { name: 'اجل' }] }), /محجوز/);
  assert.throws(() => api.call('savePayMethods', { rows: [...rows(), { name: 'انستاباي' }] }), /مكررة/);
  assert.deepEqual(createApi(db).call('status').users.length, 1);
});

test('milk types: renaming keeps the choice working, and any ingredient can be a type or the base', () => {
  const { api, sell, stock } = setup();
  const menu = () => api.call('menu');
  assert.deepEqual([menu().baseMilk.name, menu().milks.map((m) => m.name)], ['لبن كامل الدسم', ['لبن شوفان']]);
  assert.equal(sell('كاش', { milkId: 2 }).due, 145);
  api.call('renameIngredient', { id: 1, name: 'لبن جهينة' });
  api.call('renameIngredient', { id: 2, name: 'مشروب الشوفان' });
  assert.deepEqual([menu().products[0].hasMilk, menu().baseMilk.name, menu().milks.map((m) => m.name)], [true, 'لبن جهينة', ['مشروب الشوفان']]);
  assert.equal(sell('كاش', { milkId: 2 }).due, 145);
  assert.deepEqual([stock(1), stock(2)], [10000, 9600]);
  // نوع جديد اسمه مش «لبن»، والشوفان يتشال
  assert.throws(() => api.call('saveMilkTypes', { base: 1, types: [{ id: 1 }, { id: 3 }] }), /نفس الوحدة/);
  assert.throws(() => api.call('saveMilkTypes', { base: 2, types: [{ id: 1 }] }), /الأساسي/);
  api.call('saveMilkTypes', { base: 1, types: [{ id: 1, nameEn: 'Whole milk' }, { id: 4, nameEn: 'Almond drink' }] });
  assert.deepEqual(menu().milks.map((m) => m.name), ['مشروب اللوز']);
  assert.equal(menu().baseMilk.nameEn, 'Whole milk');
  sell('كاش', { milkId: 4 });
  assert.equal(stock(4), 4800);
  sell('كاش');
  assert.equal(stock(1), 9800);
  api.call('saveMilkTypes', { base: null, types: [] });
  assert.equal(menu().products[0].hasMilk, false);
});

test('restoring a backup: checked first, replaces everything, and the current data stays in a safety copy', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const live = path.join(dir, 'jireh.db');
  const backups = path.join(dir, 'backups');
  fs.mkdirSync(backups);
  const a = setup(live);
  a.sell('كاش');
  const old = path.join(backups, 'jireh-2026-01-01.db');
  a.db.prepare('VACUUM INTO ?').run(old);
  a.sell('كاش'); a.sell('كاش');
  // ملفات غلط متعديش ومتلمسش حاجة
  fs.writeFileSync(path.join(dir, 'bad.db'), 'hello');
  fs.writeFileSync(path.join(dir, 'cut.db'), fs.readFileSync(old).subarray(0, 9000));
  const empty = path.join(dir, 'empty.db'); openDb(empty).close();
  for (const f of ['bad.db', 'cut.db', 'empty.db']) assert.throws(() => restore.prepare({ file: path.join(dir, f), dir }), /مش نسخة سليمة/, f);
  assert.equal(restore.apply(dir), false);
  // النسخة المشفرة بكلمة سرها
  const sealed = path.join(dir, 'jireh-last.jpc');
  fs.writeFileSync(sealed, encrypt(fs.readFileSync(old), 'secret-pass'));
  assert.throws(() => restore.prepare({ file: sealed, pass: 'nope', dir }), /كلمة سر/);
  assert.equal(restore.prepare({ file: sealed, pass: 'secret-pass', dir }).orders, 1);
  assert.equal(restore.prepare({ file: old, dir }).orders, 1);
  assert.equal(restore.summary(a.db).orders, 3);
  const safety = restore.stage({ db: a.db, dir, by: 'محاسب', role: 'accountant', at: '2026-01-02 10:00:00', name: 'jireh-2026-01-01.db' });
  a.db.close();
  assert.equal(restore.apply(dir), true);
  const back = openDb(live);
  assert.equal(restore.summary(back).orders, 1);
  assert.match(back.prepare('SELECT action, details FROM audit_log ORDER BY id DESC').get().details, /before-restore/);
  // وينفع يرجع في اللي عمله
  assert.equal(restore.list(backups).find((b) => b.name === safety).kind, 'قبل استرجاع');
  assert.equal(restore.prepare({ file: path.join(backups, safety), dir }).orders, 3);
  restore.cancel(dir);
  back.close();
  assert.deepEqual(fs.readdirSync(dir).filter((f) => /restore|wal|shm/.test(f)), []);
});
