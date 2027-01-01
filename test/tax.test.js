// الضريبة بتتجمع على اللي العميل يدفعه، ومبتتفتحش من غير نسبة
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

test('tax is added to what the customer pays, and cannot be turned on without a rate', () => {
  const db = openDb(':memory:');
  db.exec("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0'); INSERT INTO products (id, name, category, price) VALUES (1,'قهوة','قهوة',100)");
  const api = createApi(db);
  api.call('setup', { name: 'م', pin: '1234' });
  api.call('login', { name: 'م', pin: '1234' });
  const o = api.call('newOrder', { type: 'تيك أواي' }).id;
  api.call('addItem', { orderId: o, productId: 1 });
  assert.throws(() => api.call('saveSettings', { taxOn: '1', taxRate: '' }), /اكتب نسبة الضريبة/);
  assert.throws(() => api.call('saveSettings', { serviceOn: '1' }), /اكتب نسبة الخدمة/);
  assert.equal(api.call('order', { id: o }).due, 100);
  // جهاز اتحفظ عليه كده من قبل: بيبان، وباقي الإعدادات بتتحفظ عادي
  db.exec("INSERT OR REPLACE INTO settings VALUES ('taxOn','1'),('taxRate','')");
  assert.deepEqual(api.call('order', { id: o }).rates.noRate, ['الضريبة']);
  api.call('saveSettings', { taxOn: '1', taxRate: '', footer: 'شكرا' });
  api.call('saveSettings', { taxOn: '1', taxRate: '14' });
  // الأوردر المفتوح من قبل التغيير بياخد النسبة الجديدة
  const v = api.call('openOrders').find((x) => x.id === o);
  assert.deepEqual([v.subtotal, v.tax, v.due, v.rates.tax, v.rates.noRate], [100, 14, 114, 14, []]);
  assert.throws(() => api.call('pay', { orderId: o, payments: [{ method: 'كاش', amount: 100 }] }));
  api.call('pay', { orderId: o, payments: [{ method: 'كاش', amount: 114 }] });
  assert.equal(api.call('shift').expectedCash, 114);
});
