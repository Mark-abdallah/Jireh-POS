const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const { createServer } = require('../electron/server');

test('tablet and phones: every account logs in with its own role, kitchen printed by the server', async (t) => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveUser', { name: 'مينا', pin: '2222', role: 'waiter' });
  const printed = [];
  const papers = [];
  const server = createServer({ api, dist: __dirname, printKitchen: async (order, items) => printed.push([order.waiter, items.length]), printTicket: async (o, items, kind) => papers.push(kind), printPaper: async (name, args) => papers.push(args.kind || name) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  let token = '';
  const call = async (name, args) => (await fetch(`${base}/api`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: token }, body: JSON.stringify({ name, args }) })).json();

  assert.deepEqual((await call('status')).data.users.map((u) => u.name), ['محاسب', 'مينا']);
  assert.match((await call('menu')).error, /الدخول/); // الدخول على الكاشير مبيفتحش التابلت
  // المحاسب يتابع من موبايله بجلسة لوحده، بنفس صلاحياته على الجهاز
  token = (await call('login', { name: 'محاسب', pin: '1234' })).token;
  assert.ok((await call('report', { from: '2020-01-01', to: '2030-01-01' })).data);
  // الإعدادات من الموبايل زي الجهاز، ما عدا الطابعات والشبكة
  assert.ok(!(await call('saveSettings', { tableCount: 5, cashierPrinter: 'x', port: '1', staffOnline: '0' })).error);
  const now = api.call('settings');
  assert.equal(now.tableCount, '5');
  assert.ok(now.cashierPrinter !== 'x' && now.port !== '1' && now.staffOnline !== '0');
  assert.match((await call('setup', { name: 'x', pin: '1' })).error, /الكاشير/);
  assert.match((await call('backup', {})).error, /الكاشير/);
  await call('logout');
  token = (await call('login', { name: 'مينا', pin: '2222' })).token;
  assert.ok(token);

  const order = (await call('newOrder', { type: 'صالة', tableNo: 2 })).data;
  assert.equal(order.waiter, 'مينا');
  await call('addItem', { orderId: order.id, productId: 1 });
  await call('sendKitchen', { orderId: order.id });
  assert.deepEqual(printed, [['مينا', 1]]);
  // الريسيت والتيكت من الموبايل بيطلعوا على طابعة الكافيه
  assert.ok(!(await call('print', { kind: 'customer', orderId: order.id })).error);
  assert.ok(!(await call('print', { kind: 'void', orderId: order.id, items: [] })).error);
  assert.deepEqual(papers, ['customer', 'void']);
  const mine = token; token = '';
  assert.match((await call('print', { kind: 'customer', orderId: order.id })).error, /الدخول/);
  assert.match((await call('printReport', { doc: {} })).error, /الدخول/);
  token = mine;
  for (const name of ['pay', 'report', 'drawer', 'recentOrders', 'saveSettings']) assert.ok((await call(name, {})).error, name);
  const item = (await call('order', { id: order.id })).data.items[0];
  assert.match((await call('setQty', { itemId: item.id, qty: 0, reason: 'x' })).error, /المدير/);
  assert.equal(api.currentUser().name, 'محاسب'); // جلسة الكاشير زي ما هي
  assert.equal((await fetch(`${base}/..%2Fpackage.json`)).status, 403);

  api.call('disableUser', { id: 2 });
  assert.match((await call('menu')).error, /الدخول/);
});

test('recipes go out and back as Excel from a browser, for recipe accounts only, with a backup before saving', async (t) => {
  const ExcelJS = require('exceljs');
  const db = openDb(':memory:');
  db.exec(`INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0'); INSERT INTO ingredients (id, name, unit) VALUES (1,'بن','جرام');
    INSERT INTO products (id, name, name_en, category, price) VALUES (1,'لاتيه','Latte','قهوة',100),(2,'موكا','Mocha','قهوة',90); INSERT INTO recipes VALUES (1,1,18),(2,1,20)`);
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveUser', { name: 'كاشير', pin: '2222', role: 'cashier' });
  let copies = 0;
  const gate = require('../electron/server').createGate({ api, beforeImport: async () => { copies += 1; } });
  // نفس الطريق من الواي فاي ومن كود الفريق بالنت
  for (const far of [false, true]) {
    let token = '';
    const call = async (name, args = {}) => {
      try { const r = await (far ? gate.handleRemote('9.9.9.9', token, name, args, true) : gate.handle('1.1.1.1', token, name, args)); if (r.token) token = r.token; return r; } catch (e) { return { error: e.userMessage || e.message }; }
    };
    for (const name of ['exportRecipes', 'readRecipes', 'importRecipes']) assert.match((await call(name)).error, /الدخول الأول/);
    await call('login', { name: 'كاشير', pin: '2222' });
    for (const name of ['exportRecipes', 'readRecipes', 'importRecipes']) assert.match((await call(name)).error, /مش مسموح/);
    assert.equal(copies, far ? 1 : 0);
    token = '';
    await call('login', { name: 'محاسب', pin: '1234' });
    const all = (await call('exportRecipes')).data;
    assert.match(all.name, /^الوصفات-\d{4}-\d\d-\d\d\.xlsx$/);
    assert.equal((await call('readRecipes', { data: all.data })).data.length, far ? 3 : 2);
    const one = (await call('exportRecipes', { id: 1 })).data;
    assert.equal(one.name, 'وصفة-لاتيه.xlsx');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(one.data, 'base64'));
    const name = far ? 'لاتيه نت' : 'لاتيه كبير';
    wb.worksheets[0].getCell('B2').value = name;
    const recipes = (await call('readRecipes', { data: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64') })).data;
    assert.deepEqual((await call('importRecipes', { recipes })).data, { added: 1, changed: 0 });
    assert.ok(db.prepare('SELECT 1 FROM products WHERE name=?').get(name));
    assert.match((await call('readRecipes', { data: 'AAAA' })).error, /إكسيل/);
    assert.ok((await call('exportReport', {})).error && (await call('backup', {})).error);
  }
  assert.equal(copies, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE details='وصفة-لاتيه.xlsx' AND user='محاسب'").get().n, 2);
});

test('every account sees from its phone whether the café computer has the latest version, and nobody installs from there', async (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  db.exec("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveUser', { name: 'مينا', pin: '2222', role: 'waiter' });
  const state = { version: '1.0.1', latest: '1.0.2', available: true };
  const gate = require('../electron/server').createGate({ api, updates: { info: () => ({ ...state, latest: null, available: false }), check: async () => state, install: () => assert.fail('install') } });
  for (const far of [false, true]) {
    let token = '';
    const call = (name, args = {}) => (far ? gate.handleRemote('9.9.9.9', token, name, args, true) : gate.handle('1.1.1.1', token, name, args));
    await assert.rejects(call('updateInfo'), (e) => /الدخول الأول/.test(e.userMessage));
    token = (await call('login', { name: 'مينا', pin: '2222' })).token;
    assert.equal((await call('updateInfo')).data.version, '1.0.1');
    assert.equal((await call('checkUpdate')).data.latest, '1.0.2');
    await assert.rejects(call('installUpdate'), (e) => /جهاز الكاشير/.test(e.userMessage));
  }
});
