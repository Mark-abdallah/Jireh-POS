// الكاشير يلغي أوردر لسه متحاسبش بسبب، والملغي بيتراجع من صفحته
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup(file = ':memory:') {
  const db = openDb(file);
  db.exec("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0'),('payPhotos','0'); INSERT INTO products (id, name, category, price) VALUES (1,'قهوة','ساخن',100)");
  const api = createApi(db);
  const as = (name) => api.call('login', { name, pin: '1234' });
  api.call('setup', { name: 'م', pin: '1234' }); as('م');
  api.call('saveUser', { name: 'سارة', pin: '1234', role: 'cashier' });
  const order = (pay) => { const { id } = api.call('newOrder', { type: 'تيك أواي' }); api.call('addItem', { orderId: id, productId: 1 }); if (pay) api.call('pay', { orderId: id, payments: [{ method: 'كاش', amount: 100 }] }); return id; };
  return { db, api, as, order };
}

test('a cashier cancels an unpaid order with a reason; it is reviewed once for both pages', () => {
  const { api, as, order } = setup();
  as('سارة');
  const id = order();
  api.call('sendKitchen', { orderId: id });
  for (const reason of [undefined, '', '   ']) assert.throws(() => api.call('cancelOrder', { orderId: id, reason }), /سبب/);
  api.call('cancelOrder', { orderId: id, reason: ' العميل مشي ' });
  assert.throws(() => api.call('cancelOrder', { orderId: order(true), reason: 'غلط' }), /المدير/);
  assert.throws(() => api.call('cancelledOrders'), /مش مسموح/);
  const empty = api.call('newOrder', { type: 'تيك أواي' }).id;
  api.call('closeEmptyOrder', { orderId: empty }); // فاضي: مش ملغي
  as('م');
  const [r, ...rest] = api.call('cancelledOrders', {});
  assert.deepEqual([rest.length, r.id, r.reason, r.by, r.total, r.items, r.sent, r.paid_at, r.reviewed_at], [0, id, 'العميل مشي', 'سارة', 100, '1 × قهوة', 1, null, null]);
  assert.deepEqual(api.call('reviewCancelled', { ids: [id] }), { reviewed: 1 });
  assert.equal(api.call('cancelledOrders', { pending: true }).length, 0);
  assert.equal(api.call('cancelledOrders', {})[0].reviewed_by, 'م');
  assert.ok(!api.call('cashierOps', {}).some((o) => o.action === 'إلغاء أوردر'));
});

test('orders cancelled before this page appear in it, and whoever could cancel still can', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jireh-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a.db');
  const a = setup(file);
  const id = a.order(true);
  a.api.call('cancelOrder', { orderId: id, reason: 'قديم' });
  const perms = (db) => require('../electron/permissions')({ get: (q, ...v) => db.prepare(q).get(...v), run: () => {}, fail: (m) => { throw new Error(m); } });
  const ALL = perms(a.db).FEATURES.map((f) => f.id).filter((f) => !['cancel', 'cancelled', 'boxes'].includes(f));
  a.api.call('saveUser', { name: 'خاص', pin: '1234', role: 'waiter' });
  a.db.prepare("INSERT OR REPLACE INTO settings VALUES ('permissions', ?)").run(JSON.stringify({ known: ALL, roles: { cashier: ['pos', 'pay'] }, users: { خاص: ['pos', 'manage'] } }));
  a.db.exec('UPDATE orders SET cancel_log=NULL, cancel_total=NULL; PRAGMA user_version = 1');
  a.db.close();
  const db = openDb(file);
  t.after(() => db.close());
  const api = createApi(db);
  api.call('login', { name: 'م', pin: '1234' });
  const [r] = api.call('cancelledOrders', {});
  assert.deepEqual([r.id, r.reason, r.total, r.by, !!r.paid_at], [id, 'قديم', 100, 'م', true]);
  const p = perms(db).read();
  assert.ok(p.roles.cashier.includes('cancel') && p.users['خاص'].includes('cancel') && !p.users['خاص'].includes('cancelled'), JSON.stringify(p.users));
});
