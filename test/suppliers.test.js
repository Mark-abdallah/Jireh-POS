const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

test('supplier credit, part payment, payment and void', () => {
  const db = openDb(':memory:');
  db.exec("INSERT INTO ingredients (id, name, unit) VALUES (1, 'بن', 'جرام')");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveSupplier', { name: 'مورد البن' });
  api.call('addSupplierInvoice', { supplierId: 1, ingredientId: 1, qty: 1000, total: 500, terms: 'آجل', paid: 100, method: 'كاش', fromDrawer: true, dueOn: '2099-01-01' });
  const state = () => api.call('suppliers', { id: 1 });
  const stock = () => db.prepare('SELECT stock FROM ingredients WHERE id=1').get().stock;
  assert.equal(state().suppliers[0].balance, 400);
  assert.equal(stock(), 1000);
  assert.throws(() => api.call('paySupplier', { supplierId: 1, amount: 401, method: 'كاش' }));
  api.call('paySupplier', { supplierId: 1, amount: 400, method: 'كاش' });
  assert.equal(state().suppliers[0].balance, 0);
  const [payment, invoice] = state().rows;
  api.call('voidSupplierTxn', { id: payment.id });
  assert.equal(state().suppliers[0].balance, 400);
  api.call('voidSupplierTxn', { id: invoice.id });
  assert.equal(state().suppliers[0].balance, 0);
  assert.equal(stock(), 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM expenses WHERE voided=0').get().n, 0);
});

test('cash purchase picked from the supplier list shows in the statement', () => {
  const db = openDb(':memory:');
  db.exec("INSERT INTO ingredients (id, name, unit) VALUES (1, 'لبن', 'مل')");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveSupplier', { name: 'المزرعة' });
  assert.deepEqual(api.call('expenseLists').suppliers, ['المزرعة']);
  api.call('addDrawerExpense', { isPurchase: true, ingredientId: 1, qty: 5000, amount: 300, supplier: 'المزرعة' });
  const state = () => api.call('suppliers', { id: 1 });
  assert.deepEqual([state().suppliers[0].total, state().suppliers[0].balance, state().rows.length], [300, 0, 1]);
  const [expense] = api.call('expenseLists').rows;
  api.call('voidExpense', { id: expense.id });
  assert.deepEqual([state().suppliers[0].total, state().rows.length], [0, 0]);
  assert.equal(db.prepare('SELECT stock FROM ingredients').get().stock, 0);
});

test('credit purchases need a due date and alert the accountant before it', () => {
  const db = openDb(':memory:');
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveSupplier', { name: 'المزرعة' });
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  assert.throws(() => api.call('addExpense', { isPurchase: true, category: 'لبن', amount: 500, method: 'آجل', supplier: 'المزرعة' }), /ميعاد السداد/);
  assert.throws(() => api.call('addExpense', { category: 'كهرباء', amount: 500, method: 'آجل', supplier: 'المزرعة', dueOn: day(2) }), /للمشتريات/);
  api.call('addExpense', { isPurchase: true, category: 'لبن', amount: 500, method: 'آجل', supplier: 'المزرعة', dueOn: day(2) });
  api.call('addSupplierInvoice', { supplierId: 1, item: 'بن', total: 300, terms: 'آجل', dueOn: day(20) });
  // الآجل مبيطلعش فلوس من الدرج ولا يتحسب مصروف
  assert.equal(api.call('expenseLists').rows.length, 0);
  let state = api.call('suppliers', { id: 1 });
  assert.deepEqual(state.dues.map((d) => [d.item, d.remaining, d.days]), [['لبن', 500, 2], ['بن', 300, 20]]);
  assert.equal(state.suppliers[0].nextDue, day(2));
  const due = () => api.call('alerts').filter((a) => a.key.startsWith('due-')).map((a) => a.text);
  assert.match(due()[0], /فاضل 2 يوم على سداد 500 ج للمورد المزرعة/);
  // الدفعة بتتخصم من الأقرب في الميعاد الأول
  api.call('paySupplier', { supplierId: 1, amount: 600, method: 'كاش' });
  state = api.call('suppliers', { id: 1 });
  assert.deepEqual(state.dues.map((d) => [d.item, d.remaining]), [['بن', 200]]);
  assert.deepEqual(due(), []);
  api.call('saveSettings', { dueAlertDays: 30 });
  assert.match(due()[0], /200 ج/);
});
