// يوم كامل في الكافيه: 11 موظف، 600 أوردر (300 صالة و300 تيك أواي)، ضيافات، هالك، مشتريات من 10 موردين،
// مصروفات، سلفة ومكافأة، عجز في الدرج، جرد آخر اليوم. كل رقم بيتحسب هنا لوحده ويتقارن باللي البرنامج طلعه
const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi, localDate } = require('../electron/api');

const money = (n) => Math.round(n * 100) / 100;
const PHOTO = 'data:image/jpeg;base64,AAAA';
const addDays = (n) => { const d = new Date(`${localDate()}T12:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };

test('a full day: 600 orders, two shifts, suppliers, waste, payroll, stock count — every equation checks out', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  // المنيو: 4 مشروبات بوصفاتها
  const ING = { coffee: 1, milk: 2, tea: 3, sugar: 4 };
  const cost = { 1: 0.8, 2: 0.05, 3: 2, 4: 0.03 };
  const stock = { 1: 20000, 2: 100000, 3: 2000, 4: 20000 };
  db.exec(`INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1,'بن','جم',0.8,20000),(2,'لبن','مل',0.05,100000),(3,'شاي فتلة','فتلة',2,2000),(4,'سكر','جم',0.03,20000);
    INSERT INTO products (id, name, price) VALUES (1,'اسبريسو',50),(2,'لاتيه',80),(3,'كابتشينو',75),(4,'شاي',30);
    INSERT INTO recipes VALUES (1,1,18),(2,1,18),(2,2,200),(3,1,18),(3,2,150),(4,3,1),(4,4,10);`);
  const RECIPE = { 1: [[1, 18]], 2: [[1, 18], [2, 200]], 3: [[1, 18], [2, 150]], 4: [[3, 1], [4, 10]] };
  const PRICE = { 1: 50, 2: 80, 3: 75, 4: 30 };
  const costOf = (p) => RECIPE[p].reduce((s, [i, q]) => s + q * cost[i], 0);
  const use = (p, n) => { for (const [i, q] of RECIPE[p]) stock[i] -= q * n; };

  const api = createApi(db);
  const as = (name, pin) => api.call('login', { name, pin });
  api.call('setup', { name: 'المحاسب', pin: 'acc1' });
  as('المحاسب', 'acc1');
  api.call('saveSettings', { serviceOn: '1', serviceRate: '12', taxOn: '1', taxRate: '14', wasteCharge: '1' });
  api.call('saveUser', { name: 'جورج', pin: 'own1', role: 'owner' });
  api.call('saveUser', { name: 'أحمد', pin: 'man1', role: 'manager' });
  api.call('saveUser', { name: 'يوسف', pin: 'cas1', role: 'cashier' });
  api.call('saveUser', { name: 'سارة', pin: 'cas2', role: 'cashier' });

  // تصنيف الموظفين
  const jobs = api.call('hrPolicy').jobs;
  assert.deepEqual(jobs, ['مدير وباريستا', 'باريستا بس', 'ويتر وباريستا', 'ويتر بس', 'محاسب', 'صاحب الكافيه']);
  const STAFF = [['أحمد', 'مدير وباريستا', 8000], ['محمود', 'باريستا بس', 5000], ['كريم', 'باريستا بس', 5000], ['سارة', 'ويتر وباريستا', 4500],
    ['علي', 'ويتر بس', 4000], ['حسن', 'ويتر بس', 4000], ['منى', 'ويتر بس', 4000], ['يوسف', 'ويتر وباريستا', 4500], ['هاني', 'محاسب', 7000],
    ['جورج', 'صاحب الكافيه', 0], ['مريم', 'باريستا بس', 5000]];
  assert.throws(() => api.call('saveEmployee', { name: 'غلط', job: 'سواق', baseSalary: 1 }), /اختار الوظيفة/);
  STAFF.forEach(([name, job, salary], i) => api.call('saveEmployee', { name, job, baseSalary: salary, pin: `11${String(i).padStart(2, '0')}` }));
  const emp = Object.fromEntries(db.prepare('SELECT id, name FROM employees').all().map((e) => [e.name, e.id]));
  assert.equal(Object.keys(emp).length, 11);

  // الأيام اللي فاتت من الشهر كلهم حضروا (علشان الغياب ميأثرش على المرتبات)، والنهارده الـ11 بيسجلوا دخول مع بعض الصبح
  const today = localDate();
  const prior = db.prepare("INSERT INTO attendance (employee_id, day, shift, from_time, to_time, in_at, in_ms, out_at, out_ms) VALUES (?, ?, 'صباحي', '09:00', '17:00', ?, 0, ?, 28800000)");
  for (let d = 1; d < Number(today.slice(8)); d++) {
    const day = `${today.slice(0, 8)}${String(d).padStart(2, '0')}`;
    for (const id of Object.values(emp)) prior.run(id, day, `${day} 09:00:00`, `${day} 17:00:00`);
  }
  STAFF.forEach(([name], i) => assert.equal(api.public.punch({ id: emp[name], pin: `11${String(i).padStart(2, '0')}`, photo: PHOTO, action: 'in' }).action, 'تسجيل دخول'));
  assert.throws(() => api.public.punch({ id: emp['علي'], pin: '1104', photo: PHOTO, action: 'in' }), /مسجل دخول/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM attendance WHERE day=?').get(today).n, 11);

  as('أحمد', 'man1');
  for (const w of ['علي', 'حسن', 'منى', 'سارة', 'يوسف']) api.call('saveWaiter', { name: w });
  as('المحاسب', 'acc1');
  const suppliers = Array.from({ length: 10 }, (_, i) => `مورد ${i + 1}`);
  for (const s of suppliers) api.call('saveSupplier', { name: s });
  const supplierId = Object.fromEntries(db.prepare('SELECT id, name FROM suppliers').all().map((s) => [s.name, s.id]));

  // الحسابات المستقلة
  const expect = { orders: 0, gross: 0, hospitality: 0, net: 0, service: 0, tax: 0, cost: 0, byMethod: {}, waste: 0 };
  const shiftCash = { sales: 0, spent: 0, owner: 0, electronic: 0 };
  const resetShift = () => Object.assign(shiftCash, { sales: 0, spent: 0, owner: 0, electronic: 0 });
  let g = 0;
  const wasteSeen = {};
  const wasteCharges = {};
  const WASTERS = ['أحمد', 'محمود', 'كريم'];
  let wasteCount = 0;

  const totalsOf = (order) => {
    const sub = order.items.reduce((s, i) => s + i.price * i.qty, 0);
    const service = order.type === 'صالة' ? money(sub * 0.12) : 0;
    const tax = money((sub + service) * 0.14);
    return { sub: money(sub), service, tax, total: money(sub + service + tax) };
  };
  const payOrder = (orderId) => {
    const order = api.call('order', { id: orderId });
    const t = totalsOf(order);
    g += 1;
    const payments = g % 5 === 0 ? [{ method: 'كاش', amount: money(t.total / 2) }, { method: 'فيزا', amount: money(t.total - money(t.total / 2)) }]
      : g % 2 === 0 ? [{ method: 'كاش', amount: t.total }] : [{ method: 'إنستاباي', amount: t.total }];
    const paid = api.call('pay', { orderId, payments });
    assert.equal(paid.total, t.total, `أوردر ${orderId}`);
    assert.equal(paid.service, t.service);
    assert.equal(paid.tax, t.tax);
    expect.orders += 1; expect.gross += t.sub; expect.net += t.sub; expect.service += t.service; expect.tax += t.tax;
    for (const i of order.items) { expect.cost += costOf(i.product_id) * i.qty; use(i.product_id, i.qty); }
    for (const p of payments) {
      expect.byMethod[p.method] = money((expect.byMethod[p.method] || 0) + p.amount);
      if (p.method === 'كاش') shiftCash.sales += p.amount; else shiftCash.electronic += p.amount;
    }
  };
  const hospPaid = (order) => {
    const sub = money(order.items.reduce((s, i) => s + i.price * i.qty, 0));
    expect.orders += 1; expect.gross += sub; expect.hospitality += sub;
    for (const i of order.items) { expect.cost += costOf(i.product_id) * i.qty; use(i.product_id, i.qty); }
  };
  // هالك من الأوردر: الباريستا عمل المشروب غلط
  const wasteFrom = (orderId) => {
    const order = api.call('order', { id: orderId });
    const item = order.items[0];
    const who = WASTERS[wasteCount % 3];
    const remake = wasteCount % 4 !== 0;
    const key = `${who}|${item.product_id}`;
    const nth = (wasteSeen[key] = (wasteSeen[key] || 0) + 1);
    const pct = nth === 1 ? 0 : nth === 2 ? 50 : 100;
    const r = api.call('wasteItem', { itemId: item.id, qty: 1, employeeId: emp[who], note: 'المشروب اتعمل غلط', remake });
    assert.equal(r.charge, money(PRICE[item.product_id] * pct / 100), `هالك ${who} مرة ${nth}`);
    wasteCharges[who] = money((wasteCharges[who] || 0) + r.charge);
    expect.waste += costOf(item.product_id);
    use(item.product_id, 1);
    wasteCount += 1;
  };

  const runShift = (cashier, pin, hosp) => {
    as(cashier, pin);
    api.call('openingCash', { amount: 1000 });
    // 150 صالة: الترابيزات العشرين بتتملي دفعة ورا دفعة
    for (let n = 0, batch = 0; n < 150; batch++) {
      const open = [];
      for (let t = 1; t <= 20 && n < 150; t++, n++) {
        const o = api.call('newOrder', { type: 'صالة', tableNo: t, waiter: ['علي', 'حسن', 'منى', 'سارة', 'يوسف'][t % 5] });
        const isWaste = n % 15 === 3;
        api.call('addItem', { orderId: o.id, productId: (n % 4) + 1 });
        if (isWaste) api.call('addItem', { orderId: o.id, productId: (n % 4) + 1 });
        else if (n % 3 === 0) api.call('addItem', { orderId: o.id, productId: 2 });
        api.call('sendKitchen', { orderId: o.id });
        open.push({ id: o.id, n, isWaste });
      }
      if (batch === 0) {
        // الصالة كلها مليانة
        assert.equal(api.call('openOrders').filter((o) => o.table_no).length, 20);
        assert.equal(api.call('newOrder', { type: 'صالة', tableNo: 7, waiter: 'علي' }).id, open[6].id);
        assert.throws(() => api.call('newOrder', { type: 'صالة', tableNo: 21, waiter: 'علي' }), /الترابيزة/);
      }
      for (const o of open) {
        if (o.isWaste) wasteFrom(o.id);
        const h = hosp[o.n];
        if (!h) { payOrder(o.id); continue; }
        api.call('requestHospitality', { orderId: o.id, reason: `ضيوف ${o.n}` });
        assert.throws(() => api.call('decideHospitality', { orderId: o.id, approve: true }), /مش مسموح|المدير/);
        if (h === 'pending') continue;
        as('أحمد', 'man1');
        if (h === 'approve') hospPaid(api.call('decideHospitality', { orderId: o.id, approve: true }));
        else api.call('decideHospitality', { orderId: o.id, approve: false, note: 'مش ضيافة' });
        as(cashier, pin);
        if (h === 'reject') payOrder(o.id);
      }
    }
    // 150 تيك أواي
    for (let n = 0; n < 150; n++) {
      const o = api.call('newOrder', { type: 'تيك أواي' });
      api.call('addItem', { orderId: o.id, productId: ((n + 1) % 4) + 1 });
      if (n % 2 === 0) api.call('addItem', { orderId: o.id, productId: 4 });
      api.call('sendKitchen', { orderId: o.id });
      payOrder(o.id);
    }
  };

  // ===== الوردية الأولى (يوسف): الدرج مكنش مظبوط =====
  resetShift();
  runShift('يوسف', 'cas1', { 5: 'approve', 25: 'approve', 45: 'approve', 65: 'reject', 85: 'pending' });
  // فواتير المياه والكهرباء من الدرج
  api.call('addDrawerExpense', { category: 'مياه', amount: 350, note: 'فاتورة الشهر' });
  api.call('addDrawerExpense', { category: 'كهرباء', amount: 1200, note: 'فاتورة الشهر' });
  shiftCash.spent += 1550;
  // مشتريات من 10 موردين: 3 دفعنا النص والباقي آجل على أسبوعين و3 و4
  const credit = {};
  let purchasedCash = 0;
  suppliers.forEach((s, i) => {
    const ing = i === 3 ? 1 : (i % 4) + 1;
    const qty = { 1: 5000, 2: 20000, 3: 500, 4: 5000 }[ing];
    const unit = i === 3 ? 0.9 : cost[ing]; // المورد الرابع غلّى البن
    const total = money(qty * unit);
    const half = i < 3 ? money(total / 2) : 0;
    const dueOn = addDays([14, 21, 28][i % 3]);
    const r = api.call('addPurchase', { supplierId: supplierId[s], lines: [{ ingredientId: ing, qty, total }], invoiceTotal: total, payments: half ? { كاش: half } : {}, dueOn });
    assert.equal(r.credit, money(total - half));
    if (i === 3) assert.equal(r.changed, 1);
    credit[s] = { total, paid: half, due: dueOn };
    purchasedCash += half;
    stock[ing] += qty;
  });
  shiftCash.spent += purchasedCash;
  // سلفة لمحمود من الدرج
  const day = Number(today.slice(8));
  const limit = money((5000 / 30) * (day - 1));
  const advance = Math.min(500, Math.floor(limit));
  if (advance > 0) {
    assert.equal(api.call('drawerSalary', { employeeId: emp['محمود'], amount: advance, note: 'سلفة' }).paid, true);
    shiftCash.spent += advance;
  }
  // صاحب الكافيه سحب من الدرج
  api.call('addOwnerEntry', { kind: 'مسحوبات شخصية', amount: 200, details: 'سحب شخصي' });
  shiftCash.owner += 200;
  const shift1 = api.call('drawer');
  const expected1 = money(1000 + shiftCash.sales - shiftCash.spent - shiftCash.owner);
  assert.equal(shift1.expectedCash, expected1);
  assert.equal(shift1.expectedElectronic, money(shiftCash.electronic));
  assert.equal(shift1.held.length, 1);
  const closed1 = api.call('closeShift', { actualCash: money(expected1 - 75), actualElectronic: shift1.expectedElectronic });
  assert.equal(money(closed1.actual_cash - closed1.expected_cash), -75);
  assert.ok(closed1.heldTotal > 0, 'الضيافة المعلقة باينة في التقفيل');

  // ===== الوردية التانية (سارة): الدرج مظبوط =====
  resetShift();
  as('أحمد', 'man1');
  const pendingOrder = api.call('hospitalityRequests')[0];
  hospPaid(api.call('decideHospitality', { orderId: pendingOrder.id, approve: true }));
  runShift('سارة', 'cas2', { 10: 'approve' });
  const shift2 = api.call('drawer');
  assert.equal(shift2.expectedCash, money(1000 + shiftCash.sales));
  assert.equal(shift2.held.length, 0);
  const closed2 = api.call('closeShift', { actualCash: shift2.expectedCash, actualElectronic: shift2.expectedElectronic });
  assert.equal(closed2.actual_cash, closed2.expected_cash);
  assert.equal(wasteCount, 20);

  // الكاشير مش بيشوف المراجعة ولا التقارير
  assert.throws(() => api.call('cashierOps', {}), /مش مسموح/);
  assert.throws(() => api.call('report', { from: today, to: today }), /مش مسموح/);

  // ===== المحاسب بيراجع =====
  as('المحاسب', 'acc1');
  const ops = api.call('cashierOps', { from: today, to: today });
  const actions = new Set(ops.map((o) => o.action));
  for (const a of ['مصروف من الدرج', 'فاتورة مشتريات', 'هالك من الأوردر', 'طلب ضيافة', 'خاص بصاحب الكافيه', 'تقفيل اليوم', 'عهدة أول الوردية']) assert.ok(actions.has(a), `مراجعة: ${a}`);
  if (advance) assert.ok(actions.has('سلفة'));
  assert.ok(!actions.has('دفع') && !actions.has('دخول'), 'البيع العادي مش محتاج مراجعة');
  assert.ok(api.call('alerts').some((a) => a.key.startsWith('ops-')));
  api.call('reviewOps', { ids: ops.map((o) => o.id) });
  assert.equal(api.call('cashierOps', { from: today, to: today }).length, 0);
  assert.ok(!api.call('alerts').some((a) => a.key.startsWith('ops-')));

  // سعر البن الجديد بيستنى اعتماد المحاسب
  const line = db.prepare("SELECT id FROM purchase_lines WHERE review='pending'").get();
  assert.ok(line);
  api.call('reviewPriceLine', { lineId: line.id, approve: true, note: 'اتأكدنا من المورد' });
  cost[1] = 0.9;

  // عجز الدرج على يوسف، ومكافأة لكريم، وخصم جزء من هالك أحمد
  const month = today.slice(0, 7);
  api.call('addAdjustment', { employeeId: emp['يوسف'], month, kind: 'خصم', amount: 75, note: 'عجز في الدرج' });
  api.call('addAdjustment', { employeeId: emp['كريم'], month, kind: 'مكافأة', amount: 400, method: 'كاش', note: 'شغل كويس' });
  const ahmedWaste = api.call('wasteReport', { from: today, to: today, kind: 'خطأ' }).rows.find((w) => w.employee_name === 'أحمد' && w.charge > 0);
  api.call('deductWaste', { id: ahmedWaste.id, amount: 10 });

  // ===== المخزن قبل الجرد = البداية + المشتريات − المبيعات − الهالك =====
  const sys = Object.fromEntries(db.prepare('SELECT id, stock FROM ingredients').all().map((r) => [r.id, r.stock]));
  for (const id of [1, 2, 3, 4]) assert.ok(Math.abs(sys[id] - stock[id]) < 1e-6, `رصيد خامة ${id}: ${sys[id]} بدل ${stock[id]}`);

  // ===== الجرد آخر اليوم: الرصيد الفعلي هو اللي بنشيله، والعجز على الباريستا =====
  const count = api.call('applyCount', { rows: [{ id: 1, actual: sys[1] - 500 }, { id: 2, actual: sys[2] - 1000 }] });
  const shortage = money(500 * 0.9 + 1000 * 0.05);
  assert.equal(count.shortage, shortage);
  const baristas = ['أحمد', 'محمود', 'كريم', 'سارة', 'يوسف', 'مريم'];
  assert.deepEqual(count.charges.map((c) => c.name), baristas);
  const share = Math.floor((shortage / 6) * 100) / 100;
  assert.equal(money(count.charges.reduce((s, c) => s + c.amount, 0)), shortage);
  assert.equal(count.charges[0].amount, share);
  assert.equal(db.prepare('SELECT stock FROM ingredients WHERE id=1').get().stock, sys[1] - 500);

  // ===== التقرير =====
  const r = api.call('report', { from: today, to: today });
  assert.equal(r.orders, 600);
  assert.equal(r.gross, money(expect.gross));
  assert.equal(r.hospitality, money(expect.hospitality));
  assert.equal(r.discount, 0);
  assert.equal(r.net, money(expect.net));
  assert.equal(r.service, money(expect.service));
  assert.equal(r.tax, money(expect.tax));
  assert.ok(Math.abs(r.cost - expect.cost) < 0.05, `التكلفة ${r.cost} بدل ${expect.cost}`);
  assert.equal(r.expenses, money(1550 + advance));
  assert.equal(r.purchases, money(purchasedCash));
  assert.equal(r.waste, money(expect.waste));
  assert.equal(r.countDiff, -shortage);
  assert.equal(r.profit, money(r.net - r.cost - r.expenses - r.waste + r.countDiff));
  assert.equal(r.cashDiff, -75);
  assert.equal(r.electronicDiff, 0);
  for (const m of r.byMethod) assert.equal(m.amount, expect.byMethod[m.method], m.method);
  const owed = money(Object.values(credit).reduce((s, c) => s + c.total - c.paid, 0));
  assert.equal(r.owed, owed);
  const ts = api.call('taxService', { from: today, to: today });
  assert.deepEqual([ts.service, ts.tax], [r.service, r.tax]);

  // الموردين: الرصيد = الآجل، وميعاد السداد بعد أسبوعين و3 و4
  const sup = api.call('suppliers', {}).suppliers;
  for (const s of suppliers) {
    const row = sup.find((x) => x.name === s);
    assert.equal(row.balance, money(credit[s].total - credit[s].paid), s);
    assert.equal(row.nextDue, credit[s].due, s);
  }

  // الهالك: 20 أوردر، والتحميل زاد مع التكرار
  const wr = api.call('wasteReport', { from: today, to: today, kind: 'خطأ' });
  assert.equal(wr.rows.length, 20);
  for (const who of WASTERS) assert.equal(wr.byEmployee.find((e) => e.name === who).charge, money(wasteCharges[who] - (who === 'أحمد' ? ahmedWaste.charge - 10 : 0)), who);

  // ===== المرتبات =====
  const pay = Object.fromEntries(api.call('payroll', { month }).summary.map((s) => [s.name, s]));
  const shareOf = (name) => count.charges.find((c) => c.name === name)?.amount || 0;
  for (const [name, , salary] of STAFF) {
    const p = pay[name];
    const cuts = money(shareOf(name) + (name === 'يوسف' ? 75 : 0) + (name === 'أحمد' ? 10 : 0));
    const bonus = name === 'كريم' ? 400 : 0;
    const adv = name === 'محمود' ? advance : 0;
    assert.equal(p.absenceCut, 0, name);
    assert.equal(p.otherCuts, cuts, name);
    assert.equal(p.net, money(salary + bonus - cuts - adv), name);
  }
  // صرف مرتب يوسف بالخصومات اللي فيها كسور، والمصروف بيساوي الصافي
  api.call('paySalary', { employeeId: emp['يوسف'], month, method: 'كاش', fromDrawer: false });
  const paidSalary = api.call('payroll', { month }).salaries.find((x) => x.name === 'يوسف');
  assert.equal(paidSalary.net, pay['يوسف'].net);
  assert.equal(api.call('report', { from: today, to: today }).expenses, money(1550 + advance + pay['يوسف'].net));
});
