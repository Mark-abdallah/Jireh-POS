const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  db.exec(`INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100);
    INSERT INTO ingredients (id, name, unit_cost, stock, sweetener_dose) VALUES
      (1, 'لبن كامل الدسم', 0.05, 1000, 0), (2, 'لبن لوز', 0.12, 1000, 0), (3, 'سكر بني', 0.1, 100, 5), (4, 'ستيفيا', 2, 10, 1);
    INSERT INTO recipes VALUES (1, 1, 200), (1, 3, 10);`);
  const api = createApi(db);
  api.call('setup', { name: 'مدير', pin: '1234' });
  api.call('login', { name: 'مدير', pin: '1234' });
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  const stock = (id) => db.prepare('SELECT stock FROM ingredients WHERE id=?').get(id).stock;
  return { db, api, stock };
}

test('dine-in order: kitchen, payment, stock, close and report', () => {
  const { api, stock } = setup();
  const order = api.call('newOrder', { type: 'صالة', tableNo: 3 });
  assert.equal(api.call('newOrder', { type: 'صالة', tableNo: 3 }).id, order.id);
  api.call('addItem', { orderId: order.id, productId: 1 });
  assert.equal(api.call('sendKitchen', { orderId: order.id }).items.length, 1);
  // الإضافة بعد المطبخ بتتبعت لوحدها
  api.call('addItem', { orderId: order.id, productId: 1, milkId: 2, sweetenerId: 4 });
  assert.equal(api.call('sendKitchen', { orderId: order.id }).items.length, 1);

  const pay = { orderId: order.id, discount: 20, payments: [{ method: 'كاش', amount: 100 }, { method: 'فيزا', amount: 105 }] };
  assert.throws(() => api.call('pay', { ...pay, payments: [] }), /المدفوع/);
  const paid = api.call('pay', pay);
  assert.equal(paid.total, 205); // اللاتيه باللوز والستيفيا بقى 125
  assert.equal(paid.cost, 11 + 28); // (200×0.05 + 10×0.1) + (200×0.12 + 2×2)
  assert.deepEqual([stock(1), stock(2), stock(3), stock(4)], [800, 800, 90, 8]);

  api.call('addExpense', { category: 'غاز', amount: 30, method: 'كاش' });
  api.call('openingCash', { amount: 500 });
  const closed = api.call('closeShift', { actualCash: 560, actualElectronic: 105 });
  assert.equal(closed.expected_cash, 570);
  assert.equal(closed.expected_electronic, 105);

  const day = closed.business_date;
  const r = api.call('report', { from: day, to: day });
  assert.equal(r.net, 205);
  assert.equal(r.profit, 205 - 39 - 30);
  assert.equal(r.cashDiff, -10);
});

test('cashier cannot see reports or void sent items; manager cancel restores stock', () => {
  const { api, stock } = setup();
  const order = api.call('newOrder', { type: 'تيك أواي' });
  const withItem = api.call('addItem', { orderId: order.id, productId: 1 });
  api.call('sendKitchen', { orderId: order.id });
  api.call('logout');
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('report', { from: '2026-01-01', to: '2030-01-01' }), /مش مسموح/);
  assert.throws(() => api.call('setQty', { itemId: withItem.items[0].id, qty: 0 }), /المدير/);
  assert.throws(() => api.call('pay', { orderId: order.id, hospitality: true }), /المدير/);
  api.call('logout');
  api.call('login', { name: 'مدير', pin: '1234' });
  api.call('pay', { orderId: order.id, hospitality: true });
  assert.equal(stock(1), 800);
  api.call('cancelOrder', { orderId: order.id, reason: 'غلط' });
  assert.equal(stock(1), 1000);
});

test('purchase adds stock and voiding it removes it', () => {
  const { api, stock } = setup();
  api.call('addExpense', { isPurchase: true, ingredientId: 1, qty: 1000, amount: 60, method: 'كاش' });
  assert.equal(stock(1), 2000);
  const id = api.call('expenseLists').rows[0].id;
  api.call('voidExpense', { id });
  assert.equal(stock(1), 1000);
});

test('books and assets: daily, monthly, spend analysis and depreciation', () => {
  const { api } = setup();
  const order = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: order.id, productId: 1 });
  api.call('pay', { orderId: order.id, payments: [{ method: 'كاش', amount: 100 }] });
  api.call('addExpense', { category: 'إيجار', amount: 40, method: 'كاش' });
  const today = api.call('shift').business_date;
  api.call('saveAsset', { name: 'ماكينة', boughtOn: today, cost: 1200, lifeYears: 1 });
  api.call('closeShift', { actualCash: 60, actualElectronic: 0 });

  const b = api.call('books', { from: today, to: today });
  assert.equal(b.daily[0].units, 1);
  assert.equal(b.daily[0].cash, 100);
  assert.equal(b.daily[0].profit, 100 - 11 - 40);
  assert.equal(b.monthly[0].depreciation, 100);
  assert.equal(b.monthly[0].afterDepreciation, 49 - 100);
  assert.deepEqual(b.spend.map((s) => [s.name, s.total]), [['إيجار', 40]]);
  assert.equal(b.products[0].sold, 1);
  assert.equal(b.stock.find((i) => i.id === 1).consumed, 200);
  assert.equal(b.sales.length, 1);
});

test('roles: cashier sells only, manager sees sales and cancels, accountant owns money', () => {
  const { api } = setup();
  api.call('saveUser', { name: 'سوبر', pin: '7777', role: 'manager' });
  assert.throws(() => api.call('saveUser', { name: 'مدير', pin: '1234', role: 'manager' }), /محاسب/);
  const range = { from: '2000-01-01', to: '2100-01-01' };
  const money = ['report', 'books', 'expenseLists', 'shift', 'addExpense', 'payroll', 'kitchenData', 'audit', 'stock', 'users'];

  api.call('login', { name: 'كاشير', pin: '5555' });
  for (const name of [...money, 'salesReport']) assert.throws(() => api.call(name, range), /مش مسموح/, name);
  const order = api.call('newOrder', { type: 'تيك أواي' });
  assert.equal('cost' in order, false);
  api.call('addItem', { orderId: order.id, productId: 1 });
  assert.throws(() => api.call('pay', { orderId: order.id, hospitality: true }), /المدير/);
  assert.throws(() => api.call('pay', { orderId: order.id, discount: 10, payments: [{ method: 'كاش', amount: 90 }] }), /المدير/);
  api.call('pay', { orderId: order.id, payments: [{ method: 'كاش', amount: 100 }] });
  assert.equal(api.call('recentOrders').length, 1);

  api.call('login', { name: 'سوبر', pin: '7777' });
  for (const name of money) assert.throws(() => api.call(name, range), /مش مسموح/, name);
  const sales = api.call('salesReport', range);
  assert.equal(sales.net, 100);
  for (const key of ['cost', 'profit', 'expenses', 'expenseRows']) assert.equal(key in sales, false, key);
  api.call('cancelOrder', { orderId: order.id, reason: 'غلط' });
});

test('payroll and rent become expenses once; safe payments stay out of the drawer', () => {
  const { api } = setup();
  api.call('saveEmployee', { name: 'أحمد', job: 'باريستا', baseSalary: 5000 });
  const employeeId = api.call('payroll').employees[0].id;
  const pay = { employeeId, month: '2026-12', base: 5000, bonus: 500, deductions: 100, advance: 400, method: 'كاش' };
  api.call('paySalary', pay);
  assert.throws(() => api.call('paySalary', pay), /قبل كده/);
  api.call('payRent', { title: 'إيجار المحل', landlord: 'المالك', month: '2026-12', amount: 9000, method: 'كاش', fromDrawer: true });
  const data = api.call('payroll');
  assert.equal(data.salaries[0].net, 5000);
  assert.equal(data.rents[0].amount, 9000);
  const shift = api.call('shift');
  assert.equal(shift.expectedCash, -9000); // المرتب من الخزنة مش من الدرج
});

test('preparation recipe sets unit cost and a batch moves stock', () => {
  const { api, db, stock } = setup();
  const id = api.call('addIngredient', { name: 'صوص', unit: 'جرام' });
  api.call('savePrep', { id, yieldQty: 100, rows: [{ ingredientId: 3, qty: 50 }] });
  assert.equal(db.prepare('SELECT unit_cost FROM ingredients WHERE id=?').get(id).unit_cost, 0.05);
  api.call('makeBatch', { id, count: 2 });
  assert.equal(stock(id), 200);
  assert.equal(stock(3), 0);
  api.call('saveRecipe', { productId: 1, rows: [{ ingredientId: id, qty: 20 }] });
  assert.equal(api.call('books', { from: '2000-01-01', to: '2100-01-01' }).products[0].unitCost, 1);
});

test('cashier drawer: own expenses, counted close, waiters ranking and A4 data', () => {
  const { api } = setup();
  api.call('saveWaiter', { name: 'مينا' });
  api.call('addExpense', { category: 'إيجار', amount: 30, method: 'كاش' }); // من الإدارة
  api.call('saveSettings', { tableCount: 3 });
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('newOrder', { type: 'صالة', tableNo: 4 }), /الترابيزة/);
  assert.throws(() => api.call('newOrder', { type: 'صالة', tableNo: 1 }), /الويتر/);
  const order = api.call('newOrder', { type: 'صالة', tableNo: 1, waiter: 'مينا' });
  api.call('addItem', { orderId: order.id, productId: 1 });
  api.call('pay', { orderId: order.id, payments: [{ method: 'كاش', amount: 100 }] });

  api.call('openingCash', { amount: 500 });
  assert.throws(() => api.call('openingCash', { amount: 900 }), /المحاسب/);
  assert.throws(() => api.call('addDrawerExpense', { category: 'مرتبات', amount: 5 }), /البند/);
  api.call('addDrawerExpense', { category: 'غاز', amount: 20 });
  const drawer = api.call('drawer');
  assert.deepEqual(drawer.expenses.map((e) => e.category), ['غاز']);
  assert.equal(drawer.otherSpent, 30);
  assert.equal(drawer.expectedCash, 550);

  const closed = api.call('closeShift', { count: { 200: 2, 100: 1, 50: 1 }, actualElectronic: 0 });
  assert.equal(closed.actual_cash, 550);
  const day = api.call('dayReport', { shiftId: closed.id });
  assert.deepEqual(day.waiters.map((w) => [w.name, w.sales]), [['مينا', 100]]);
  assert.deepEqual(day.expenses.map((e) => e.category), ['غاز']);
  assert.equal('cost' in day.totals, false);

  api.call('login', { name: 'مدير', pin: '1234' });
  const range = { from: '2000-01-01', to: '2100-01-01' };
  const sales = api.call('salesReport', range);
  assert.equal(sales.waiters.staff[0].items, 1);
  assert.equal(sales.cashiers.staff[0].name, 'كاشير');
  assert.equal(sales.closings[0].closed_by, 'كاشير');
});

test('first setup makes the business owner and saves the shop name', () => {
  const api = createApi(openDb(':memory:'));
  assert.throws(() => api.call('setup', { name: 'صاحب المحل', pin: '1234', shopName: '  ' }), /اسم المحل/);
  api.call('setup', { name: 'صاحب المحل', pin: '1234', shopName: 'كافيه النيل' });
  assert.equal(api.call('status').users[0].role, 'owner');
  assert.equal(api.public.brand().name, 'كافيه النيل');
  api.call('login', { name: 'صاحب المحل', pin: '1234' });
  assert.throws(() => api.call('saveSettings', { logo: 'javascript:alert(1)' }), /صورة/);
  api.call('saveSettings', { logo: 'data:image/png;base64,iVBORw0KGgo=' });
  assert.ok(api.call('status').brand.logo.startsWith('data:image/png'));
});

test('setup takes the logo and colors; colors must be plain hex', () => {
  const api = createApi(openDb(':memory:'));
  assert.throws(() => api.call('setup', { name: 'م', pin: '1234', shopName: 'ك', theme: { brand: 'red;}body{x' } }), /الألوان/);
  api.call('setup', { name: 'م', pin: '1234', shopName: 'ك', logo: 'data:image/png;base64,iVBORw0KGgo=', theme: { brand: '#336699' } });
  assert.deepEqual(api.call('status').brand.theme, { brand: '#336699' });
  api.call('login', { name: 'م', pin: '1234' });
  api.call('saveSettings', { theme: { brand: '#112233', side: '#000000' } });
  assert.deepEqual(api.public.brand().theme, { brand: '#112233', side: '#000000' });
  api.call('saveSettings', { theme: null });
  assert.equal(api.public.brand().theme, null);
});

test('owner picks what each role and user can open; HR sees staff only', () => {
  const { api } = setup();
  api.call('saveUser', { name: 'المالك', pin: '9999', role: 'owner' });
  api.call('saveUser', { name: 'شؤون', pin: '3333', role: 'hr' });
  api.call('saveUser', { name: 'محاسب', pin: '5555', role: 'accountant' });
  api.call('login', { name: 'محاسب', pin: '5555' });
  assert.throws(() => api.call('permissions'), /للمحاسب|مش مسموح|العملية/);
  api.call('login', { name: 'شؤون', pin: '3333' });
  assert.ok(api.call('payroll'));
  assert.throws(() => api.call('report', { from: '2020-01-01', to: '2030-01-01' }), /مش مسموح/);
  assert.throws(() => api.call('addAdjustment', {}), /مش مسموح/);
  api.call('login', { name: 'المالك', pin: '9999' });
  assert.equal(api.call('status').user.features.length, api.call('permissions').features.length);
  // الكاشير يفتح له التقارير، والكاشير "كاشير" بالذات يتقفل عليه البيع
  api.call('savePermissions', { roles: { cashier: ['pos', 'pay', 'reports'] }, users: { 'كاشير': ['reports'] } });
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.ok(api.call('report', { from: '2020-01-01', to: '2030-01-01' }));
  assert.throws(() => api.call('newOrder', { type: 'تيك أواي' }), /البيع/);
});
