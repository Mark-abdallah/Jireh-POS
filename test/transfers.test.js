// تحويل من خزنة لخزنة: الدرج والإلكتروني بيتحركوا، والمبيعات والأرباح لأ
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  db.exec("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0'),('payPhotos','0'); INSERT INTO products (id, name, category, price) VALUES (1,'قهوة','ساخن',200)");
  const api = createApi(db);
  const as = (name) => api.call('login', { name, pin: '1234' });
  api.call('setup', { name: 'م', pin: '1234' });
  as('م');
  for (const name of ['سارة', 'علي']) api.call('saveUser', { name, pin: '1234', role: 'cashier' });
  as('سارة');
  api.call('openingCash', { amount: 100 });
  const sell = (method, qty) => { const { id } = api.call('newOrder', { type: 'تيك أواي' }); for (let i = 0; i < qty; i++) api.call('addItem', { orderId: id, productId: 1 }); api.call('pay', { orderId: id, payments: [{ method, amount: 200 * qty }] }); };
  sell('كاش', 5); sell('إنستاباي', 1);
  const move = (from, to, amount, extra) => api.call('addTransfer', { from, to, amount, reason: 'إيداع', takenBy: 'كريم', ...extra });
  const box = () => { const d = api.call('drawer'); return [d.expectedCash, d.expectedElectronic]; };
  return { db, api, as, move, box };
}

test('cash goes to InstaPay and back, with who and why; sales stay the same', () => {
  const { db, api, as, move, box } = setup();
  assert.deepEqual(box(), [1100, 200]);
  move('كاش', 'إنستاباي', 1000);
  assert.deepEqual(box(), [100, 1200]);
  const t = api.call('drawer').transfers[0];
  assert.deepEqual([t.method, t.to_method, t.amount, t.reason, t.taken_by, t.by], ['كاش', 'إنستاباي', 1000, 'إيداع', 'كريم', 'سارة']);
  move('إنستاباي', 'كاش', 300);
  assert.deepEqual(box(), [400, 900]);
  // بين طريقتين إلكتروني: الإجمالي زي ما هو
  move('إنستاباي', 'فودافون كاش', 100);
  assert.deepEqual(box(), [400, 900]);
  assert.match(db.prepare("SELECT details FROM audit_log WHERE action='تحويل من خزنة لخزنة' ORDER BY id LIMIT 1").get().details, /1000 ج من كاش لـ إنستاباي — السبب: إيداع — أخد الفلوس: كريم/);
  const closed = api.call('closeShift', { actualCash: 400, actualElectronic: 900 });
  assert.deepEqual([closed.expected_cash, closed.expected_electronic, closed.charged], [400, 900, null]);
  const day = api.call('dayReport', { shiftId: closed.id });
  const { daily, daySlip } = require('../electron/receipts');
  for (const print of [daily, daySlip]) assert.match(print(day, {}), /تحويل من خزنة لخزنة[\s\S]*كريم/);
  assert.throws(() => api.call('voidTransfer', { id: t.id }), /اتقفل/);
  as('م');
  const today = closed.business_date;
  const r = api.call('report', { from: today, to: today });
  assert.deepEqual([r.net, r.byMethod.map((m) => m.amount)], [1200, [1000, 200]]);
});

test('money from earlier days can come back to the drawer without a negative day', () => {
  const { move, box } = setup();
  move('إنستاباي', 'كاش', 500);
  assert.deepEqual(box(), [1600, 0]);
});

test('bad transfers are refused, and only the one who made it or the accountant can cancel it', () => {
  const { api, as, move, box } = setup();
  assert.throws(() => move('كاش', 'كاش', 10), /مختلفتين/);
  assert.throws(() => move('كاش', 'إنستاباي', 1100.5), /أكتر من اللي في الدرج/);
  assert.throws(() => move('كاش', 'إنستاباي', 0), /المبلغ/);
  assert.throws(() => move('كاش', 'آجل', 10), /الخزنة/);
  assert.throws(() => move('كاش', 'إنستاباي', 10, { reason: ' ' }), /سبب/);
  assert.throws(() => move('كاش', 'إنستاباي', 10, { takenBy: '' }), /أخد الفلوس/);
  assert.deepEqual(box(), [1100, 200]);
  move('كاش', 'إنستاباي', 10);
  const { id } = api.call('drawer').transfers[0];
  as('علي'); assert.throws(() => api.call('voidTransfer', { id }), /اللي سجلته/);
  as('م'); api.call('voidTransfer', { id });
  assert.deepEqual(box(), [1100, 200]);
});

test('renaming a payment method renames it in transfers, and a used one cannot be deleted', () => {
  const { db, api, as, move } = setup();
  move('كاش', 'فودافون كاش', 50);
  as('م');
  const rows = api.call('payMethods').map((m) => ({ was: m.name, name: m.name === 'فودافون كاش' ? 'محفظة' : m.name, nameEn: m.nameEn, active: m.active }));
  api.call('savePayMethods', { rows });
  assert.equal(db.prepare('SELECT to_method FROM transfers').get().to_method, 'محفظة');
  assert.throws(() => api.call('savePayMethods', { rows: rows.filter((r) => r.name !== 'محفظة').map((r) => ({ ...r, was: r.name })) }), /متسجل بيها/);
});
