// مسح عمليات البيع بس، والخامات ترجع، والباقي ميتلمسش
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const clearSales = require('../electron/clear-sales');

function setup() {
  const db = openDb(':memory:');
  db.exec(`INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0'), ('payPhotos','0'), ('requirePhotos','0');
    INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1,'بن','جرام',1,1000),(2,'سكر','جرام',1,1000);
    INSERT INTO products (id, name, category, price) VALUES (1,'قهوة','قهوة',100); INSERT INTO recipes VALUES (1,1,10),(1,2,5)`);
  const api = createApi(db);
  api.call('setup', { name: 'م', pin: '1234' });
  api.call('login', { name: 'م', pin: '1234' });
  const sell = (pay) => { const o = api.call('newOrder', { type: 'تيك أواي' }).id; api.call('addItem', { orderId: o, productId: 1 }); if (pay) api.call('pay', { orderId: o, ...pay }); return o; };
  const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  const stock = (id) => db.prepare('SELECT stock FROM ingredients WHERE id=?').get(id).stock;
  return { db, api, sell, n, stock };
}
const cash = (amount) => ({ payments: [{ method: 'كاش', amount }] });

test('clearing sales removes every order with its discounts, cancellations and credit, returns stock, and keeps the rest', () => {
  const { db, api, sell, n, stock } = setup();
  const customer = api.call('saveCustomer', { name: 'منى' }).id;
  api.call('openingCash', { amount: 500 });
  sell(cash(100));
  sell({ ...cash(90), discount: 10, discountReason: 'خصم' });
  api.call('addDrawerExpense', { category: api.call('drawer').types[0], amount: 30, note: '' });
  api.call('closeShift', { actualCash: 655, actualElectronic: 0 }); // عجز 5
  api.call('cancelOrder', { orderId: sell(cash(100)), reason: 'مرتجع' });
  sell({ customerId: customer, credit: 100 });
  api.call('collectCredit', { id: customer, amount: 40, method: 'كاش' });
  sell(); // مفتوح
  assert.deepEqual([stock(1), stock(2)], [970, 985]);
  const log = n('audit_log');

  const c = clearSales(db);
  assert.deepEqual([c.summary().orders, c.summary().paid, c.summary().open, c.summary().cancelled, c.summary().discount, c.summary().owed], [5, 3, 1, 1, 10, 60]);
  c.clear();
  for (const t of ['orders', 'order_items', 'payments', 'customer_payments', 'reviews', 'guest_requests']) assert.equal(n(t), 0, t);
  assert.deepEqual([stock(1), stock(2)], [1000, 1000]);
  assert.deepEqual([n('expenses'), n('customers'), n('products'), n('audit_log')], [1, 1, 1, log]);
  assert.equal(api.call('customers').owed, 0);
  const first = db.prepare('SELECT * FROM shifts WHERE closed_at IS NOT NULL').get();
  assert.deepEqual([first.expected_cash, first.actual_cash], [470, 465]);
  assert.equal(api.call('dayReport', { shiftId: first.id }).expectedCash, 470);
  assert.equal(api.call('shift').expectedCash, 0);
  const r = api.call('report', { from: '2000-01-01', to: '2999-12-31' });
  assert.deepEqual([r.orders, r.net, r.discount, r.expenses, r.cashDiff], [0, 0, 0, 30, -5]);
  sell(cash(100)); // البيع شغال بعدها
  assert.equal(api.call('shift').expectedCash, 100);
});

test('what was sold before a stock count is not returned twice, and a day with nothing but sales goes away', () => {
  const { db, api, sell, n, stock } = setup();
  sell(cash(100));
  db.exec("UPDATE stock_moves SET at='2020-01-01 10:00:00'");
  api.call('applyCount', { rows: [{ id: 1, actual: 950 }] });
  db.exec("UPDATE stock_counts SET at='2020-01-02 10:00:00'");
  sell(cash(100));
  assert.deepEqual([stock(1), stock(2)], [940, 990]);
  api.call('closeShift', { actualCash: 200, actualElectronic: 0 });
  clearSales(db).clear();
  assert.deepEqual([stock(1), stock(2)], [950, 1000]);
  assert.equal(n('shifts'), 0);
  assert.equal(api.call('shift').expectedCash, 0);
});
