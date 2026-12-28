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
    const r = await worker.fetch(new Request(`http://x${req.url}`, { method: req.method, headers: { ...req.headers, 'cf-connecting-ip': '1.2.3.4' }, body: req.method === 'POST' ? body : undefined }), env);
    res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(await r.text());
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  class Socket {
    constructor(url, { headers }) {
      const face = { readyState: 0, on: {}, addEventListener(k, f) { (this.on[k] ||= []).push(f); }, send: (d) => face.ws.send(d), close: () => face.ws?.close() };
      Socket.last = face;
      const h = new Headers(headers);
      const fake = { url: url.replace('ws', 'http'), method: 'GET', headers: { get: (k) => (k === 'Upgrade' ? 'websocket' : h.get(k)) } };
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
