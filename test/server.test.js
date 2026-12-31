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
