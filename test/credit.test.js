// آجل العملاء: حساب على اسم عميل، وتحصيله من درج يومه
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const receipts = require('../electron/receipts');

function setup() {
  const db = openDb(':memory:');
  db.exec("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0'), ('payPhotos','0'); INSERT INTO products (id, name, category, price) VALUES (1, 'قهوة', 'قهوة', 100)");
  const api = createApi(db);
  api.call('setup', { name: 'المدير', pin: '1234' });
  api.call('login', { name: 'المدير', pin: '1234' });
  const order = (qty = 1) => {
    const id = api.call('newOrder', { type: 'تيك أواي' }).id;
    for (let i = 0; i < qty; i++) api.call('addItem', { orderId: id, productId: 1 });
    return id;
  };
  return { db, api, order, day: () => api.call('shift').business_date };
}

test('a bill goes on a customer, stays out of the drawer, and enters it when collected', () => {
  const { api, order, day } = setup();
  const { id } = api.call('saveCustomer', { name: ' أحمد  سمير ', phone: '010' });
  const a = api.call('pay', { orderId: order(2), customerId: id, credit: 200 });
  assert.deepEqual([a.status, a.credit, a.customer, a.payments.length], ['paid', 200, 'أحمد سمير', 0]);
  api.call('pay', { orderId: order(3), customerId: id, credit: 180, payments: [{ method: 'كاش', amount: 100 }, { method: 'فيزا', amount: 20 }] });
  let s = api.call('shift');
  assert.deepEqual([s.expectedCash, s.expectedElectronic, s.creditTotal, s.openOrders], [100, 20, 380, 0]);
  assert.deepEqual(api.call('drawer').owing.map((c) => [c.name, c.balance]), [['أحمد سمير', 380]]);

  assert.throws(() => api.call('collectCredit', { id, amount: 381, method: 'كاش' }), /380/);
  assert.throws(() => api.call('collectCredit', { id, amount: 0, method: 'كاش' }));
  assert.throws(() => api.call('collectCredit', { id, amount: 10, method: 'آجل' }));
  assert.equal(api.call('collectCredit', { id, amount: 300, method: 'كاش' }).balance, 80);
  assert.equal(api.call('collectCredit', { id, amount: 80, method: 'فيزا' }).balance, 0);
  s = api.call('shift');
  assert.deepEqual([s.expectedCash, s.expectedElectronic], [400, 100]);
  assert.equal(api.call('drawer').owing.length, 0);

  const r = api.call('report', { from: day(), to: day() });
  assert.deepEqual([r.net, r.creditGiven, r.creditCollected, r.creditOwed], [500, 380, 380, 0]);
  assert.deepEqual(r.byMethod.map((m) => [m.method, m.amount]), [['كاش', 400], ['فيزا', 100]]);
  const b = api.call('books', { from: day(), to: day() });
  assert.deepEqual([b.daily[0].cash, b.daily[0].electronic, b.daily[0].creditGiven, b.daily[0].creditCollected], [400, 100, 380, 380]);
  assert.deepEqual(b.sales.map((x) => x.methods).sort(), ['آجل', 'كاش + فيزا + آجل'].sort());
  const sheet = api.call('salesSheet', { from: day(), to: day() });
  assert.deepEqual([sheet.collections.length, sheet.orders[0].customer, sheet.methods.includes('آجل')], [2, 'أحمد سمير', false]);
  assert.ok(api.call('walletPayments', { from: day(), to: day() }).some((w) => w.type === 'تحصيل آجل أحمد سمير' && w.amount === 80));
  const ledger = api.call('customers', { id }).rows;
  assert.deepEqual([ledger.length, ledger[0].balance], [4, 0]);

  const settings = { width: '80' };
  assert.match(receipts.customer(a, settings), /آجل على أحمد سمير/);
  const report = api.call('dayReport', { shiftId: s.id });
  assert.match(receipts.daySlip(report, settings), /تحصيل آجل كاش/);
  assert.match(receipts.daily(report, settings), /آجل النهارده على العملاء/);
});

test('an unpaid debt carries over a closed day and is collected into the next one', () => {
  const { api, order } = setup();
  const { id } = api.call('saveCustomer', { name: 'منى' });
  const orderId = order();
  api.call('pay', { orderId, customerId: id, credit: 100 });
  const closed = api.call('closeShift', { actualCash: 0, actualElectronic: 0 });
  assert.equal(closed.expectedCash, 0);
  assert.equal(api.call('customers').owed, 100);
  api.call('collectCredit', { id, amount: 40, method: 'كاش' });
  const next = api.call('shift');
  assert.notEqual(next.id, closed.id);
  assert.equal(next.expectedCash, 40);
  assert.equal(api.call('dayReport', { shiftId: closed.id }).expectedCash, 0);
  const first = api.call('customers', { id }).rows.find((r) => r.id);
  api.call('closeShift', { actualCash: 40, actualElectronic: 0 });
  assert.throws(() => api.call('voidCollection', { id: first.id }), /اتقفل/);
  assert.equal(api.call('customers').owed, 60);
});

test('credit needs a customer, the right total and the permission', () => {
  const { api, order } = setup();
  const { id } = api.call('saveCustomer', { name: 'منى' });
  const orderId = order();
  assert.throws(() => api.call('pay', { orderId, credit: 100 }), /اسم العميل/);
  assert.throws(() => api.call('pay', { orderId, credit: 100, customerId: 99 }), /العميل مش موجود/);
  assert.throws(() => api.call('pay', { orderId, credit: 90, customerId: id }), /لازم يساوي 100/);
  assert.throws(() => api.call('pay', { orderId, credit: -5, customerId: id, payments: [{ method: 'كاش', amount: 105 }] }));
  assert.throws(() => api.call('pay', { orderId, payments: [{ method: 'آجل', amount: 100 }] }), /طريقة دفع/);
  assert.throws(() => api.call('saveCustomer', { name: 'منى' }), /مسجل/);
  assert.equal(api.call('order', { id: orderId }).status, 'open');
  // الكاشير مسموح له من الأول
  api.call('saveUser', { name: 'كاشير', role: 'cashier', pin: '5678' });
  api.call('login', { name: 'كاشير', pin: '5678' });
  assert.equal(api.call('customers').customers.length, 1);
  api.call('pay', { orderId, credit: 100, customerId: id });
});

test('cancelling a credit order clears its debt, but not after the customer paid it', () => {
  const { api, order } = setup();
  const { id } = api.call('saveCustomer', { name: 'منى' });
  const orderId = order();
  api.call('pay', { orderId, customerId: id, credit: 100 });
  api.call('collectCredit', { id, amount: 30, method: 'كاش' });
  assert.throws(() => api.call('cancelOrder', { orderId, reason: 'غلط' }), /الغي التحصيل/);
  api.call('voidCollection', { id: api.call('customers', { id }).rows.find((r) => r.id).id });
  assert.equal(api.call('shift').expectedCash, 0);
  api.call('cancelOrder', { orderId, reason: 'غلط' });
  assert.equal(api.call('customers').owed, 0);
  assert.equal(api.call('shift').creditTotal, 0);
  assert.throws(() => api.call('deleteCustomer', { id }), /متسجلة/);
  const other = api.call('saveCustomer', { name: 'زيادة' }).id;
  api.call('deleteCustomer', { id: other });
  assert.equal(api.call('customers').customers.length, 1);
});
