const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

const photo = 'data:image/jpeg;base64,AAAA';
const today = () => new Date().toLocaleDateString('en-CA');

test('every electronic payment, in or out, needs its receipt photo and shows in the review', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, category, price) VALUES (1, 'شاي', 'مشروبات', 100)");
  let n = 0;
  const api = createApi(db, { save: () => `p${n += 1}.jpg`, read: () => null });
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  // الأول من غير صورة بيترفض ومبيتسجلش حاجة، وبعدين بالصورة بيعدي
  const both = (name, args) => {
    const count = () => db.prepare('SELECT (SELECT COUNT(*) FROM expenses) + (SELECT COUNT(*) FROM payments) AS n').get().n;
    const before = count();
    assert.throws(() => api.call(name, args(undefined)), /صورة إيصال/, name);
    assert.equal(count(), before, name);
    return api.call(name, args(photo));
  };
  for (const method of ['فيزا', 'إنستاباي', 'فودافون كاش']) {
    const o = api.call('newOrder', { type: 'تيك أواي' });
    api.call('addItem', { orderId: o.id, productId: 1 });
    both('pay', (p) => ({ orderId: o.id, payments: [{ method, amount: 60, photo: p }, { method: 'كاش', amount: 40 }] }));
  }
  api.call('saveSupplier', { name: 'مورد' });
  const { id: supplierId } = db.prepare("SELECT id FROM suppliers WHERE name='مورد'").get();
  both('addPurchase', (p) => ({ supplierId, lines: [{ item: 'كوبايات', qty: 1, total: 200 }], invoiceTotal: 200, payments: { 'كاش': 50, 'إنستاباي': 150 }, photo: 'data:image/jpeg;base64,BBBB', proofs: { 'إنستاباي': p } }));
  both('addSupplierInvoice', (p) => ({ supplierId, item: 'مناديل', total: 90, terms: 'آجل', paid: 30, dueOn: '2099-01-01', method: 'فيزا', photo: p }));
  both('paySupplier', (p) => ({ supplierId, amount: 20, method: 'فودافون كاش', photo: p }));
  both('addExpense', (p) => ({ category: 'غاز', amount: 70, method: 'إنستاباي', photo: p }));
  both('payRent', (p) => ({ title: 'إيجار الكافيه', month: today().slice(0, 7), amount: 500, method: 'إنستاباي', photo: p }));
  api.call('saveEmployee', { name: 'أحمد', baseSalary: 3000, pin: '4321' });
  const { id: employeeId } = db.prepare("SELECT id FROM employees WHERE name='أحمد'").get();
  both('paySalary', (p) => ({ employeeId, month: today().slice(0, 7), method: 'فودافون كاش', photo: p }));
  // الكاش عمره ما بيطلب صورة تحويل
  api.call('paySupplier', { supplierId, amount: 10, method: 'كاش' });

  const rows = api.call('walletPayments', { from: today(), to: today() });
  assert.equal(rows.length, 9);
  assert.ok(rows.every((r) => r.photo));
  assert.equal(new Set(rows.map((r) => r.id)).size, 9);
  assert.equal(rows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0), 180);
  assert.equal(rows.filter((r) => r.amount < 0).reduce((s, r) => s + r.amount, 0), -(150 + 30 + 20 + 70 + 500 + 3000));
  // صورة الفاتورة وصورة التحويل الاتنين في الشيت
  const sheet = api.call('salesSheet', { from: '2000-01-01', to: '2099-01-01' }).expenses.find((e) => e.amount === 150);
  assert.ok(sheet.photo && sheet.invoice && sheet.photo !== sheet.invoice);

  // صاحب البيزنس يقدر يقفلها من الإعدادات، من غير ما يأثر على صور المصروفات
  api.call('saveSettings', { payPhotos: '0' });
  api.call('paySupplier', { supplierId, amount: 5, method: 'إنستاباي' });
  assert.throws(() => api.call('addExpense', { category: 'غاز', amount: 5, method: 'إنستاباي' }), /صورة/);
  assert.equal(api.call('walletPayments', { from: today(), to: today() }).filter((r) => !r.photo).length, 1);
  api.call('saveSettings', { payPhotos: '1', requirePhotos: '0' });
  assert.throws(() => api.call('paySupplier', { supplierId, amount: 5, method: 'إنستاباي' }), /صورة إيصال/);
  api.call('addExpense', { category: 'غاز', amount: 5, method: 'كاش' });
});

test('a booking deposit taken or returned electronically needs a photo', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveEventPricing', { kinds: [{ name: 'عيد ميلاد', base: 1000 }] });
  const d = new Date(Date.now() + 9 * 86400000).toLocaleDateString('en-CA');
  const e = api.call('saveEvent', { kind: 'عيد ميلاد', customer: 'منى', day: d, time: '18:00', hours: 3, tables: [4], guests: 10, fee: 1000 });
  assert.throws(() => api.call('addEventDeposit', { eventId: e.id, amount: 500, method: 'فيزا' }), /صورة إيصال/);
  api.call('addEventDeposit', { eventId: e.id, amount: 500, method: 'فيزا', photo });
  assert.throws(() => api.call('refundEventDeposit', { eventId: e.id, amount: 100, method: 'إنستاباي', reason: 'السعر قل' }), /صورة إيصال/);
  api.call('refundEventDeposit', { eventId: e.id, amount: 100, method: 'إنستاباي', reason: 'السعر قل', photo });
  assert.throws(() => api.call('cancelEvent', { id: e.id, reason: 'سفر', refund: 50, method: 'فودافون كاش' }), /صورة إيصال/);
  api.call('cancelEvent', { id: e.id, reason: 'سفر', refund: 50, method: 'فودافون كاش', photo });
  const rows = api.call('walletPayments', { from: today(), to: today() });
  assert.deepEqual(rows.map((r) => r.amount).sort((a, b) => a - b), [-100, -50, 500]);
  assert.ok(rows.every((r) => r.photo));
});
