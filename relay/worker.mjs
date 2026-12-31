// الوسيط: بيوصّل الأجهزة البعيدة بجهاز الكافيه. مبيخزنش داتا، بس بصمة المفاتيح
const encoder = new TextEncoder();
const digest = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const bearer = (request) => (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
const MAX_BODY = 1000000;
const MAX_GUEST = 20000; // طلب الزبون صغير

// نفس نت الكافيه؟ IPv4 بالظبط، وIPv6 أول 64 بت (نفس الراوتر)
export function sameNet(a, b) {
  if (!a || !b) return false;
  if (!a.includes(':') || !b.includes(':')) return a === b;
  const net = (ip) => {
    const [left, right] = ip.toLowerCase().split('::');
    const head = left ? left.split(':') : [];
    const tail = right ? right.split(':') : [];
    const all = right === undefined ? head : [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail];
    return all.slice(0, 4).map((x) => parseInt(x, 16)).join(':');
  };
  return net(a) === net(b);
}

export { Activation } from './activation.mjs';

export default {
  async fetch(request, env) {
    // طلبات تفعيل الأجهزة الجديدة، وردود Telegram عليها
    if (/^\/a\/(ask|telegram)$/.test(new URL(request.url).pathname)) return env.ACTIVATION.get(env.ACTIVATION.idFromName('all')).fetch(request);
    const [, kind, id] = new URL(request.url).pathname.match(/^\/(host|c|g|p)\/([a-f0-9]{32})$/) || [];
    // g: الزبون من كود الترابيزة، من غير كود اتصال. جهاز الكافيه بيتأكد من كود الترابيزة نفسه
    // p: موبايل الفريق من كود الفريق، وبعده لازم الاسم والباسورد
    if (!kind || (kind !== 'g' && !/^[a-f0-9]{64}$/.test(bearer(request)))) return reply(404, { error: 'not found' });
    return env.ROOM.get(env.ROOM.idFromName(id)).fetch(request);
  },
};

// غرفة لكل كافيه: جهاز الكافيه فاتح WebSocket واحد، والأجهزة البعيدة بتبعت HTTPS
export class Room {
  constructor(ctx, _env, wait = 40000) {
    this.ctx = ctx;
    this.wait = wait;
    this.pending = new Map(); // رقم الطلب → { resolve, parts, ws }
    if (globalThis.WebSocketRequestResponsePair) ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const kind = new URL(request.url).pathname.split('/')[1];
    return kind === 'host' ? this.host(request) : this.client(request, kind);
  }

  async host(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return reply(426, { error: 'websocket only' });
    const code = request.headers.get('X-Code') || '';
    if (!/^[a-f0-9]{64}$/.test(code)) return reply(400, { error: 'bad code' });
    const key = await digest(bearer(request));
    const known = await this.ctx.storage.get('host');
    if (known && known !== key) return reply(403, { error: 'forbidden' });
    // جهاز الكافيه بيبعت بصمة كود الاتصال، فالكود الجديد بيوقف القديم فورًا
    await this.ctx.storage.put({ host: key, code, guest: request.headers.get('X-Guest') === '1', phone: request.headers.get('X-Phone') || '', ip: request.headers.get('CF-Connecting-IP') || '' });
    const { 0: outside, 1: inside } = new WebSocketPair();
    for (const old of this.ctx.getWebSockets()) old.close(4000, 'replaced');
    this.ctx.acceptWebSocket(inside);
    return new Response(null, { status: 101, webSocket: outside });
  }

  async client(request, kind) {
    const guest = kind === 'g';
    const phone = kind === 'p';
    if (request.method !== 'POST') return reply(405, { error: 'post only' });
    if (guest) {
      if (!await this.ctx.storage.get('guest')) return reply(403, { closed: true });
      if ([...this.pending.values()].filter((p) => p.guest).length >= 40) return reply(429, { busy: true });
    } else {
      const code = await this.ctx.storage.get(phone ? 'phone' : 'code');
      if (!code || code !== await digest(bearer(request))) return reply(403, { error: 'forbidden' });
    }
    const max = guest ? MAX_GUEST : MAX_BODY;
    if (Number(request.headers.get('Content-Length')) > max) return reply(413, { error: 'too large' });
    const body = await request.text();
    if (body.length > max) return reply(413, { error: 'too large' });
    // جهاز الكافيه مقفول أو نته فاصل: الطلب موصلش أكيد
    const ws = this.ctx.getWebSockets().find((s) => s.readyState === 1);
    if (!ws) return reply(503, { offline: true });
    const id = crypto.randomUUID();
    const answer = new Promise((resolve) => {
      const timer = setTimeout(() => this.settle(id, null), this.wait);
      this.pending.set(id, { resolve, parts: [], ws, timer, guest });
    });
    try {
      const ip = request.headers.get('CF-Connecting-IP') || '';
      ws.send(JSON.stringify(guest ? { id, ip, guest: true, local: sameNet(ip, await this.ctx.storage.get('ip')), body } : { id, ip, ...(phone ? { phone } : {}), token: request.headers.get('X-Session') || '', body }));
    } catch {
      this.settle(id, null);
    }
    const text = await answer;
    // 504: الطلب اتبعت ومجاش رد، فممكن يكون اتنفذ
    return text === null ? reply(504, { unknown: true }) : new Response(text, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  settle(id, text) {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(id);
    p.resolve(text);
  }

  // رد الكافيه بييجي حتت: { id, last, data }
  webSocketMessage(_ws, message) {
    const { id, last, data } = JSON.parse(message);
    const p = this.pending.get(id);
    if (!p) return;
    p.parts.push(data);
    if (last) this.settle(id, p.parts.join(''));
  }

  webSocketClose(ws) {
    for (const [id, p] of this.pending) if (p.ws === ws) this.settle(id, null);
  }

  webSocketError(ws) { this.webSocketClose(ws); }
}
