const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const { createGate, createServer } = require('../electron/server');
const { openTunnel } = require('../electron/tunnel');
const { createRemote, makeCode, readCode } = require('../electron/remote');

const until = async (ok) => { for (let i = 0; i < 200; i += 1) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('timeout'); };
const hex = (c, n) => c.repeat(n);

// الوسيط الحقيقي (relay/worker.mjs) جوه سيرفر محلي، والـ WebSocket متوصل في الذاكرة
async function relay(t) {
  const { default: worker, Room } = await import('../relay/worker.mjs');
  const pair = () => {
    const make = () => ({ readyState: 1, on: {}, addEventListener(k, f) { (this.on[k] ||= []).push(f); }, fire(k, e) { (this.on[k] || []).forEach((f) => f(e)); } });
    const outside = make(); const inside = make();
    outside.send = (d) => { if (outside.readyState !== 1) throw new Error('closed'); if (d === 'ping') setImmediate(() => outside.fire('message', { data: 'pong' })); else setImmediate(() => inside.room.webSocketMessage(inside, d)); };
    inside.send = (d) => { if (inside.readyState !== 1) throw new Error('closed'); setImmediate(() => outside.fire('message', { data: d })); };
    const close = () => { if (inside.readyState === 3) return; inside.readyState = 3; outside.readyState = 3; setImmediate(() => { inside.room.webSocketClose(inside); outside.fire('close', {}); }); };
    outside.close = close; inside.close = close;
    return { 0: outside, 1: inside };
  };
  globalThis.WebSocketPair = function Pair() { return pair(); };
  const rooms = new Map();
  const env = { ROOM: { idFromName: (n) => n, get: (n) => {
    if (!rooms.has(n)) {
      const data = new Map(); const sockets = [];
      const room = new Room({ storage: { get: async (k) => data.get(k), put: async (o) => { for (const [k, v] of Object.entries(o)) data.set(k, v); } }, getWebSockets: () => sockets.filter((s) => s.readyState === 1), acceptWebSocket: (s) => { s.room = room; sockets.push(s); } }, env, 600);
      rooms.set(n, room);
    }
    return rooms.get(n);
  } } };
  // Node مبيسمحش برد 101، فالرد بيتعمل بشكل يدوي
  const RealResponse = globalThis.Response;
  globalThis.Response = class extends RealResponse { constructor(b, o = {}) { super(b, o.status === 101 ? { status: 200 } : o); this.webSocket = o.webSocket; this.code = o.status; } };
  t.after(() => { globalThis.Response = RealResponse; });
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const r = await worker.fetch(new Request(`http://x${req.url}`, { method: req.method, headers: { ...req.headers, 'cf-connecting-ip': req.headers['x-test-ip'] || '1.2.3.4' }, body: req.method === 'POST' ? body : undefined }), env);
    res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(await r.text());
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  class Socket {
    constructor(url, { headers }) {
      const face = { readyState: 0, on: {}, addEventListener(k, f) { (this.on[k] ||= []).push(f); }, send: (d) => face.ws.send(d), close: () => face.ws?.close() };
      Socket.last = face;
      const h = new Headers(headers);
      const fake = { url: url.replace('ws', 'http'), method: 'GET', headers: { get: (k) => (k === 'Upgrade' ? 'websocket' : k === 'CF-Connecting-IP' ? '1.2.3.4' : h.get(k)) } };
      worker.fetch(fake, env).then((r) => {
        if (r.code !== 101) { Socket.refused = r.status; face.readyState = 3; (face.on.error || []).forEach((f) => f({})); return; }
        face.ws = r.webSocket; face.readyState = 1;
        face.ws.addEventListener('message', (e) => face.on.message.forEach((f) => f(e)));
        face.ws.addEventListener('close', () => { face.readyState = 3; face.on.close.forEach((f) => f({})); });
        (face.on.open || []).forEach((f) => f({}));
      });
      return face;
    }
  }
  return { url: `http://127.0.0.1:${server.address().port}`, Socket };
}

async function cafe(t) {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveUser', { name: 'صاحب', pin: '9999', role: 'owner' });
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  const tickets = [];
  const gate = createGate({ api, printKitchen: async () => tickets.push('auto'), printTicket: async (o, items, kind) => tickets.push(kind) });
  const net = await relay(t);
  const host = { relay: net.url, id: hex('a', 32), hostKey: hex('b', 64), secret: hex('c', 64) };
  const open = (extra = {}) => openTunnel({ ...host, gate, Socket: net.Socket, retry: 20, ...extra });
  const tunnel = open();
  t.after(() => tunnel.close());
  await until(() => tunnel.status().connected);
  return { db, api, gate, tickets, net, host, tunnel, open };
}

test('remote PC: same database, same permissions, edits show on both sides', async (t) => {
  const { db, api, gate, tickets, host } = await cafe(t);
  const far = createRemote({ code: makeCode(host) });
  assert.deepEqual((await far.call('status')).users.map((u) => u.name), ['صاحب']); // اللي مسموح لهم بس
  await assert.rejects(far.call('menu'), /الدخول الأول/);
  await assert.rejects(far.call('login', { name: 'كاشير', pin: '5555' }), /مش مسموح له يدخل من بعيد/);
  await assert.rejects(far.call('login', { name: 'محاسب', pin: '1234' }), /مش مسموح له يدخل من بعيد/);
  await assert.rejects(far.call('menu'), /الدخول الأول/);
  await far.call('login', { name: 'صاحب', pin: '9999' });
  assert.equal(far.can('reports'), true);
  assert.deepEqual(gate.online().map((o) => o.name), ['صاحب']);

  await far.call('setProductPrice', { id: 1, price: 120 });
  assert.equal(db.prepare('SELECT price FROM products WHERE id=1').get().price, 120);
  const o = await far.call('newOrder', { type: 'تيك أواي' });
  await far.call('addItem', { orderId: o.id, productId: 1 });
  assert.equal(api.call('openOrders').length, 1);
  assert.equal(api.currentUser().name, 'محاسب'); // جلسة الكافيه زي ما هي
  // التيكت مرة واحدة على طابعة الكافيه
  const sent = await far.call('sendKitchen', { orderId: o.id });
  await far.call('print', { kind: 'kitchen', orderId: o.id, items: sent.items });
  assert.deepEqual(tickets, ['kitchen']);
  await assert.rejects(far.call('print', { kind: 'daily' }), /جهاز الكافيه/);
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE device='عن بعد' AND user='صاحب'").get());
  await far.log('تصدير', 'ملف');
  assert.equal(db.prepare("SELECT user FROM audit_log WHERE action='تصدير'").get().user, 'صاحب');
});

test('staff QR: any account signs in from any network with its own permissions; attendance does not', async (t) => {
  const { api, gate, host, tunnel, open } = await cafe(t);
  const { phoneKey } = require('../electron/tunnel');
  const key = phoneKey(host.secret);
  const ask = async (name, args = {}, token = '', path = 'p', bearer = key) => {
    const r = await fetch(`${host.relay}/${path}/${host.id}`, { method: 'POST', headers: { Authorization: `Bearer ${bearer}`, 'X-Session': token, 'x-test-ip': '9.9.9.9' }, body: JSON.stringify({ name, args }) });
    return { status: r.status, ...(await r.json()) };
  };
  assert.equal((await ask('status')).status, 403); // مقفول لحد ما الكافيه يفتحه
  tunnel.close();
  const phones = open({ staff: false, phones: true });
  t.after(() => phones.close());
  await until(() => phones.status().connected);

  assert.equal((await ask('status', {}, '', 'p', hex('d', 64))).status, 403);
  assert.equal((await ask('status', {}, '', 'c', host.secret)).status, 403); // كود الأجهزة لسه مقفول
  assert.deepEqual((await ask('status')).data.users.map((u) => u.name).sort(), ['صاحب', 'كاشير', 'محاسب'].sort());
  assert.match((await ask('openOrders')).error, /الدخول الأول/);
  assert.ok((await ask('login', { name: 'كاشير', pin: '0000' })).error);
  const { token } = await ask('login', { name: 'كاشير', pin: '5555' });
  assert.ok(token);
  assert.equal((await ask('newOrder', { type: 'تيك أواي' }, token)).data.type, 'تيك أواي');
  assert.ok((await ask('report', { from: '2020-01-01', to: '2030-01-01' }, token)).error); // صلاحياته هي هي
  // الحضور من شبكة الكافيه بس، حتى بعد الدخول
  for (const name of ['attendanceEmployees', 'attendanceState', 'punch', 'portal']) assert.ok((await ask(name, {}, token)).error, name);
  // جلسة الموبايل متنفعش كجهاز بعيد من غير الصلاحية، ولا جوه الشبكة
  await assert.rejects(gate.handleRemote('9.9.9.9', token, 'openOrders', {}), (e) => /الدخول الأول/.test(e.userMessage));
  await assert.rejects(gate.handle('9.9.9.9', token, 'openOrders', {}), (e) => /الدخول الأول/.test(e.userMessage));
  // كود اتصال جديد بيوقف كود الفريق القديم
  assert.notEqual(phoneKey(hex('e', 64)), key);
  api.call('disableUser', { id: api.call('users').find((u) => u.name === 'كاشير').id });
  assert.ok((await ask('openOrders', {}, token)).error);
});

test('remote settings: café printers and network cannot be changed, printers stay on the remote PC', async (t) => {
  const { db, host } = await cafe(t);
  const kept = {};
  const far = createRemote({ code: makeCode(host), savePrinters: (p) => Object.assign(kept, p) });
  await far.call('login', { name: 'صاحب', pin: '9999' });
  await far.call('saveSettings', { tableCount: 12, cashierPrinter: 'بيتي', port: '1', tablets: '1' });
  const s = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  assert.equal(s.tableCount, '12');
  assert.ok(s.cashierPrinter !== 'بيتي' && s.port !== '1' && s.tablets !== '1');
  assert.equal(kept.cashierPrinter, 'بيتي');
  assert.equal((await far.call('settings')).cashierPrinter, 'بيتي');
  await assert.rejects(far.call('setup', { name: 'x', pin: 'y' }), /الكاشير/);
});

test('wrong or replaced code, and another PC pretending to be the café, are refused', async (t) => {
  const { host, net, tunnel, gate, open } = await cafe(t);
  await assert.rejects(createRemote({ code: makeCode({ ...host, secret: hex('d', 64) }) }).call('status'), /كود الاتصال اتغير/);
  assert.throws(() => readCode('كلام'), /كود الاتصال مش مظبوط/);
  assert.throws(() => readCode(makeCode({ ...host, relay: 'http://example.com' })), /مش مظبوط/); // لازم https
  const fake = open({ hostKey: hex('e', 64), retry: 60000 });
  await until(() => net.Socket.refused === 403);
  fake.close();
  const old = createRemote({ code: makeCode(host) });
  await old.call('login', { name: 'صاحب', pin: '9999' });
  tunnel.close();
  gate.dropRemote();
  const next = open({ secret: hex('f', 64) });
  t.after(() => next.close());
  await until(() => next.status().connected);
  await assert.rejects(old.call('menu'), /كود الاتصال اتغير/);
  assert.ok(await createRemote({ code: makeCode({ ...host, secret: hex('f', 64) }) }).call('status'));
});

test('login attempts are limited, and Wi-Fi and internet sessions do not mix', async (t) => {
  const { host, gate, api, net } = await cafe(t);
  const far = createRemote({ code: makeCode(host) });
  for (let i = 0; i < 5; i += 1) await assert.rejects(far.call('login', { name: 'صاحب', pin: 'x' }), /الباسورد غلط/);
  await assert.rejects(far.call('login', { name: 'صاحب', pin: '9999' }), /استنى دقيقة/);
  for (let i = 0; i < 30; i += 1) await gate.handleRemote(`9.9.9.${i}`, '', 'login', { name: 'صاحب', pin: 'x' }).catch(() => {});
  await assert.rejects(gate.handleRemote('8.8.8.8', '', 'login', { name: 'صاحب', pin: '9999' }), (e) => /10 دقايق/.test(e.userMessage));
  const server = createServer({ api, dist: __dirname, gate });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const wifi = await gate.handle('lan', '', 'login', { name: 'صاحب', pin: '9999' });
  await assert.rejects(gate.handleRemote('7.7.7.7', wifi.token, 'menu', {}), (e) => /الدخول/.test(e.userMessage));
  assert.ok(net);
});

test('café offline: clear message, reconnects alone, lost reply is not repeated', async (t) => {
  const { db, host, net, tunnel: first, gate, open } = await cafe(t);
  first.close();
  const tunnel = open({ retry: 500 });
  t.after(() => tunnel.close());
  await until(() => tunnel.status().connected);
  const far = createRemote({ code: makeCode(host) });
  await far.call('login', { name: 'صاحب', pin: '9999' });
  // فصل مفاجئ: بيرجع لوحده بنفس الجلسة
  net.Socket.last.close();
  await until(() => !tunnel.status().connected);
  await assert.rejects(far.call('menu'), /متسجلتش/);
  assert.equal(far.state().online, false);
  await until(() => tunnel.status().connected);
  assert.ok(await far.call('menu'));
  assert.equal(far.state().online, true);
  // رد كبير بيوصل كامل على حتت
  db.prepare('UPDATE products SET name=? WHERE id=1').run('ك'.repeat(900000));
  assert.equal((await far.call('menu')).products[0].name.length, 900000);
  // العملية اتنفذت بس الرد ضاع: مرة واحدة، والرسالة بتقول راجع
  tunnel.close();
  let runs = 0;
  const mute = open({ gate: { handleRemote: () => { runs += 1; return new Promise(() => {}); } } });
  t.after(() => mute.close());
  await until(() => mute.status().connected);
  await assert.rejects(far.call('addExpense', { amount: 5 }), /راجعها قبل ما تكررها/);
  assert.equal(runs, 1);
  assert.ok(gate);
});

test('guest orders wait for the cashier, over mobile data and on the café Wi-Fi', async (t) => {
  const { db, api, tickets, host, tunnel, open } = await cafe(t);
  api.call('saveSettings', { guestOrders: '1', guestOnline: '1' });
  const key = api.call('tableKeys').find((x) => x.table === 3).key;
  const ask = async (name, args = {}, ip = '9.9.9.9') => (await fetch(`${host.relay}/g/${host.id}`, { method: 'POST', headers: { 'x-test-ip': ip }, body: JSON.stringify({ name, args: { table: 3, key, ...args } }) })).json();
  assert.deepEqual(await ask('guestMenu'), { closed: true }); // لسه متفتحتش عند الوسيط

  tunnel.close();
  const mine = open({ guest: true, staff: false });
  t.after(() => mine.close());
  await until(() => mine.status().connected);
  assert.equal((await ask('guestMenu')).data.products[0].price, 100);
  // الكود الغلط والعمليات التانية مرفوضة، والدخول من بعيد مقفول
  assert.match((await ask('guestMenu', { key: 'x' })).error, /الكود مش صحيح/);
  for (const name of ['login', 'openOrders', 'punch', 'attendanceEmployees', 'guestRequest', 'decideGuest', 'uploadSlot']) assert.match((await ask(name)).error, /غير معروفة/);
  await assert.rejects(createRemote({ code: makeCode(host) }).call('status'));

  const items = [{ productId: 1, qty: 2, note: 'سخن' }];
  const { data: { waiting } } = await ask('guestOrder', { items });
  assert.ok(waiting);
  assert.equal(db.prepare("SELECT user FROM audit_log WHERE action='طلب عميل مستني موافقة'").get().user, 'عميل');
  assert.equal(api.call('openOrders').length, 0);
  assert.equal(tickets.length, 0);
  assert.deepEqual((await ask('guestMenu')).data.waiting, [waiting]);
  assert.equal((await ask('guestStatus', { id: waiting })).data.status, 'pending');

  api.call('login', { name: 'كاشير', pin: '5555' }); // صلاحية الكاشير من الأول
  assert.match(api.call('alerts').find((a) => a.key.startsWith('guest-')).text, /مستني موافقتك/);
  const [r] = api.call('guestRequests');
  assert.deepEqual([r.table, r.total, r.items[0].qty, r.items[0].note], [3, 200, 2, 'سخن']);
  const out = api.call('decideGuest', { id: r.id, ok: true });
  assert.equal(out.items.length, 1);
  assert.equal(api.currentUser().name, 'كاشير');
  assert.deepEqual(api.call('openOrders').map((o) => [o.table_no, o.subtotal]), [[3, 200]]);
  assert.throws(() => api.call('decideGuest', { id: r.id, ok: true }), /قبلك/); // مرة واحدة بس
  assert.equal((await ask('guestStatus', { id: waiting })).data.status, 'approved');

  const second = (await ask('guestOrder', { items })).data.waiting;
  api.call('decideGuest', { id: second, ok: false, reason: 'مفيش حد' });
  assert.deepEqual((await ask('guestStatus', { id: second })).data, { status: 'rejected', reason: 'مفيش حد' });
  assert.equal(api.call('openOrders')[0].subtotal, 200);

  // من غير رد نص ساعة: بيقع لوحده
  const third = (await ask('guestOrder', { items })).data.waiting;
  db.prepare('UPDATE guest_requests SET ms=ms-1900000 WHERE id=?').run(third);
  assert.equal((await ask('guestStatus', { id: third })).data.status, 'expired');
  assert.throws(() => api.call('decideGuest', { id: third, ok: true }), /نص ساعة/);
  assert.equal(api.call('guestRequests').length, 0);

  // نفس نت الكافيه: برضه بيستنى الموافقة
  assert.ok((await ask('guestOrder', { items }, '1.2.3.4')).data.waiting);
  assert.equal(api.call('openOrders')[0].subtotal, 200);
  assert.equal(api.call('guestRequests').length, 1);
  assert.deepEqual(tickets, []);
  // صلاحية الويتر متسمحش
  api.call('login', { name: 'صاحب', pin: '9999' });
  api.call('saveUser', { name: 'ويتر', pin: '7777', role: 'waiter' });
  api.call('login', { name: 'ويتر', pin: '7777' });
  assert.throws(() => api.call('guestRequests'), /مش مسموح/);
});

test('approval can be turned off, and networks compare by router', async (t) => {
  const { sameNet } = await import('../relay/worker.mjs');
  assert.ok(sameNet('41.1.1.1', '41.1.1.1') && !sameNet('41.1.1.1', '41.1.1.2') && !sameNet('', ''));
  assert.ok(sameNet('2001:db8:1:2::5', '2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd') && !sameNet('2001:db8:1:2::5', '2001:db8:1:3::5') && !sameNet('41.1.1.1', '2001:db8::1'));
  const { api, gate, tickets } = await cafe(t);
  api.call('saveSettings', { guestOrders: '1', guestApproval: '0' });
  const key = api.call('tableKeys')[0].key;
  assert.deepEqual(await gate.handleGuest('guestOrder', { table: 1, key, items: [{ productId: 1, qty: 1 }] }), { data: { ok: true } });
  assert.deepEqual(tickets, ['auto']);
});
