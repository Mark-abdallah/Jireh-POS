const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const { freshStart } = require('../scripts/fresh-start');

test('fresh start: operations wiped and numbering restarts, menu, recipes, costs, settings and users kept, backup taken', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jireh-fresh-'));
  const file = path.join(dir, 'jireh.db');
  let db = openDb(file);
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.exec("INSERT INTO settings VALUES ('packingReady','2')");
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100); INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'لبن', 'مل', 0.05, 2000); INSERT INTO recipes (product_id, ingredient_id, qty) VALUES (1, 1, 200)");
  const api = createApi(db, { save: () => 'x.jpg', read: () => null });
  api.call('setup', { name: 'م', pin: '1234' });
  api.call('login', { name: 'م', pin: '1234' });
  for (let i = 0; i < 3; i += 1) {
    const o = api.call('newOrder', { type: 'تيك أواي' });
    api.call('addItem', { orderId: o.id, productId: 1 });
    api.call('pay', { orderId: o.id, payments: [{ method: 'كاش', amount: api.call('order', { id: o.id }).due }] });
  }
  db.close();
  fs.mkdirSync(path.join(dir, 'proofs'));
  const keep = freshStart(dir, 'x');
  db = openDb(file);
  for (const t of ['orders', 'payments', 'shifts', 'stock_moves', 'audit_log']) assert.equal(db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c, 0, t);
  assert.equal(db.prepare('SELECT price FROM products WHERE id=1').get().price, 100);
  assert.deepEqual({ ...db.prepare('SELECT unit_cost, stock FROM ingredients WHERE id=1').get() }, { unit_cost: 0.05, stock: 0 });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM recipes').get().c, 1);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='requirePhotos'").get().value, '0');
  assert.ok(fs.existsSync(path.join(keep, 'proofs')) && !fs.existsSync(path.join(dir, 'proofs')));
  assert.equal(new (require('node:sqlite').DatabaseSync)(path.join(keep, 'jireh.db')).prepare('SELECT COUNT(*) c FROM orders').get().c, 3);
  const again = createApi(db, { save: () => 'x.jpg', read: () => null });
  again.call('login', { name: 'م', pin: '1234' });
  assert.equal(again.call('status').needsOpening, true);
  assert.throws(() => again.call('newOrder', { type: 'تيك أواي' }), /جرد أول المدة/);
  again.call('applyOpening', { rows: [{ id: 1, actual: 1500 }] });
  assert.equal(again.call('newOrder', { type: 'تيك أواي' }).id, 1);
  db.close();
});

test('fresh start menu-only: only menu, recipes, preps and ingredients stay; the app goes back to first-run setup', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jireh-menu-'));
  const file = path.join(dir, 'jireh.db');
  let db = openDb(file);
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100); INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'لبن', 'مل', 0.05, 2000); INSERT INTO recipes (product_id, ingredient_id, qty) VALUES (1, 1, 200)");
  db.exec("INSERT INTO suppliers (name) VALUES ('بولا'); INSERT INTO waiters (name) VALUES ('بيتر'); INSERT INTO employees (name, job) VALUES ('أمل', 'محاسب')");
  const api = createApi(db, { save: () => 'x.jpg', read: () => null });
  api.call('setup', { name: 'م', pin: '1234' });
  db.close();
  freshStart(dir, 'y', { menuOnly: true });
  db = openDb(file);
  assert.deepEqual(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]), [['openingRequired', '1'], ['packingReady', '2']]);
  db.exec("DELETE FROM ingredients WHERE name IN ('طبق تغليف', 'كفر', 'كب هولدر', 'كيس تغليف')"); // خامات التغليف الجاهزة
  for (const t of ['users', 'employees', 'suppliers', 'waiters']) assert.equal(db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c, 0, t);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM products').get().c, 1);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM recipes').get().c, 1);
  assert.equal(db.prepare('SELECT unit_cost FROM ingredients').get().unit_cost, 0.05);
  assert.ok(db.prepare('SELECT COUNT(*) c FROM expense_types').get().c > 0);
  const again = createApi(db, { save: () => 'x.jpg', read: () => null });
  again.call('setup', { name: 'منال', pin: 'Jireh@2027' });
  again.call('login', { name: 'منال', pin: 'Jireh@2027' });
  // أول حاجة جرد أول المدة: قبله مفيش بيع ولا مشتريات
  assert.equal(again.call('status').needsOpening, true);
  for (const name of ['newOrder', 'addPurchase', 'openingCash', 'applyCount']) assert.throws(() => again.call(name, { type: 'تيك أواي' }), /جرد أول المدة/, name);
  assert.throws(() => again.call('applyOpening', { rows: [] }), /لازم تكتب رصيد كل الخامات/);
  assert.throws(() => again.call('applyOpening', { rows: [{ id: 1, actual: -3 }] }), /رقم من 0/);
  const r = again.call('applyOpening', { rows: [{ id: 1, actual: 2000 }] });
  assert.equal(r.value, 100);
  assert.equal(db.prepare('SELECT stock FROM ingredients WHERE id=1').get().stock, 2000);
  assert.equal(again.call('status').needsOpening, false);
  assert.throws(() => again.call('applyOpening', { rows: [{ id: 1, actual: 5 }] }), /اتسجل قبل كده/);
  // رصيد أول المدة مش مكسب ولا فرق جرد
  const o = again.call('newOrder', { type: 'تيك أواي' });
  assert.equal(o.id, 1);
  again.call('addItem', { orderId: o.id, productId: 1 });
  again.call('pay', { orderId: o.id, payments: [{ method: 'كاش', amount: again.call('order', { id: o.id }).due }] });
  assert.equal(db.prepare('SELECT stock FROM ingredients WHERE id=1').get().stock, 1800);
  const day = db.prepare('SELECT business_date d FROM shifts').get().d;
  const rep = again.call('report', { from: day, to: day });
  assert.equal(rep.countDiff, 0);
  assert.equal(rep.profit, rep.net - rep.cost);
  db.close();
});

test('starter data for a customer copy: master data only, no accounts, PINs, keys or traces of sales, source untouched', () => {
  const { startData } = require('../scripts/start-data');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jireh-source-'));
  const file = path.join(dir, 'jireh.db');
  let db = openDb(file);
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100); INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'لبن', 'مل', 0.05, 2000); INSERT INTO recipes (product_id, ingredient_id, qty) VALUES (1, 1, 200); INSERT INTO settings VALUES ('qrSecret','SECRET-KEY-123')");
  db.exec("INSERT INTO assets (name, bought_on, cost, life_years) VALUES ('ماكينة', '2026-01-01', 1000, 5); INSERT INTO reviews (order_id, at, comment) VALUES (1, '2026-01-01', 'x')");
  const api = createApi(db, { save: () => 'x.jpg', read: () => null });
  api.call('setup', { name: 'SecretUser', pin: '1234' });
  api.call('login', { name: 'SecretUser', pin: '1234' });
  const o = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: o.id, productId: 1 });
  db.close();
  const out = path.join(dir, 'start.db');
  startData(dir, out);
  const raw = fs.readFileSync(out, 'latin1');
  assert.ok(!raw.includes('SecretUser') && !raw.includes('SECRET-KEY-123'));
  assert.equal(new (require('node:sqlite').DatabaseSync)(file).prepare('SELECT COUNT(*) c FROM orders').get().c, 1);
  db = openDb(out);
  const n = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
  assert.deepEqual(['users', 'orders', 'order_items', 'audit_log', 'reviews', 'assets', 'products', 'recipes'].map(n), [0, 0, 0, 0, 0, 1, 1, 1]);
  const again = createApi(db, { save: () => 'x.jpg', read: () => null });
  assert.deepEqual([again.call('status').needsSetup, again.call('status').needsOpening], [true, true]);
  db.close();
});
