// الوسيط: بيوصّل الأجهزة البعيدة بجهاز الكافيه. مبيخزنش داتا، بس بصمة المفاتيح
const encoder = new TextEncoder();
const digest = async (text) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const bearer = (request) => (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
const MAX_BODY = 1000000;

export default {
  async fetch(request, env) {
    const [, kind, id] = new URL(request.url).pathname.match(/^\/(host|c)\/([a-f0-9]{32})$/) || [];
    if (!kind || !/^[a-f0-9]{64}$/.test(bearer(request))) return reply(404, { error: 'not found' });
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
    return new URL(request.url).pathname.startsWith('/host/') ? this.host(request) : this.client(request);
  }

  async host(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return reply(426, { error: 'websocket only' });
    const code = request.headers.get('X-Code') || '';
    if (!/^[a-f0-9]{64}$/.test(code)) return reply(400, { error: 'bad code' });
    const key = await digest(bearer(request));
    const known = await this.ctx.storage.get('host');
    if (known && known !== key) return reply(403, { error: 'forbidden' });
    // جهاز الكافيه بيبعت بصمة كود الاتصال، فالكود الجديد بيوقف القديم فورًا
    await this.ctx.storage.put({ host: key, code });
    const { 0: outside, 1: inside } = new WebSocketPair();
    for (const old of this.ctx.getWebSockets()) old.close(4000, 'replaced');
    this.ctx.acceptWebSocket(inside);
    return new Response(null, { status: 101, webSocket: outside });
  }

  async client(request) {
    if (request.method !== 'POST') return reply(405, { error: 'post only' });
    const code = await this.ctx.storage.get('code');
    if (!code || code !== await digest(bearer(request))) return reply(403, { error: 'forbidden' });
    if (Number(request.headers.get('Content-Length')) > MAX_BODY) return reply(413, { error: 'too large' });
    const body = await request.text();
    if (body.length > MAX_BODY) return reply(413, { error: 'too large' });
    // جهاز الكافيه مقفول أو نته فاصل: الطلب موصلش أكيد
    const ws = this.ctx.getWebSockets().find((s) => s.readyState === 1);
    if (!ws) return reply(503, { offline: true });
    const id = crypto.randomUUID();
    const answer = new Promise((resolve) => {
      const timer = setTimeout(() => this.settle(id, null), this.wait);
      this.pending.set(id, { resolve, parts: [], ws, timer });
    });
    try {
      ws.send(JSON.stringify({ id, ip: request.headers.get('CF-Connecting-IP') || '', token: request.headers.get('X-Session') || '', body }));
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
