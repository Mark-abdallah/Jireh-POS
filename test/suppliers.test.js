const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

test('supplier credit, part payment, payment and void', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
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
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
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
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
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

test('accountant edits a supplier invoice: value, due date and note; logged', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('saveSupplier', { name: 'مورد' });
  api.call('addSupplierInvoice', { supplierId: 1, item: 'بن', total: 1000, terms: 'آجل', paid: 0, dueOn: '2099-01-01' });
  const id = db.prepare('SELECT id FROM supplier_txns ORDER BY id DESC LIMIT 1').get().id;
  api.call('editSupplierInvoice', { id, total: 900, dueOn: '2099-02-01', note: 'خصم من المورد' });
  const row = db.prepare('SELECT total, due_on, note FROM supplier_txns WHERE id=?').get(id);
  assert.deepEqual([row.total, row.due_on, row.note], [900, '2099-02-01', 'خصم من المورد']);
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action='تعديل فاتورة مورد'").get());
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('editSupplierInvoice', { id, total: 1 }), /مش مسموح/);
});

test('previous balances: set for all suppliers at once, show as dues by date, and touch neither stock nor profit', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  api.call('saveSupplier', { name: 'أ', opening: 1000, openingDue: day(-3) });
  const id = () => api.call('suppliers').suppliers.find((s) => s.name === 'أ').id;
  assert.equal(api.call('saveSupplierBalances', { rows: [{ id: id(), amount: 1000, dueOn: day(-3) }, { name: 'ب', amount: 500, dueOn: day(5) }, { name: 'ج', amount: 300, dueOn: day(20) }, { name: 'د', amount: 200, dueOn: day(60) }, { name: 'هـ', amount: 50, dueOn: '' }, { name: '', amount: '', dueOn: '' }] }).count, 4);
  assert.deepEqual(api.call('suppliers').owed, { total: 2050, late: 1000, week: 500, month: 300, later: 200, open: 50 });
  assert.ok(api.call('alerts').some((a) => /سداد متأخر للمورد أ: 1000/.test(a.text)));
  // الحفظ مرة تانية مبيكررش الرصيد
  assert.equal(api.call('saveSupplierBalances', { rows: [{ id: id(), amount: 1000, dueOn: day(-3) }] }).count, 0);
  api.call('paySupplier', { supplierId: id(), amount: 400, method: 'كاش' });
  assert.equal(api.call('suppliers').owed.late, 600);
  assert.throws(() => api.call('saveSupplierBalances', { rows: [{ id: id(), amount: 399, dueOn: '' }] }), /أقل رصيد ينفع 400/);
  api.call('saveSupplierBalances', { rows: [{ id: id(), amount: 900, dueOn: day(2) }] });
  const s = api.call('suppliers', { id: id() });
  assert.deepEqual([s.suppliers.find((x) => x.name === 'أ').balance, s.owed.late, s.rows.length], [500, 0, 2]);
  // غلطة في سطر بتوقف الحفظ كله
  assert.throws(() => api.call('saveSupplierBalances', { rows: [{ name: 'جديد', amount: 5 }, { name: 'ب', amount: 5 }] }), /موجود في القايمة/);
  assert.ok(!api.call('suppliers').suppliers.some((x) => x.name === 'جديد'));
  assert.throws(() => api.call('voidSupplierTxn', { id: s.rows.find((r) => r.opening).id }), /أقل رصيد/);
  const tree = api.call('accountTree', { from: day(-1), to: day(1) });
  assert.deepEqual([tree.profit, tree.check], [0, 0]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stock_moves').get().n, 0);
});
