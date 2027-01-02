const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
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

  const pay = { orderId: order.id, discount: 20, discountReason: 'عميل دايم', payments: [{ method: 'كاش', amount: 100 }, { method: 'فيزا', amount: 105 }] };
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
  api.call('saveEmployee', { name: 'أحمد', job: 'باريستا بس', baseSalary: 5000 });
  const employeeId = api.call('payroll').employees[0].id;
  const pay = { employeeId, month: '2026-12', base: 5000, bonus: 500, deductions: 100, advance: 400, method: 'كاش' };
  api.call('paySalary', pay);
  assert.throws(() => api.call('paySalary', pay), /قبل كده/);
  api.call('payRent', { title: 'إيجار الكافيه', landlord: 'المالك', month: '2026-12', amount: 9000, method: 'كاش', fromDrawer: true });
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
  assert.deepEqual(day.expenses.map((e) => e.category), ['إيجار', 'غاز']); // ورق التقفيل فيه كل مصروفات اليوم
  assert.equal('cost' in day.totals, false);

  api.call('login', { name: 'مدير', pin: '1234' });
  const range = { from: '2000-01-01', to: '2100-01-01' };
  const sales = api.call('salesReport', range);
  assert.equal(sales.waiters.staff[0].items, 1);
  assert.equal(sales.cashiers.staff[0].name, 'كاشير');
  assert.equal(sales.closings[0].closed_by, 'كاشير');
});

test('owner picks what each role and user can open; HR sees staff only', () => {
  const { api } = setup();
  api.call('saveUser', { name: 'المالك', pin: '9999', role: 'owner' });
  api.call('saveUser', { name: 'شؤون', pin: '3333', role: 'hr' });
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

test('new recipe: Arabic and English names, ingredients with amounts, and a new ingredient by name', () => {
  const { api, db } = setup();
  const rows = [{ ingredientId: 1, qty: 150 }, { ingredientId: 'new', newName: 'صوص كراميل', unit: 'مل', unitCost: 0.5, qty: 20 }];
  assert.throws(() => api.call('createRecipe', { name: 'كراميل لاتيه', price: 120, rows }), /بالإنجليزي/);
  const id = api.call('createRecipe', { name: 'كراميل لاتيه', nameEn: 'Caramel Latte', category: 'قهوة', price: 120, rows });
  const product = db.prepare('SELECT * FROM products WHERE id=?').get(id);
  assert.equal(product.name_en, 'Caramel Latte');
  assert.equal(product.category, 'قهوة');
  const caramel = db.prepare("SELECT * FROM ingredients WHERE name='صوص كراميل'").get();
  assert.equal(caramel.unit, 'مل');
  assert.equal(caramel.unit_cost, 0.5);
  assert.deepEqual(db.prepare('SELECT ingredient_id, qty FROM recipes WHERE product_id=? ORDER BY ingredient_id').all(id).map((r) => [r.ingredient_id, r.qty]), [[1, 150], [caramel.id, 20]]);
  // نفس الاسم تاني مرفوض، والخامة الجديدة مبتتكررش
  assert.throws(() => api.call('createRecipe', { name: 'كراميل لاتيه', nameEn: 'X', price: 1, rows }), /بنفس الاسم/);
  assert.throws(() => api.call('createRecipe', { name: 'موكا', nameEn: 'Mocha', price: 1, rows: [{ ingredientId: 'new', newName: '', qty: 1 }] }), /الخامة الجديدة/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM products WHERE name='موكا'").get().n, 0);
  // الكاشير ميقدرش يعمل وصفات
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('createRecipe', { name: 'موكا', nameEn: 'Mocha', price: 1, rows }));
});

test('cashier pays salaries from the drawer: within what is owed at once, more needs accountant or owner approval', () => {
  const { api, db } = setup();
  api.call('saveUser', { name: 'المالك', pin: '9999', role: 'owner' });
  api.call('saveEmployee', { name: 'سارة', baseSalary: 3000 });
  const emp = db.prepare("SELECT id FROM employees WHERE name='سارة'").get().id;
  // اشتغلت 5 أيام: 3000/30 × (5 − يوم متعلق) = 400 ج متاح
  const month = new Date().toLocaleDateString('en-CA').slice(0, 7);
  for (let d = 1; d <= 5; d++) {
    db.prepare("INSERT INTO attendance (employee_id, day, shift, from_time, to_time, in_at, in_ms) VALUES (?,?,'صباحي','09:00','17:00',?,0)").run(emp, `${month}-0${d}`, `${month}-0${d} 09:00`);
  }
  api.call('login', { name: 'كاشير', pin: '5555' });
  const before = api.call('drawer').expectedCash;
  assert.equal(api.call('drawerSalaries').employees.find((e) => e.id === emp).available, 400);
  // في حدود المتاح: بتتصرف على طول وبتخرج من الدرج
  assert.deepEqual(api.call('drawerSalary', { employeeId: emp, amount: 150 }), { paid: true, available: 250 });
  assert.equal(api.call('drawer').expectedCash, before - 150);
  // أكتر من المتاح: طلب موافقة، والدرج ميتأثرش
  assert.deepEqual(api.call('drawerSalary', { employeeId: emp, amount: 600, note: 'ظرف طارئ' }), { pending: true, available: 250 });
  assert.equal(api.call('drawer').expectedCash, before - 150);
  assert.throws(() => api.call('drawerSalary', { employeeId: emp, amount: 700 }), /لسه مخلصش/);
  const req = api.call('drawerSalaries').requests[0];
  assert.equal(req.status, 'pending');
  assert.throws(() => api.call('payPayout', { id: req.id }), /مش متوافق/);
  assert.throws(() => api.call('decidePayout', { id: req.id, approve: true }), /مش مسموح/);
  // صاحب البيزنس بيوافق، والكاشير بيصرف
  api.call('login', { name: 'المالك', pin: '9999' });
  assert.ok(api.call('alerts').some((a) => a.text.includes('طلب صرف مرتب')));
  api.call('decidePayout', { id: req.id, approve: true });
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.ok(api.call('alerts').some((a) => a.text.includes('وافق على صرف 600')));
  api.call('payPayout', { id: req.id });
  assert.equal(api.call('drawer').expectedCash, before - 750);
  assert.equal(api.call('drawerSalaries').requests[0].status, 'paid');
  // كل اللي اتصرف بيتخصم من مرتبها آخر الشهر
  api.call('login', { name: 'مدير', pin: '1234' });
  assert.equal(api.call('payroll', { month }).summary.find((r) => r.id === emp).advance, 750);
  // المحاسب بيرفض بسبب
  api.call('login', { name: 'كاشير', pin: '5555' });
  api.call('drawerSalary', { employeeId: emp, amount: 100 });
  const second = api.call('drawerSalaries').requests.find((r) => r.status === 'pending');
  api.call('login', { name: 'مدير', pin: '1234' });
  assert.throws(() => api.call('decidePayout', { id: second.id, approve: false }), /سبب/);
  api.call('decidePayout', { id: second.id, approve: false, note: 'خد كتير الشهر ده' });
  assert.equal(api.call('payoutRequests').find((r) => r.id === second.id).status, 'rejected');
});

test('price rise: on/off with a reason and a time window, base price untouched; drink margins alert; batch delete undoes stock', () => {
  const { api, db } = setup();
  const milk = Number(db.prepare("INSERT INTO ingredients (name, unit, unit_cost, stock) VALUES ('بن','جرام',1,1000)").run().lastInsertRowid);
  const prod = Number(db.prepare("INSERT INTO products (name, name_en, category, price) VALUES ('قهوة تجربة','Test Coffee','قهوة',100)").run().lastInsertRowid);
  db.prepare('INSERT INTO recipes (product_id, ingredient_id, qty) VALUES (?,?,?)').run(prod, milk, 30);
  const shown = () => api.call('menu').products.find((p) => p.id === prod);
  assert.equal(shown().shown, 100);
  api.call('login', { name: 'مدير', pin: '1234' });
  assert.throws(() => api.call('saveRise', { percent: 0, active: true }), /نسبة/);
  api.call('saveRise', { percent: 10, reason: 'زحمة العيد', active: true });
  assert.equal(shown().shown, 110);
  assert.equal(shown().price, 100);
  assert.ok(api.call('menu').rise.since);
  // خارج وقت المدة: الأسعار الأصلية
  api.call('saveRise', { percent: 10, active: true, from: '2000-01-01T10:00', to: '2000-01-02T10:00' });
  assert.equal(shown().shown, 100);
  api.call('saveRise', { percent: 10, active: true, from: '2000-01-01T10:00', to: '2999-01-01T10:00' });
  assert.equal(shown().shown, 110);
  // إيقاف = رجوع للسعر الأصلي
  api.call('saveRise', { percent: 10, active: false });
  assert.equal(shown().shown, 100);
  assert.ok(api.call('pricingData').history.length >= 3);
  // المكسب: التكلفة 30 والسعر 100 = 70%
  let row = api.call('pricingData').rows.find((r) => r.id === prod);
  assert.deepEqual([row.cost, row.profit, row.margin, row.status], [30, 70, 70, 'تمام']);
  api.call('saveMinMargin', { value: 80 });
  assert.ok(api.call('alerts').some((a) => a.text.includes('أقل من 80%') && a.go?.[0] === 'recipes'));
  db.prepare('UPDATE ingredients SET unit_cost=5 WHERE id=?').run(milk);
  row = api.call('pricingData').rows.find((r) => r.id === prod);
  assert.equal(row.status, 'بالسالب');
  assert.ok(api.call('alerts').some((a) => a.text.includes('بخسارة')));
  // طبخة: تتمسح فترجع الخامات
  db.prepare('UPDATE ingredients SET unit_cost=1 WHERE id=?').run(milk);
  const prep = Number(db.prepare("INSERT INTO ingredients (name, unit, unit_cost, stock) VALUES ('صوص','جرام',0,0)").run().lastInsertRowid);
  api.call('savePrep', { id: prep, yieldQty: 100, unit: 'جرام', rows: [{ ingredientId: milk, qty: 50 }] });
  api.call('makeBatch', { id: prep, count: 2 });
  const stock = (id) => db.prepare('SELECT stock FROM ingredients WHERE id=?').get(id).stock;
  assert.deepEqual([stock(milk), stock(prep)], [900, 200]);
  const b = api.call('kitchenData').batches[0];
  api.call('deleteBatch', { id: b.id });
  assert.deepEqual([stock(milk), stock(prep)], [1000, 0]);
  assert.equal(api.call('kitchenData').batches.length, 0);
  // مسح خامة مستخدمة ممنوع، غير المستخدمة تتمسح وتتعدل
  assert.throws(() => api.call('deleteIngredient', { id: milk }), /وصفة/);
  api.call('renameIngredient', { id: prep, name: 'صوص جديد', unit: 'مل' });
});

test('amounts stop at 7 digits; staff allowance covers part of the bill and the rest is paid normally', () => {
  const { api, db } = setup();
  assert.throws(() => api.call('saveEmployee', { name: 'س', baseSalary: 10000000 }), /9,999,999/);
  api.call('saveEmployee', { name: 'علي', baseSalary: 3000, mealAllowance: 300 });
  const emp = db.prepare("SELECT id FROM employees WHERE name='علي'").get().id;
  const month = new Date().toLocaleDateString('en-CA').slice(0, 7);
  for (let d = 1; d <= 3; d++) db.prepare("INSERT INTO attendance (employee_id, day, shift, from_time, to_time, in_at, in_ms) VALUES (?,?,'صباحي','09:00','17:00',?,0)").run(emp, `${month}-0${d}`, `${month}-0${d} 09:00`);
  const prod = Number(db.prepare("INSERT INTO products (name, category, price) VALUES ('شاي','أخرى',50)").run().lastInsertRowid);
  api.call('login', { name: 'كاشير', pin: '5555' });
  api.call('openingCash', { amount: 0 });
  const order = (qty) => { const o = api.call('newOrder', { type: 'takeaway' }); const id = o.id ?? o.order?.id; api.call('addItem', { orderId: id, productId: prod }); for (let i = 1; i < qty; i++) api.call('addItem', { orderId: id, productId: prod }); return id; };
  assert.equal(api.call('staffAllowances')[0].remaining, 30);
  // الحساب 50 والرصيد 30: 30 ضيافة و 20 كاش
  const id = order(1);
  assert.throws(() => api.call('pay', { orderId: id, staffId: emp, payments: [] }), /المدفوع/);
  const paid = api.call('pay', { orderId: id, staffId: emp, payments: [{ method: 'كاش', amount: 20 }] });
  assert.deepEqual([paid.hospitality, paid.total, paid.staff_id], [30, 20, emp]);
  assert.equal(api.call('staffAllowances')[0].remaining, 0);
  assert.throws(() => api.call('pay', { orderId: order(1), staffId: emp, payments: [] }), /مفيش رصيد/);
});

test('service and tax on dine-in; hospitality waits for manager approval; supplier invoice edit; payment proof', () => {
  const { api, db } = setup();
  const prod = Number(db.prepare("INSERT INTO products (name, category, price) VALUES ('عصير','أخرى',100)").run().lastInsertRowid);
  api.call('login', { name: 'مدير', pin: '1234' });
  api.call('saveSettings', { serviceOn: '1', serviceRate: '12', taxOn: '1', taxRate: '14' });
  api.call('login', { name: 'كاشير', pin: '5555' });
  api.call('openingCash', { amount: 0 });
  const dine = api.call('newOrder', { type: 'صالة', tableNo: 3 });
  api.call('addItem', { orderId: dine.id, productId: prod });
  const open = api.call('order', { id: dine.id });
  // 100 + خدمة 12 + ضريبة 14% على 112 = 15.68
  assert.deepEqual([open.service, open.tax, open.due], [12, 15.68, 127.68]);
  assert.throws(() => api.call('pay', { orderId: dine.id, payments: [{ method: 'كاش', amount: 100 }] }), /المدفوع لازم يساوي 127.68/);
  const photo = 'data:image/jpeg;base64,/9j/4AAQ';
  const paid = api.call('pay', { orderId: dine.id, payments: [{ method: 'إنستاباي', amount: 127.68, photo }] });
  assert.deepEqual([paid.total, paid.service, paid.tax, paid.payments[0].photo], [127.68, 12, 15.68, 'photo.jpg']);
  // تيك أواي: من غير خدمة، بالضريبة بس
  const away = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: away.id, productId: prod });
  assert.deepEqual([api.call('order', { id: away.id }).service, api.call('order', { id: away.id }).tax], [0, 14]);
  // ضيافة الكاشير تستنى موافقة
  assert.throws(() => api.call('pay', { orderId: away.id, hospitality: true }), /من المدير/);
  assert.throws(() => api.call('requestHospitality', { orderId: away.id }), /سبب/);
  api.call('requestHospitality', { orderId: away.id, reason: 'ضيف مهم' });
  assert.equal(api.call('order', { id: away.id }).status, 'hosp');
  assert.ok(!api.call('openOrders').some((o) => o.id === away.id));
  assert.equal(api.call('drawer').heldTotal, 114);
  assert.throws(() => api.call('decideHospitality', { orderId: away.id, approve: true }), /مش مسموح/);
  api.call('login', { name: 'مدير', pin: '1234' });
  assert.ok(api.call('alerts').some((a) => a.key.startsWith('hosp-')));
  const done = api.call('decideHospitality', { orderId: away.id, approve: true });
  assert.deepEqual([done.status, done.hospitality, done.total], ['paid', 100, 0]);
  // مصروف من غير صورة: ممنوع لو الإعداد شغال
  db.prepare("DELETE FROM settings WHERE key='requirePhotos'").run();
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('addDrawerExpense', { category: 'غاز', amount: 50 }), /صورة/);
  api.call('addDrawerExpense', { category: 'غاز', amount: 50, photo });
  assert.equal(db.prepare("SELECT photo FROM expenses WHERE category='غاز'").get().photo, 'photo.jpg');
});

test('strong passwords (Arabic or English), owner entries, tax/service totals, held hospitality in the drawer', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  const api = createApi(db);
  assert.throws(() => api.call('setup', { name: 'محاسب', pin: '1234' }), /الباسورد لازم/);
  api.call('setup', { name: 'محاسب', pin: 'كلمة-سر#2026' });
  api.call('login', { name: 'محاسب', pin: 'كلمة-سر#2026' });
  assert.throws(() => api.call('saveUser', { name: 'كاشير', pin: 'abcdefgh', role: 'cashier' }), /رقم/);
  api.call('saveUser', { name: 'كاشير', pin: 'Strong#pass9', role: 'cashier' });
  const info = api.call('users').find((u) => u.name === 'كاشير');
  assert.deepEqual([info.pw_strength, info.pw_changed_by], ['قوي جداً', 'محاسب']);
  assert.ok(!JSON.stringify(info).includes('Strong#pass9'));
  api.call('saveSettings', { taxOn: '1', taxRate: '10' });
  api.call('login', { name: 'كاشير', pin: 'Strong#pass9' });
  api.call('openingCash', { amount: 100 });
  api.call('addOwnerEntry', { kind: 'مسحوبات شخصية', amount: 40, details: 'سحب شخصي', note: 'ملاحظة' });
  assert.throws(() => api.call('addOwnerEntry', { kind: 'ضيافة', amount: 10, details: '' }), /التفاصيل/);
  const d = api.call('drawer');
  assert.deepEqual([d.owner.length, d.expectedCash], [1, 60]);
  api.call('voidOwnerEntry', { id: d.owner[0].id });
  assert.equal(api.call('drawer').expectedCash, 100);
});

test('waste: errors charged by repetition, expiry lots, stock goes down, void restores it', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  const emp = Number(db.prepare("INSERT INTO employees (name, base_salary, hired_on) VALUES ('سامي', 3000, '2026-01-01')").run().lastInsertRowid);
  const ing = Number(db.prepare("INSERT INTO ingredients (name, unit, stock, unit_cost) VALUES ('لبن خاص','مل',1000,0.1)").run().lastInsertRowid);
  api.call('saveSettings', { wasteCharge: '1' });
  api.call('login', { name: 'كاشير', pin: '5555' });
  api.call('openingCash', { amount: 0 });
  assert.throws(() => api.call('addWaste', { kind: 'خطأ', ingredientId: ing, qty: 100, note: 'x' }), /الموظف/);
  const a = api.call('addWaste', { kind: 'خطأ', ingredientId: ing, qty: 100, employeeId: emp, note: 'وقع' });
  const b = api.call('addWaste', { kind: 'خطأ', ingredientId: ing, qty: 100, employeeId: emp, note: 'وقع' });
  const c = api.call('addWaste', { kind: 'خطأ', ingredientId: ing, qty: 100, employeeId: emp, note: 'وقع' });
  assert.deepEqual([a.charge, b.charge, c.charge], [0, 5, 10]);
  const pr = Number(db.prepare("INSERT INTO products (name, price) VALUES ('كابتشينو', 60)").run().lastInsertRowid);
  const p1 = api.call('addWaste', { kind: 'خطأ', productId: pr, qty: 2, employeeId: emp, note: 'وقع' });
  const p2 = api.call('addWaste', { kind: 'خطأ', productId: pr, qty: 1, employeeId: emp, note: 'وقع' });
  assert.deepEqual([p1.charge, p2.charge], [0, 30]);
  assert.throws(() => api.call('addWaste', { kind: 'خطأ', productId: pr, qty: 1, employeeId: emp }), /سبب/);
  const wo = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: wo.id, productId: pr });
  api.call('addItem', { orderId: wo.id, productId: pr });
  const wi = api.call('order', { id: wo.id }).items[0].id;
  assert.throws(() => api.call('wasteItem', { itemId: wi, employeeId: emp, note: 'x' }), /متبعتش/);
  api.call('sendKitchen', { orderId: wo.id });
  assert.throws(() => api.call('wasteItem', { itemId: wi, employeeId: emp }), /سبب/);
  const r1 = api.call('wasteItem', { itemId: wi, employeeId: emp, note: 'اتدلق', remake: true });
  assert.equal(r1.order.items[0].qty, 2);
  assert.throws(() => api.call('wasteItem', { itemId: wi, kind: 'صلاحية', note: 'x' }), /للخامات/);
  const r2 = api.call('wasteItem', { itemId: wi, kind: 'طبيعي', note: 'الكوباية اتكسرت', remake: false });
  assert.equal(r2.order.items[0].qty, 1);
  assert.equal(r2.charge, 0);
  api.call('wasteItem', { itemId: wi, employeeId: emp, note: 'وقع', remake: false });
  api.call('closeEmptyOrder', { orderId: wo.id });
  const t = api.call('newOrder', { type: 'تيك أواي' });
  api.call('closeEmptyOrder', { orderId: t.id });
  assert.equal(api.call('order', { id: t.id }).status, 'cancelled');
  const t2 = api.call('newOrder', { type: 'تيك أواي' });
  assert.equal(api.call('drawer').openOrders, 0);
  api.call('closeShift', { actualCash: 0, actualElectronic: 0 });
  assert.equal(api.call('order', { id: t2.id }).status, 'cancelled');
  assert.equal(db.prepare('SELECT stock FROM ingredients WHERE id=?').get(ing).stock, 700);
  api.call('login', { name: 'محاسب', pin: '1234' });
  const rep = api.call('wasteReport', { from: '2000-01-01', to: '2999-01-01' });
  assert.deepEqual([rep.rows.length, rep.charge, rep.byEmployee[0].count], [8, 165, 7]);
  assert.throws(() => api.call('deductWaste', { id: c.id, amount: 999999 }), /أكبر/);
  api.call('deductWaste', { id: c.id, amount: 5 });
  assert.equal(db.prepare('SELECT charge FROM waste WHERE id=?').get(c.id).charge, 5);
  assert.throws(() => api.call('deductWaste', { id: c.id }), /اتخصم/);
  api.call('voidWaste', { id: a.id });
  assert.equal(db.prepare('SELECT stock FROM ingredients WHERE id=?').get(ing).stock, 800);
  assert.throws(() => api.call('addWaste', { kind: 'صلاحية', ingredientId: ing, qty: 1, note: 'باظ' }), /الموظف/);
  api.call('addLot', { ingredientId: ing, qty: 50, expiresOn: '2020-01-01' });
  assert.ok(api.call('alerts').some((x) => x.key.startsWith('expiry-')));
  const lot = api.call('expiryLots').lots[0];
  api.call('expireLot', { id: lot.id });
  assert.equal(db.prepare('SELECT stock FROM ingredients WHERE id=?').get(ing).stock, 750);
  assert.equal(api.call('expiryLots').lots.length, 0);
});

test('receipt photo from the phone through a QR slot; wallet payments need a photo and show for review', () => {
  const { db, api } = setup();
  const { token } = api.call('photoSlot');
  assert.equal(api.call('slotPhoto', { token }).photo, null);
  assert.throws(() => api.public.uploadSlot({ token: 'x', photo: 'data:image/jpeg;base64,AAAA' }), /انتهى/);
  assert.throws(() => api.public.uploadSlot({ token, photo: 'not a photo' }), /مش صالحة/);
  api.public.uploadSlot({ token, photo: 'data:image/jpeg;base64,AAAA' });
  assert.equal(api.call('slotPhoto', { token }).photo, 'data:image/jpeg;base64,AAAA');
  assert.throws(() => api.call('slotPhoto', { token }), /انتهى/); // الكود بيتقفل بعد ما الصورة تتاخد

  db.prepare("UPDATE settings SET value='1' WHERE key='requirePhotos'").run();
  const o = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: o.id, productId: 1 });
  assert.throws(() => api.call('pay', { orderId: o.id, payments: [{ method: 'إنستاباي', amount: 100 }] }), /صورة/);
  api.call('pay', { orderId: o.id, payments: [{ method: 'إنستاباي', amount: 100, photo: 'data:image/jpeg;base64,AAAA' }] });
  const day = api.call('order', { id: o.id }).paid_at.slice(0, 10);
  const w = api.call('walletPayments', { from: day, to: day });
  assert.deepEqual([w.length, w[0].method, w[0].amount, !!w[0].photo], [1, 'إنستاباي', 100, true]);
});

test('programmer account: every permission, including permissions and settings', () => {
  const { api } = setup();
  api.call('saveUser', { name: 'مبرمج', pin: '9999', role: 'programmer' });
  api.call('login', { name: 'مبرمج', pin: '9999' });
  const me = api.call('status').user;
  assert.equal(me.role, 'programmer');
  for (const h of ['permissions', 'saveSettings', 'report', 'payroll', 'cashierOps', 'saveHrPolicy', 'applyCount']) assert.ok(api.has(h));
  api.call('permissions');
  api.call('saveSettings', { serviceOn: '1', serviceRate: '10' });
  api.call('saveHrPolicy', { jobs: ['باريستا بس', 'ويتر بس'] });
  assert.deepEqual(api.call('hrPolicy').jobs, ['باريستا بس', 'ويتر بس']);
  api.call('report', { from: '2026-01-01', to: '2030-01-01' });
  api.call('savePermissions', { roles: { cashier: ['pos'] } });
  assert.ok(me.features.includes('settings') && me.features.includes('reports'));
});

test('account tree: 4 branches tied to the income statement; accounts added, renamed, moved, merged and deleted in-app', () => {
  const { db, api } = setup();
  const o = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: o.id, productId: 1 });
  api.call('pay', { orderId: o.id, payments: [{ method: 'كاش', amount: api.call('order', { id: o.id }).due }] });
  api.call('addExpense', { category: 'كهرباء', amount: 300, method: 'كاش' });
  api.call('addExpense', { category: 'إنترنت وتليفون', amount: 200, method: 'كاش' });
  const day = db.prepare('SELECT business_date d FROM shifts').get().d;
  const range = { from: day, to: day };
  let t = api.call('accountTree', range);
  assert.deepEqual(t.branches.map((b) => b.name), ['الإيرادات', 'تكلفة المبيعات', 'مصروفات ثابتة', 'مصروفات متغيرة']);
  assert.equal(t.check, 0);
  assert.equal(t.profit, api.call('report', range).profit);
  const branch = (k) => t.branches.find((b) => b.key === k);
  assert.equal(branch('fixed').total, 200);
  assert.equal(branch('variable').total, 300);
  assert.equal(api.call('accountEntries', { key: 'exp:كهرباء', ...range }).rows.length, 1);
  assert.equal(api.call('accountEntries', { key: 'rev:تيك أواي', ...range }).rows.length, 1);
  // نقل الكهرباء للثابت، وتغيير اسمها: القيود القديمة بتمشي معاها
  api.call('saveAccount', { oldName: 'كهرباء', name: 'كهرباء الكافيه', kind: 'ثابت' });
  t = api.call('accountTree', range);
  assert.equal(branch('fixed').total, 500);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM expenses WHERE category='كهرباء الكافيه' AND kind='ثابت'").get().c, 1);
  api.call('saveAccount', { name: 'مرافق', kind: 'ثابت' });
  assert.throws(() => api.call('saveAccount', { name: 'مرافق', kind: 'متغير' }), /موجود/);
  assert.throws(() => api.call('saveAccount', { oldName: 'مرتبات', name: 'رواتب', kind: 'ثابت' }), /المرتبات/);
  assert.throws(() => api.call('deleteAccount', { name: 'كهرباء الكافيه' }), /عليه قيود/);
  assert.equal(api.call('mergeAccount', { from: 'كهرباء الكافيه', into: 'مرافق' }).moved, 1);
  api.call('mergeAccount', { from: 'إنترنت وتليفون', into: 'مرافق' });
  t = api.call('accountTree', range);
  assert.deepEqual(branch('fixed').accounts.filter((a) => a.balance).map((a) => [a.name, a.balance]), [['مرافق', 500]]);
  assert.equal(t.check, 0);
  api.call('deleteAccount', { name: 'غاز' });
  assert.ok(!api.call('accountTree', range).branches.some((b) => b.accounts.some((a) => a.name === 'غاز')));
});

test('fixed assets: depreciation over the chosen years, scrap value, deducted from profit every month and shown in the account tree', () => {
  const { api } = setup();
  const month = new Date().toLocaleDateString('en-CA').slice(0, 7);
  const days = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const full = { from: `${month}-01`, to: `${month}-${String(days).padStart(2, '0')}` };
  const before = api.call('report', full).profit;
  api.call('saveAsset', { name: 'ماكينة إسبريسو', category: 'معدات', boughtOn: `${month}-01`, cost: 12000, lifeYears: 1 });
  assert.equal(api.call('report', full).depreciation, 1000);
  assert.equal(api.call('report', full).profit, Math.round((before - 1000) * 100) / 100);
  const oneDay = api.call('report', { from: `${month}-01`, to: `${month}-01` }).depreciation;
  assert.equal(oneDay, Math.round((1000 / days) * 100) / 100);
  // خردة 2400 على سنتين: (12000 − 2400) ÷ 24 = 400 في الشهر
  const [a] = api.call('assets');
  assert.equal(a.totalMonths, 12);
  api.call('saveAsset', { id: a.id, name: a.name, boughtOn: a.bought_on, cost: 12000, lifeYears: 2, salvage: 2400 });
  assert.equal(api.call('assets')[0].monthly, 400);
  assert.equal(api.call('report', full).depreciation, 400);
  // قبل الشراء مفيش إهلاك، وبعد ما المدة تخلص مفيش
  const prev = new Date(`${month}-01T00:00:00`); prev.setMonth(prev.getMonth() - 1);
  const pm = prev.toLocaleDateString('en-CA').slice(0, 7);
  assert.equal(api.call('report', { from: `${pm}-01`, to: `${pm}-28` }).depreciation, 0);
  const later = new Date(`${month}-01T00:00:00`); later.setMonth(later.getMonth() + 30);
  const lm = later.toLocaleDateString('en-CA').slice(0, 7);
  assert.equal(api.call('report', { from: `${lm}-01`, to: `${lm}-28` }).depreciation, 0);
  const tree = api.call('accountTree', full);
  assert.equal(tree.check, 0);
  assert.equal(tree.branches.find((b) => b.key === 'fixed').accounts.find((x) => x.key === 'dep:assets').balance, 400);
  assert.throws(() => api.call('saveAsset', { name: 'x', boughtOn: `${month}-01`, cost: 100, lifeYears: 1, salvage: 100 }), /الخردة/);
  assert.throws(() => api.call('saveAsset', { name: 'x', boughtOn: `${month}-01`, cost: 100, lifeYears: 60 }), /50 سنة/);
});

test('asset report: the approved example (espresso machine, furniture, fridge sold) gives the same numbers', () => {
  const { api, db } = setup();
  api.call('saveAsset', { name: 'ماكينة إسبريسو', boughtOn: '2025-01-01', cost: 120000, lifeYears: 5 });
  api.call('saveAsset', { name: 'فرش وديكور', boughtOn: '2026-06-01', cost: 24000, lifeYears: 3 });
  api.call('saveAsset', { name: 'تلاجة', boughtOn: '2024-01-01', cost: 30000, lifeYears: 4 });
  const fridge = db.prepare("SELECT id FROM assets WHERE name='تلاجة'").get().id;
  const sold = api.call('disposeAsset', { id: fridge, on: '2026-12-10', value: 12000 });
  assert.deepEqual(sold, { gain: 4500, bookValue: 7500 });
  const r = api.call('assetReport', { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual({ ...r.totals }, { count: 2, cost: 144000, accumulated: 52666.67, bookValue: 91333.33, monthlyNow: 3291.67, period: 36166.67, bought: 24000, sold: 12000, gain: 4500 });
  assert.deepEqual(r.months.map((m) => m.depreciation), [2625, 2625, 2625, 2625, 2625, 3291.67, 3291.67, 3291.67, 3291.67, 3291.67, 3291.67, 3291.67]);
  const byName = Object.fromEntries(r.list.map((a) => [a.name, a]));
  assert.equal(byName['ماكينة إسبريسو'].months, 24);
  assert.equal(byName['ماكينة إسبريسو'].bookValue, 72000);
  assert.equal(byName['فرش وديكور'].months, 7);
  assert.equal(byName['تلاجة'].status, 'اتباع');
  assert.equal(byName['تلاجة'].months, 36);
  // يناير 2027: التلاجة خرجت، فالقسط 2,666.67
  assert.equal(api.call('assetReport', { from: '2027-01-01', to: '2027-01-31' }).totals.monthlyNow, 2666.67);
  // ربح البيع بيدخل صافي ربح ديسمبر، والإهلاك بيتخصم
  const dec = api.call('report', { from: '2026-12-01', to: '2026-12-31' });
  assert.equal(dec.assetGain, 4500);
  assert.equal(dec.depreciation, 3291.67);
  assert.equal(dec.profit, Math.round((dec.net - dec.cost - dec.expenses - 3291.67 + 4500) * 100) / 100);
  assert.equal(api.call('accountTree', { from: '2026-12-01', to: '2026-12-31' }).check, 0);
  // تخريد من غير فلوس: القيمة الدفترية كلها خسارة. وإلغاء البيع بيرجّع الإهلاك
  assert.deepEqual(api.call('disposeAsset', { id: fridge, on: '2026-12-10', value: 0 }), { gain: -7500, bookValue: 7500 });
  assert.throws(() => api.call('disposeAsset', { id: fridge, on: '2023-01-01', value: 1 }), /قبل تاريخ الشراء/);
  api.call('undisposeAsset', { id: fridge });
  assert.equal(api.call('assetReport', { from: '2027-01-01', to: '2027-01-31' }).totals.monthlyNow, 3291.67);
});

test('discount by percentage of the bill, reason required and kept on the invoice', () => {
  const { api } = setup();
  const o = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: o.id, productId: 1 });
  api.call('addItem', { orderId: o.id, productId: 1 });
  assert.throws(() => api.call('pay', { orderId: o.id, discountPct: 15, payments: [{ method: 'كاش', amount: 170 }] }), /سبب الخصم/);
  assert.throws(() => api.call('pay', { orderId: o.id, discountPct: 120, discountReason: 'x', payments: [{ method: 'كاش', amount: 0 }] }), /100%/);
  api.call('pay', { orderId: o.id, discountPct: 15, discountReason: 'اعتذار عن تأخير', payments: [{ method: 'كاش', amount: 170 }] });
  const paid = api.call('order', { id: o.id });
  assert.deepEqual([paid.discount, paid.discount_pct, paid.discount_reason, paid.total], [30, 15, 'اعتذار عن تأخير', 170]);
});

test('waste says what is missing: no item picked, or no employees registered yet', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'آيس تي', 50)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  assert.throws(() => api.call('addWaste', { kind: 'طبيعي', qty: 1, note: 'وقع' }), { userMessage: 'اختار الصنف من القايمة الأول' });
  assert.throws(() => api.call('addWaste', { kind: 'خطأ', productId: 1, qty: 1, note: 'وقع' }), (e) => /مفيش موظفين متسجلين/.test(e.userMessage));
  assert.ok(api.call('addWaste', { kind: 'طبيعي', productId: 1, qty: 1, note: 'وقع' }).id);
});

test('discount saved on the order before printing: bill and payment are the same amount, and a change after printing is visible', () => {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('saveSettings', { taxOn: '1', taxRate: '14' });
  const { id } = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: id, productId: 1 });
  assert.throws(() => api.call('setOrderDiscount', { orderId: id, discountPct: 10 }), (e) => /سبب الخصم/.test(e.userMessage));
  assert.throws(() => api.call('setOrderDiscount', { orderId: id, discount: 101, reason: 'x' }), (e) => /أكبر من الأصناف/.test(e.userMessage));
  assert.equal(api.call('setOrderDiscount', { orderId: id, discountPct: 10, reason: 'عميل دايم' }).due, 102.6);
  api.call('markBilled', { orderId: id });
  assert.equal(api.call('order', { id }).billed_total, 102.6);
  // صنف زيادة بعد الطباعة: النسبة بتتحسب من جديد والمطبوع بيفضل معروف
  api.call('login', { name: 'كاشير', pin: '5555' });
  api.call('addItem', { orderId: id, productId: 1 });
  const now = api.call('order', { id });
  assert.deepEqual([now.discount, now.due, now.billed_total], [20, 205.2, 102.6]);
  // الكاشير من غير صلاحية خصم بيحاسب على الخصم المتسجل بس
  assert.throws(() => api.call('setOrderDiscount', { orderId: id, discountPct: 50, reason: 'x' }), (e) => /مش مسموح/.test(e.userMessage));
  assert.throws(() => api.call('pay', { orderId: id, discountPct: 50, discountReason: 'x', payments: [{ method: 'كاش', amount: 114 }] }), (e) => /المدير/.test(e.userMessage));
  const paid = api.call('pay', { orderId: id, payments: [{ method: 'كاش', amount: 205.2 }] });
  assert.deepEqual([paid.total, paid.discount, paid.discount_pct, paid.discount_reason], [205.2, 20, 10, 'عميل دايم']);
});

test('account tree: ingredients account equals its entries to the piastre', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'أ', 10), (2, 'ب', 10); INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'خامة', 'جرام', 0.004, 100); INSERT INTO recipes (product_id, ingredient_id, qty) VALUES (1, 1, 1), (2, 1, 1)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  const { id } = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: id, productId: 1 });
  api.call('addItem', { orderId: id, productId: 2 });
  const paid = api.call('pay', { orderId: id, payments: [{ method: 'كاش', amount: 20 }] });
  assert.equal(paid.cost, paid.items.reduce((s, i) => s + i.cost, 0));
});

test('customer bill in English: same amounts, English names, Arabic stays the default', () => {
  const receipts = require('../electron/receipts');
  const order = { id: 7, type: 'صالة', table_no: 4, waiter: 'منى', created_at: '2026-12-25', status: 'open', subtotal: 100, discount: 10, discount_pct: 10, service: 0, tax: 12.6, due: 102.6, items: [{ name: 'لاتيه', qty: 1, price: 100, options: 'لبن شوفان، ستيفيا' }] };
  const settings = { taxOn: '1', taxRate: '14', footer: 'نورتونا' };
  const en = receipts.customer(order, settings, { 'لاتيه': 'Latte', 'لبن شوفان': 'Oat milk', 'ستيفيا': 'Stevia' });
  for (const text of ['dir="ltr"', 'Latte', 'Oat milk, Stevia', 'Table 4', 'Discount 10%', 'Tax 14%', '102.60 EGP', 'Thank you']) assert.ok(en.includes(text), text);
  assert.equal(en.replace('منى', '').match(/[\u0621-\u064A]/), null);
  const ar = receipts.customer(order, settings);
  for (const text of ['dir="rtl"', 'لاتيه', '102.60 ج', 'نورتونا']) assert.ok(ar.includes(text), text);
});

test('bill language follows the language the guest opened the table menu with', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveSettings', { guestOrders: '1' });
  const key = (t) => api.call('tableKeys').find((x) => x.table === t).key;
  const see = (table, lang) => api.public.guestMenu({ table, key: key(table), lang });
  const langOf = (id) => api.call('order', { id }).lang;
  see(1, 'en'); // فتح المنيو والويتر هو اللي كتب الأوردر
  const one = api.call('newOrder', { type: 'صالة', tableNo: 1 }).id;
  assert.equal(langOf(one), 'en');
  see(1, 'ar'); // غيّر اللغة والأوردر مفتوح
  assert.equal(langOf(one), 'ar');
  assert.equal(langOf(api.call('newOrder', { type: 'صالة', tableNo: 2 }).id), null); // محدش فتح المنيو
  const { order } = api.public.guestOrder({ table: 3, key: key(3), lang: 'en', items: [{ productId: 1, qty: 1 }] });
  assert.equal(order.lang ?? langOf(order.id), 'en');
  see(3, undefined);
  assert.equal(langOf(order.id), 'en');
});

test('closing a feature stops it for everyone, keeps the granted permissions, and opens again', () => {
  const { api, db } = setup();
  api.call('saveUser', { name: 'المالك', pin: '9999', role: 'owner' });
  api.call('login', { name: 'المالك', pin: '9999' });
  const groups = api.call('permissions').groups;
  // كل ميزة في مجموعة واحدة بالظبط
  assert.deepEqual(groups.flatMap((g) => g.features).sort(), api.call('permissions').features.map((f) => f.id).sort());
  const before = api.call('permissions').roles;
  api.call('savePermissions', { roles: {}, users: {}, closed: ['suppliers', 'purchases', 'discount', 'attendance', 'guest_orders', 'pos', 'settings', 'nope'], hidden: ['reports/المنتجات', 'settings/المستخدمين', 7] });
  const p = api.call('permissions');
  assert.deepEqual(p.closed.sort(), ['attendance', 'discount', 'guest_orders', 'purchases', 'suppliers']); // البيع والإعدادات مبيتقفلوش
  assert.deepEqual(p.hidden, ['reports/المنتجات']);
  assert.deepEqual(p.roles, before);
  const me = api.call('status').user;
  assert.ok(!me.features.includes('suppliers') && me.closed.includes('suppliers') && !api.can('suppliers'));
  assert.throws(() => api.call('suppliers'), /مقفولة من السيستم/);
  assert.throws(() => api.public.punch({}), /الحضور مقفول/);
  assert.doesNotThrow(() => api.call('alerts'));
  assert.ok(api.call('accountTree', { from: '2020-01-01', to: '2030-01-01' }));
  assert.match(db.prepare("SELECT details FROM audit_log WHERE action='تعديل الصلاحيات' ORDER BY id DESC").get().details, /قفل: .*الموردين/);
  // حفظ الصلاحيات من غير المقفول ميفتحوش
  api.call('savePermissions', { roles: {}, users: {} });
  assert.equal(api.call('permissions').closed.length, 5);
  api.call('savePermissions', { roles: {}, users: {}, closed: [], hidden: [] });
  assert.ok(api.call('suppliers'));
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('savePermissions', { closed: ['reports'] }));
});

test('price rise per category: each has its own percent and replaces the whole-menu one; an old saved rise still works', () => {
  const { api, db } = setup();
  const add = (name, category) => Number(db.prepare('INSERT INTO products (name, category, price) VALUES (?,?,100)').run(name, category).lastInsertRowid);
  const [waffle, shake, tea] = [add('وافل تجربة', 'وافل ت'), add('شيك تجربة', 'شيك ت'), add('شاي تجربة', 'شاي ت')];
  const prices = () => { const m = api.call('menu').products; return [waffle, shake, tea].map((id) => m.find((p) => p.id === id).shown); };
  api.call('login', { name: 'مدير', pin: '1234' });
  // المحفوظ من نسخة قديمة: رفع واحد من غير قسم
  db.prepare("INSERT INTO settings VALUES ('priceRise',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify({ percent: 5, active: true, from: '', to: '', since: '2026-01-01' }));
  assert.deepEqual(prices(), [105, 105, 105]);
  api.call('saveRise', { percent: 5, active: false });
  api.call('saveRise', { category: 'وافل ت', percent: 10, active: true });
  api.call('saveRise', { category: 'شيك ت', percent: 15, active: true });
  assert.deepEqual(prices(), [110, 115, 100]);
  api.call('saveRise', { percent: 20, active: true });
  assert.deepEqual(prices(), [110, 115, 120]);
  assert.equal(api.call('pricingData').rows.find((r) => r.id === waffle).price, 110);
  // الأوردر بياخد نفس سعر المنيو
  const order = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: order.id, productId: shake });
  assert.equal(db.prepare('SELECT price FROM order_items WHERE order_id=?').get(order.id).price, 115);
  // إيقاف قسم بيرجعه لنسبة المنيو كله، وانتهاء مدته كمان
  api.call('saveRise', { category: 'وافل ت', percent: 10, active: false });
  api.call('saveRise', { category: 'شيك ت', percent: 15, active: true, from: '2000-01-01T10:00', to: '2000-01-02T10:00' });
  assert.deepEqual(prices(), [120, 120, 120]);
  assert.deepEqual(api.call('pricingData').rises.filter((r) => r.active).map((r) => [r.category, r.live]).sort(), [['', true], ['شيك ت', false]]);
  assert.throws(() => api.call('saveRise', { category: 'مش موجود', percent: 10, active: true }), /القسم/);
});

test('one ingredient for many recipes: adds, never doubles, keeps or replaces what is there, and can be taken out again', () => {
  const { api, db } = setup();
  const add = (name) => Number(db.prepare("INSERT INTO products (name, category, price) VALUES (?,'قسم ت',50)").run(name).lastInsertRowid);
  const ids = [add('أ ت'), add('ب ت'), add('ج ت')];
  const cup = Number(db.prepare("INSERT INTO ingredients (name, unit, unit_cost) VALUES ('كوباية ت','قطعة',2)").run().lastInsertRowid);
  db.prepare('INSERT INTO recipes VALUES (?,?,?)').run(ids[0], cup, 5);
  const qty = () => ids.map((id) => db.prepare('SELECT qty FROM recipes WHERE product_id=? AND ingredient_id=?').all(id, cup).map((r) => r.qty));
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('addToRecipes', { ingredientId: cup, qty: 1, productIds: ids }), /مش مسموح/);
  api.call('login', { name: 'مدير', pin: '1234' });
  assert.deepEqual(api.call('addToRecipes', { ingredientId: cup, qty: 1, productIds: [...ids, ids[1]] }), { added: 2, changed: 0, kept: 1, removed: 0 });
  assert.deepEqual(qty(), [[5], [1], [1]]);
  assert.equal(api.call('addToRecipes', { ingredientId: cup, qty: 2, productIds: ids, existing: 'replace' }).changed, 3);
  assert.deepEqual(qty(), [[2], [2], [2]]);
  assert.throws(() => api.call('addToRecipes', { ingredientId: cup, qty: 0, productIds: ids, existing: 'replace' }));
  assert.throws(() => api.call('addToRecipes', { ingredientId: cup, qty: 1, productIds: [] }), /منتج واحد/);
  assert.throws(() => api.call('addToRecipes', { ingredientId: cup, qty: 9, productIds: [ids[0], 99999], existing: 'replace' }), /مش موجود/);
  assert.deepEqual(qty(), [[2], [2], [2]]); // الغلط مبيغيرش حاجة
  assert.equal(api.call('addToRecipes', { ingredientId: cup, productIds: ids.slice(0, 2), existing: 'remove' }).removed, 2);
  assert.deepEqual(qty(), [[], [], [2]]);
  api.call('addToRecipes', { ingredientId: 'new', newName: 'شاليموه ت', unit: 'قطعة', unitCost: 1, qty: 1, productIds: ids });
  assert.equal(db.prepare("SELECT COUNT(*) c FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE i.name='شاليموه ت'").get().c, 3);
});

test('the owner creates an account with any name and only the permissions it needs', () => {
  const { api } = setup();
  api.call('saveUser', { name: 'المالك', pin: '9999', role: 'owner' });
  assert.throws(() => api.call('saveAccess', { name: 'x', pin: '1234', features: ['pos'], fresh: true }), /العملية/);
  api.call('login', { name: 'المالك', pin: '9999' });
  const name = 'القائم بالأعمال';
  assert.throws(() => api.call('saveAccess', { name, pin: '1234', features: ['remote'], fresh: true }), /صلاحية واحدة/);
  assert.throws(() => api.call('saveAccess', { name: 'المالك', pin: '1234', features: ['pos'] }), /كل الصلاحيات/);
  // الدفع محتاج شاشة البيع، فبتتفتح معاه
  api.call('saveAccess', { name, pin: '1234', features: ['pay', 'purchases', 'settings'], fresh: true });
  assert.throws(() => api.call('saveAccess', { name, pin: '1234', features: ['pos'], fresh: true }), /بنفس الاسم/);
  const owner = api.call('users').find((u) => u.name === 'المالك');
  const me = api.call('login', { name, pin: '1234' });
  assert.deepEqual([...me.features].sort(), ['pay', 'pos', 'purchases', 'settings']);
  assert.ok(api.call('openOrders'));
  assert.ok(api.call('purchaseLists'));
  api.call('settings'); api.call('alerts');
  assert.throws(() => api.call('report', { from: '2020-01-01', to: '2030-01-01' }), /مش مسموح/);
  assert.throws(() => api.call('permissions'), /العملية/);
  assert.throws(() => api.call('saveAccess', { name, features: ['reports'] }), /العملية/);
  // معاه الإعدادات، بس ميقدرش ياخد حساب المالك أو يعمل حساب أقوى منه
  assert.throws(() => api.call('saveUser', { name: 'المالك', pin: '1111', role: 'owner' }), /محدش يغيّره/);
  assert.throws(() => api.call('disableUser', { id: owner.id }), /محدش يغيّره/);
  assert.throws(() => api.call('saveUser', { name: 'تاني', pin: '1111', role: 'accountant' }), /أكتر من صلاحياتك/);
  api.call('saveUser', { name: 'ويتر', pin: '1111', role: 'waiter' });
  api.call('login', { name: 'المالك', pin: '9999' });
  api.call('saveAccess', { name, features: ['reports'] });
  api.call('login', { name, pin: '1234' });
  assert.ok(api.call('report', { from: '2020-01-01', to: '2030-01-01' }));
  assert.throws(() => api.call('newOrder', { type: 'تيك أواي' }), /البيع/);
  api.call('login', { name: 'المالك', pin: '9999' });
  api.call('saveAccess', { name, pin: '5678', features: ['reports'] });
  assert.throws(() => api.call('login', { name, pin: '1234' }), /الباسورد غلط/);
  api.call('login', { name: 'المالك', pin: '9999' });
  api.call('disableUser', { id: api.call('permissions').users.find((u) => u.name === name).id });
  assert.throws(() => api.call('login', { name, pin: '5678' }), /الباسورد غلط/);
});
