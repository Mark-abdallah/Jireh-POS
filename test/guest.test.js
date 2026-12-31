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
  // من واي فاي الكافيه: برضه بيستنى موافقة الكاشير، ومفيش أوردر ولا تيكت قبلها
  const waiting = (await ask('guestOrder', { table: 2, key, items: [{ productId: 1, milkId: 2, qty: 2, price: 1 }] })).data.waiting;
  assert.ok(waiting);
  assert.equal(api.call('openOrders').length + printed.length, 0);
  assert.equal((await ask('guestStatus', { table: 2, key, id: waiting })).data.status, 'pending');
  api.call('decideGuest', { id: waiting, ok: false, reason: 'تجربة' });
  // لو صاحب الكافيه قفل الموافقة: بينزل علطول
  api.call('saveSettings', { guestApproval: '0' });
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

test('every order sent from a table phone moves the ring counter once, with its table number', () => {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec("INSERT INTO products (id, name, category, price) VALUES (1, 'شاي', 'مشروبات', 20)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveSettings', { guestOrders: '1' });
  const key = (t) => api.call('tableKeys').find?.((x) => x.table === t)?.key ?? api.call('tableKeys')[t];
  const items = [{ productId: 1, qty: 1 }];
  assert.deepEqual(api.call('guestPing'), { n: 0, table: 0, waiting: false, pending: 0, ring: '1' });
  assert.throws(() => api.public.guestOrder({ table: 3, key: 'غلط', items }));
  assert.equal(api.call('guestPing').n, 0);
  api.public.guestOrder({ table: 3, key: key(3), items });
  assert.deepEqual(api.call('guestPing'), { n: 1, table: 3, waiting: false, pending: 0, ring: '1' });
  api.public.guestRequest({ table: 5, key: key(5), items });
  assert.deepEqual(api.call('guestPing'), { n: 2, table: 5, waiting: true, pending: 1, ring: '1' });
  // موافقة الكاشير مبترنش تاني
  api.call('decideGuest', { id: api.call('guestRequests')[0].id, ok: true });
  assert.equal(api.call('guestPing').n, 2);
  api.call('saveSettings', { guestRing: '2' });
  assert.equal(api.call('guestPing').ring, '2');
  assert.throws(() => api.call('saveSettings', { guestRing: '9' }), /الرنة/);
});

test('a table calls the waiter: shown until someone answers, no repeats, and the phone ring can be switched off', async (t) => {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveSettings', { guestOrders: '1' });
  api.call('saveUser', { name: 'ويتر', role: 'waiter', pin: '1234' });
  const { key } = api.call('tableKeys')[3];
  const server = createServer({ api, dist: __dirname, printKitchen: async () => {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const ask = async (name, args) => (await fetch(`http://127.0.0.1:${server.address().port}/api/public`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) })).json();
  assert.match((await ask('callWaiter', { table: 4, key: 'غلط' })).error, /الكود/);
  assert.equal((await ask('callWaiter', { table: 4, key })).data.waiting, true);
  await ask('callWaiter', { table: 4, key });
  const waiter = api.createSession();
  waiter.call('login', { name: 'ويتر', pin: '1234' });
  // نفس النداء عند الويتر والكاشير، ومرة واحدة
  assert.deepEqual(waiter.call('waiterCalls'), { last: 1, ring: true, calls: [{ table: 4, minutes: 0 }] });
  assert.equal(api.call('waiterCalls').calls.length, 1);
  api.call('saveSettings', { waiterRing: '0' });
  assert.deepEqual(waiter.call('waiterCalls'), { last: 1, ring: false, calls: [{ table: 4, minutes: 0 }] });
  assert.equal((await ask('waiterStatus', { table: 4, key })).data.waiting, true);
  assert.equal(waiter.call('answerWaiter', { table: 4 }), true);
  assert.equal(api.call('answerWaiter', { table: 4 }), false);
  assert.equal((await ask('waiterStatus', { table: 4, key })).data.waiting, false);
  assert.equal(api.call('waiterCalls').calls.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action='رد على نداء ترابيزة' AND user='ويتر'").get().n, 1);
  for (let i = 0; i < 2; i += 1) await ask('callWaiter', { table: 4, key });
  assert.match((await ask('callWaiter', { table: 4, key })).error, /استنى/);
});

test('the takeaway code at the cashier: always needs approval, and each request is its own order', async (t) => {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec("INSERT INTO products (id, name, category, price) VALUES (1, 'شاي', 'مشروبات', 20)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveSettings', { guestOrders: '1', guestApproval: '0' });
  const key = api.call('counterKey');
  const server = createServer({ api, dist: __dirname, printKitchen: async () => {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const ask = async (name, args) => (await fetch(`http://127.0.0.1:${server.address().port}/api/public`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) })).json();
  const items = [{ productId: 1, qty: 1 }];
  assert.match((await ask('guestMenu', { table: 0, key: api.call('tableKeys')[0].key })).error, /الكود/);
  assert.equal((await ask('guestMenu', { table: 0, key, lang: 'en' })).data.table, 0);
  assert.ok((await ask('callWaiter', { table: 0, key })).error);
  // حتى لو موافقة الترابيزات مقفولة
  const ids = [];
  for (let i = 0; i < 3; i += 1) ids.push((await ask('guestOrder', { table: 0, key, items, lang: 'en' })).data.waiting);
  assert.ok(ids.every(Boolean));
  assert.equal(api.call('openOrders').length, 0);
  // زبون تاني بيصوّر نفس الكود ميشوفش طلبات غيره
  assert.deepEqual((await ask('guestMenu', { table: 0, key })).data.waiting, []);
  const orders = ids.slice(0, 2).map((id) => api.call('decideGuest', { id, ok: true }).order);
  assert.notEqual(orders[0].id, orders[1].id);
  assert.ok(orders.every((o) => o.type === 'تيك أواي' && o.table_no === null && o.lang === 'en'));
  api.call('decideGuest', { id: ids[2], ok: false, reason: 'خلص' });
  assert.deepEqual((({ review, ...rest }) => [rest, review.order])((await ask('guestStatus', { table: 0, key, id: ids[0] })).data), [{ status: 'approved', reason: '', order: orders[0].id }, orders[0].id]);
  assert.equal((await ask('guestStatus', { table: 0, key, id: ids[2] })).data.reason, 'خلص');
});

test('asking for the bill alerts the cashier and opens a review tied to that order only', async (t) => {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec("INSERT INTO products (id, name, category, price) VALUES (1, 'شاي', 'مشروبات', 20), (2, 'كيك', 'حلويات', 30), (3, 'قهوة', 'مشروبات', 25)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveSettings', { guestOrders: '1' });
  const at = { table: 2, key: api.call('tableKeys')[1].key };
  const server = createServer({ api, dist: __dirname, printKitchen: async () => {} });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const ask = async (name, args) => (await fetch(`http://127.0.0.1:${server.address().port}/api/public`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args: { ...at, ...args } }) })).json();
  assert.match((await ask('askBill')).error, /مفيش حساب/);
  const order = api.call('newOrder', { type: 'صالة', tableNo: 2 });
  for (const productId of [1, 2]) api.call('addItem', { orderId: order.id, productId });
  await ask('callWaiter');
  const { review } = (await ask('askBill')).data;
  assert.deepEqual(api.call('waiterCalls').calls.map((c) => !!c.bill), [false, true]);
  // شغل على الأوردر بيشيل النداء بس، وطباعة الحساب بتشيل طلب الحساب
  api.call('addItem', { orderId: order.id, productId: 2 });
  assert.deepEqual(api.call('waiterCalls').calls.map((c) => !!c.bill), [true]);
  api.call('markBilled', { orderId: order.id });
  assert.equal(api.call('waiterCalls').calls.length, 0);

  const form = (await ask('reviewForm', review)).data;
  assert.deepEqual(form.items.map((i) => i.id), [1, 2]);
  assert.equal(form.topics.length, 4);
  assert.match((await ask('reviewForm', { ...review, order: review.order + 1 })).error, /مش متاح/);
  assert.match((await ask('sendReview', { ...review, sign: 'x', comment: 'هاي' })).error, /مش متاح/);
  assert.match((await ask('sendReview', review)).error, /تقييم واحد/);
  assert.match((await ask('sendReview', { ...review, items: { 1: 9 } })).error, /الاختيارات/);
  // بعد الدفع برضه يقدر يقيّم، والمنتج اللي مطلبوش بيتجاهل
  api.call('pay', { orderId: order.id, payments: [{ method: 'كاش', amount: 80 }] });
  assert.equal((await ask('sendReview', { ...review, items: { 1: 4, 2: 1, 3: 1 }, itemNotes: { 1: 'ميتسجلش مع ممتاز', 2: ' ناشف ' }, topics: { [form.topics[0].id]: 3 }, comment: '  الكيك ناشف  ' })).data.ok, true);
  const r = api.call('reviews');
  assert.deepEqual([r.total, r.happy, r.rows[0].comment, r.rows[0].scores.length], [1, 67, 'الكيك ناشف', 3]);
  assert.deepEqual(r.rows[0].scores.map((s) => s.note), [null, 'ناشف', null]); // السبب اختياري، ولأقل من ممتاز بس
  assert.deepEqual(r.byItem.map((i) => [i.name, i.happy]), [['كيك', 0], ['شاي', 100]]);
  assert.match(api.call('alerts').find((a) => a.key.startsWith('review-')).text, /ترابيزة 2 على: كيك/);
  // البنود بتتعدل، والقديم بيفضل في التقارير
  api.call('saveReviewTopics', { on: true, topics: [{ name: 'الموسيقى', nameEn: 'Music' }] });
  assert.deepEqual((await ask('reviewForm', review)).data.topics.map((x) => x.name), ['الموسيقى']);
  assert.equal(api.call('reviews').byTopic[0].name, 'الموظفين');
  api.call('saveReviewTopics', { on: false, topics: [] });
  assert.match((await ask('sendReview', { ...review, comment: 'x' })).error, /مقفول/);
});

test('coloured table codes scan the same as black ones, and the sheet carries the coloured logo once', async () => {
  const QRCode = require('qrcode');
  const { PNG } = require('pngjs');
  const { qrSheet, qrColor } = require('../electron/receipts');
  const url = 'https://jireh-relay.jireh-pos.workers.dev/?t=12&k=440c273475c6&c=0123456789abcdef0123456789abcdef';
  // الموبايل بيقرا الكود رمادي: نحوله ونقارنه بالأسود
  const bits = async (dark) => {
    const { data } = PNG.sync.read(await QRCode.toBuffer(url, { margin: 2, width: 500, color: { dark, light: '#ffffff' } }));
    return Array.from({ length: data.length / 4 }, (_, i) => (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2] < 100 ? 1 : 0)).join('');
  };
  const black = await bits('#000000');
  for (let i = 0; i < 6; i++) assert.ok(await bits(qrColor(i).dark) === black, qrColor(i).dark);
  const card = { title: 'ترابيزة 1', titleEn: 'Table 1', hint: 'ا', hintEn: 'b', img: 'data:image/png;base64,x' };
  const html = qrSheet([card, card, card], {});
  assert.equal(html.match(/data:image\/png;base64,iVBOR/g).length, 1);
  assert.match(html, /print-color-adjust:exact/);
});
