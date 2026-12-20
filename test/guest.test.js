const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const { createServer } = require('../electron/server');

test('milk surcharge, guest QR order with ingredients, and attendance with photo', async (t) => {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec(`INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 80);
    INSERT INTO ingredients (id, name, unit, unit_cost) VALUES (1, 'لبن كامل الدسم', 'مل', 0.05), (2, 'لبن لوز', 'مل', 0.12), (3, 'لبن خالي الدسم', 'مل', 0.05);
    INSERT INTO recipes VALUES (1, 1, 200);`);
  const saved = [];
  const api = createApi(db, { save: (d) => `p${saved.push(d)}`, read: (n) => n });
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  const prices = api.call('menu').products[0].prices;
  assert.equal(prices['2-0'], 100); // 80 + 200×0.07×1.5 = 101 → 100
  assert.equal(prices['3-0'], 80);
  api.call('saveSettings', { guestOrders: '1' });
  assert.equal('qrSecret' in api.call('settings'), false);
  const { key } = api.call('tableKeys')[1];
  assert.equal('qrSecret' in api.call('settings'), false);
  api.call('saveEmployee', { name: 'أحمد', baseSalary: 5000, pin: '4321' });

  const printed = [];
  const server = createServer({ api, dist: __dirname, printKitchen: async (o, items) => printed.push({ o, items }) });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const ask = async (name, args) => (await fetch(`http://127.0.0.1:${server.address().port}/api/public`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) })).json();

  assert.match((await ask('guestMenu', { table: 2, key: 'wrong' })).error, /الكود/);
  const menu = (await ask('guestMenu', { table: 2, key })).data;
  assert.equal('cost' in menu.products[0], false);
  assert.ok('nameEn' in menu.products[0] && menu.milks.every((m) => 'nameEn' in m) && typeof menu.categoryEn === 'object');
  assert.ok((await ask('pay', {})).error);
  const sent = await ask('guestOrder', { table: 2, key, items: [{ productId: 1, milkId: 2, qty: 2, price: 1 }] });
  assert.equal(sent.data.ok, true);
  assert.deepEqual(printed[0].items[0].ingredients, [{ name: 'لبن لوز', unit: 'مل', qty: 400 }]);
  const order = api.call('openOrders')[0];
  assert.deepEqual([order.table_no, order.subtotal, order.guest, order.items[0].sent], [2, 200, 1, 1]);
  assert.equal(api.currentUser().name, 'محاسب');

  const employee = (await ask('attendanceEmployees', {})).data[0];
  const punch = { id: employee.id, pin: '4321', shift: 'صباحي', from: '09:00', to: '17:00', photo: 'data:image/jpeg;base64,AAAA' };
  assert.match((await ask('punch', { ...punch, pin: '0000' })).error, /السري/);
  assert.match((await ask('punch', { ...punch, photo: '' })).error, /صورة/);
  assert.equal((await ask('punch', punch)).data.action, 'تسجيل دخول');
  db.exec('UPDATE attendance SET in_ms = in_ms - 3600000');
  assert.equal((await ask('punch', punch)).data.action, 'تسجيل خروج');
  const month = api.call('attendance', { month: api.call('shift').business_date.slice(0, 7) });
  assert.equal(month.summary[0].days, 1);
  assert.equal(saved.length, 2);
});
