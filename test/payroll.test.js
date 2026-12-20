const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

test('advances, bonuses, deductions, raises and shift hours feed the salary', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveEmployee', { name: 'أحمد', baseSalary: 5000 });
  const month = '2030-01'; // شهر لسه مجاش، فمفيش غياب
  const add = (kind, amount) => api.call('addAdjustment', { employeeId: 1, month, kind, amount, method: 'كاش' });
  // السلفة على قد الأيام اللي اشتغلها ناقص يوم متعلق: 5000 ÷ 30 × (7 − 1) = 1000
  assert.throws(() => add('سلفة', 100), /أقصى سلفة/);
  const open = db.prepare("INSERT INTO attendance (employee_id, day, shift, from_time, to_time, in_at, in_ms) VALUES (1, ?, 'صباحي', '09:00', '17:00', 'x', 0)");
  for (let d = 2; d <= 8; d++) open.run(`${month}-0${d}`);
  assert.throws(() => add('سلفة', 1001), /أقصى سلفة/);
  add('سلفة', 1000);
  assert.throws(() => add('سلفة', 1), /أقصى سلفة/); add('مكافأة', 300); add('خصم', 100); add('زيادة', 500);
  db.prepare("INSERT INTO attendance (employee_id, day, shift, from_time, to_time, in_at, in_ms, out_at, out_ms) VALUES (1, ?, 'صباحي', '09:00', '17:00', 'x', 0, 'y', ?)").run(`${month}-01`, 8.5 * 3600000);
  let row = api.call('payroll', { month }).summary[0];
  assert.deepEqual([row.base, row.net, row.shifts, row.minutes], [5500, 4700, 1, 510]);
  api.call('paySalary', { employeeId: 1, month, method: 'كاش' });
  assert.equal(api.call('payroll', { month }).salaries[0].net, 4700);
  assert.equal(db.prepare('SELECT SUM(amount) AS t FROM expenses WHERE voided=0').get().t, 5700);
  assert.throws(() => add('سلفة', 1), /اتصرف/);
  assert.throws(() => api.call('voidAdjustment', { id: 1 }), /الأول/);
});

test('absence beyond four paid days is deducted at salary ÷ 30', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveEmployee', { name: 'أحمد', baseSalary: 3000 });
  api.call('saveEmployee', { name: 'من غير تسجيل', baseSalary: 3000 });
  const punch = db.prepare("INSERT INTO attendance (employee_id, day, shift, from_time, to_time, in_at, in_ms) VALUES (1, ?, 'صباحي', '09:00', '17:00', 'x', 0)");
  for (let d = 1; d <= 20; d++) punch.run(`2020-03-${String(d).padStart(2, '0')}`);
  const [a, b] = ['أحمد', 'من غير تسجيل'].map((n) => api.call('payroll', { month: '2020-03' }).summary.find((r) => r.name === n));
  assert.deepEqual([a.absent, a.absenceCut, a.net], [11, 700, 2300]);
  assert.equal(b.net, 3000);
  api.call('paySalary', { employeeId: 1, month: '2020-03', method: 'كاش' });
  const paid = api.call('payroll', { month: '2020-03' }).salaries[0];
  assert.deepEqual([paid.net, paid.deductions], [2300, 700]);
  assert.match(paid.note, /غياب 11/);
});

test('cashier purchase adds stock, raises an odd-price alert and can be undone', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'لبن', 'مل', 0.05, 100)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('logout');
  api.call('login', { name: 'كاشير', pin: '5555' });
  api.call('addDrawerExpense', { isPurchase: true, ingredientId: 1, qty: 1000, amount: 500 });
  const stock = () => db.prepare('SELECT stock, unit_cost FROM ingredients').get();
  assert.deepEqual([stock().stock, stock().unit_cost], [1100, 0.05]);
  assert.ok(api.call('alerts').some((a) => a.key.startsWith('price-')));
  api.call('voidDrawerExpense', { id: 1 });
  assert.equal(stock().stock, 100);
});

test('bill shows no payment lines and money in is logged per order', () => {
  const receipts = require('../electron/receipts');
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'شاي', 40)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  const order = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: order.id, productId: 1 });
  api.call('markBilled', { orderId: order.id });
  assert.match(receipts.customer(api.call('order', { id: order.id }), {}), /40\.00 ج/);
  api.call('pay', { orderId: order.id, payments: [{ method: 'فيزا', amount: 40 }] });
  assert.doesNotMatch(receipts.customer(api.call('order', { id: order.id }), {}), /فيزا/);
  const [r] = api.call('drawer').receipts;
  assert.deepEqual([r.id, r.method, r.amount, r.by], [order.id, 'فيزا', 40, 'محاسب']);
  assert.match(receipts.daySlip(api.call('dayReport', { shiftId: api.call('drawer').id }), {}), /فيزا/);
});
