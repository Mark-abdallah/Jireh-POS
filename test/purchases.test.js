const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi, localDate } = require('../electron/api');

const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDate(d); };

function setup() {
  const db = openDb(':memory:');
  db.exec(`INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'لبن كامل الدسم', 'مل', 0.05, 0), (2, 'بن إسبريسو', 'جرام', 1, 0), (3, 'شاي فتلة', 'فتلة', 0.5, 0);
    INSERT INTO suppliers (id, name) VALUES (1, 'جهينة');`);
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('login', { name: 'كاشير', pin: '5555' });
  const stock = (id) => db.prepare('SELECT stock, unit_cost FROM ingredients WHERE id=?').get(id);
  return { db, api, stock };
}

test('cashier invoice: many items in their units, total review, split cash/instapay/credit', () => {
  const { db, api, stock } = setup();
  const lines = [{ ingredientId: 1, qty: 10000, total: 600 }, { ingredientId: 2, qty: 1000, total: 1000 }, { ingredientId: 3, qty: 100, total: 50 }, { item: 'مناديل', qty: 2, total: 50 }];
  const base = { supplierId: 1, lines, invoiceTotal: 1700, payments: { 'كاش': 500, 'إنستاباي': 200 }, dueOn: inDays(14) };
  assert.throws(() => api.call('addPurchase', { ...base, invoiceTotal: 1650 }), /مش زي مجموع/);
  assert.throws(() => api.call('addPurchase', { ...base, dueOn: '' }), /امتى/);
  assert.throws(() => api.call('addPurchase', { ...base, supplierId: null }), /المورد العام كاش بس/);
  const done = api.call('addPurchase', base);
  assert.deepEqual([done.total, done.paid, done.credit], [1700, 700, 1000]);
  // اللبن 0.06 بعيد عن 0.05 بأقل من 30% فالتكلفة اتحدثت، والمخزن بوحدته
  assert.deepEqual([stock(1).stock, stock(1).unit_cost, stock(3).stock], [10000, 0.06, 100]);
  assert.deepEqual(db.prepare('SELECT method, amount, from_drawer FROM expenses ORDER BY id').all().map((r) => [r.method, r.amount, r.from_drawer]), [['كاش', 500, 1], ['إنستاباي', 200, 0]]);
  assert.equal(api.call('drawer').expectedCash, -500);

  // كشف المورد: الآجل بميعاده
  api.call('login', { name: 'محاسب', pin: '1234' });
  const dues = api.call('suppliers', { id: 1 }).dues;
  assert.deepEqual([dues[0].remaining, dues[0].dueOn], [1000, inDays(14)]);
  assert.throws(() => api.call('voidExpense', { id: 1 }), /شاشة المشتريات/);

  // الكاشير يلغي فاتورته: المخزن والمصروفات والآجل يرجعوا
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('voidPurchase', { id: done.id }), /سبب/);
  api.call('voidPurchase', { id: done.id, reason: 'اتسجلت غلط' });
  assert.equal(stock(1).stock, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM expenses WHERE voided=0').get().n, 0);
});

test('general supplier is quick cash; odd price from cashier keeps cost and alerts', () => {
  const { api, stock } = setup();
  const r = api.call('addPurchase', { supplierId: null, storeName: 'سوبر ماركت', lines: [{ ingredientId: 2, qty: 100, total: 300 }], invoiceTotal: 300, payments: { 'كاش': 300 } });
  assert.deepEqual(r.unusual.length, 1);
  assert.deepEqual([stock(2).stock, stock(2).unit_cost], [100, 1]); // سعر غريب من الكاشير ميغيرش التكلفة
  assert.ok(api.call('alerts').some((a) => a.key.startsWith('pline-')));
  assert.equal(api.call('purchaseLists').invoices[0].supplier_name, 'مورد عام — سوبر ماركت');
});
