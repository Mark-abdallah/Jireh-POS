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
  for (const t of ['users', 'employees', 'suppliers', 'waiters', 'settings']) assert.equal(db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c, 0, t);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM products').get().c, 1);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM recipes').get().c, 1);
  assert.equal(db.prepare('SELECT unit_cost FROM ingredients').get().unit_cost, 0.05);
  assert.ok(db.prepare('SELECT COUNT(*) c FROM expense_types').get().c > 0);
  const again = createApi(db, { save: () => 'x.jpg', read: () => null });
  again.call('setup', { name: 'منال', pin: 'Jireh@2027' });
  again.call('login', { name: 'منال', pin: 'Jireh@2027' });
  assert.equal(again.call('newOrder', { type: 'تيك أواي' }).id, 1);
  db.close();
});
