// ورق التقفيل: البيع إجمالي بس، والصرف كله بتفاصيله
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const { daily, daySlip } = require('../electron/receipts');

test('the closing papers show sales totals only, and every expense in detail', () => {
  const db = openDb(':memory:');
  db.exec("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0'),('payPhotos','0'),('requirePhotos','0'); INSERT INTO products (id, name, category, price) VALUES (1,'كابتشينو','ساخن',100)");
  const api = createApi(db);
  api.call('setup', { name: 'م', pin: '1234' });
  api.call('login', { name: 'م', pin: '1234' });
  api.call('saveUser', { name: 'سارة', pin: '1234', role: 'cashier' });
  const spend = (o) => api.call('addExpense', { kind: 'متغير', ...o });
  spend({ category: 'نت', amount: 75, method: 'إنستاباي', note: 'شهر يناير' });
  spend({ category: 'غاز', amount: 40, method: 'كاش' });
  db.exec("UPDATE expenses SET from_drawer=0 WHERE category='غاز'"); // زي دفعة مورد من كاش بره الدرج
  api.call('login', { name: 'سارة', pin: '1234' });
  const { id } = api.call('newOrder', { type: 'تيك أواي' });
  for (let i = 0; i < 3; i++) api.call('addItem', { orderId: id, productId: 1 });
  api.call('pay', { orderId: id, payments: [{ method: 'كاش', amount: 300 }] });
  const type = api.call('drawer').types.find((t) => t === 'نت') || api.call('drawer').types[0];
  api.call('addDrawerExpense', { category: type, amount: 25, note: 'مشوار' });
  const s = api.call('closeShift', { actualCash: api.call('drawer').expectedCash, actualElectronic: 0 });
  const day = api.call('dayReport', { shiftId: s.id }); // بحساب الكاشير: كل المصروفات، مش بتاعته بس
  for (const html of [daySlip(day, {}), daily(day, {})]) {
    const text = html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
    assert.match(text, /إجمالي المبيعات\s+300/);
    assert.doesNotMatch(text, /كابتشينو|الأصناف المباعة|اللي دخل/);
    for (const part of [/شهر يناير/, /غاز/, /مشوار/, /كاش بره الدرج/, /إنستاباي/, /إجمالي المصروفات\s+140/]) assert.match(text, part);
  }
});
