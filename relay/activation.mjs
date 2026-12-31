// طلبات التفعيل: الجهاز الجديد بيبعت كوده، وصاحب البرنامج بيوافق من Telegram، والجهاز بياخد كود التفعيل لوحده.
// الأسرار (npm run phone-setup بيحطها): BOT_TOKEN، OWNER_ID، HOOK_SECRET، LICENSE_KEY
const HOUR = 3600000;
const PER_IP = 5; // طلبات جديدة في الساعة من نفس النت
const PER_HOUR = 30; // من كل الناس، علشان الموبايل ميتملاش رسايل
const AGAIN = 5 * 60000; // بعد الرفض
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const cleanName = (v) => String(v || '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 60);
const MACHINE = /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/;

// نفس شكل الكود اللي في electron/license.js
export async function signLicense(payload, privateKey) {
  const der = Uint8Array.from(atob(String(privateKey).replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign']);
  const body = new TextEncoder().encode(JSON.stringify(payload));
  return `${b64url(body)}.${b64url(new Uint8Array(await crypto.subtle.sign('Ed25519', key, body)))}`;
}

export class Activation {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.method !== 'POST') return reply(405, { error: 'post only' });
    const { BOT_TOKEN, OWNER_ID, HOOK_SECRET, LICENSE_KEY } = this.env;
    if (!BOT_TOKEN || !OWNER_ID || !HOOK_SECRET || !LICENSE_KEY) return reply(503, { error: 'not ready' });
    const hook = new URL(request.url).pathname === '/a/telegram';
    if (hook && request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== HOOK_SECRET) return reply(403, { error: 'forbidden' });
    const text = await request.text();
    if (text.length > (hook ? 100000 : 1000)) return reply(413, { error: 'too large' });
    let body;
    try { body = JSON.parse(text); } catch { return reply(400, { error: 'bad request' }); }
    if (!body || typeof body !== 'object') return reply(400, { error: 'bad request' });
    return hook ? this.answer(body) : this.ask(body, request.headers.get('CF-Connecting-IP') || '');
  }

  async telegram(method, values) {
    const r = await fetch(`https://api.telegram.org/bot${this.env.BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`telegram ${method} ${r.status}`);
    return r.json();
  }

  // من غير اسم: سؤال عن الحالة بس. باسم: طلب جديد لو مفيش طلب
  async ask(body, ip) {
    const machine = String(body.machine || '');
    if (!MACHINE.test(machine) || machine === '0000-0000-0000-0000') return reply(400, { error: 'bad machine' });
    const id = `m:${machine}`;
    const old = await this.ctx.storage.get(id);
    const now = Date.now();
    const name = cleanName(body.name);
    if (old && (old.state !== 'rejected' || !name || now - old.at < AGAIN)) return reply(200, { state: old.state, key: old.key });
    if (!name) return reply(200, { state: 'none' });
    const recent = ((await this.ctx.storage.get('recent')) || []).filter((r) => now - r.at < HOUR);
    if (recent.length >= PER_HOUR || recent.filter((r) => r.ip === ip).length >= PER_IP) return reply(429, { error: 'too many' });
    // بيتسجل قبل الإرسال، علشان طلبين مع بعض ميبعتوش رسالتين
    await this.ctx.storage.put({ [id]: { state: 'waiting', name, at: now }, recent: [...recent, { ip, at: now }] });
    try {
      await this.telegram('sendMessage', {
        chat_id: this.env.OWNER_ID,
        text: `🔔 طلب تفعيل Jireh POS\n\nالاسم: ${name}\nكود الجهاز: ${machine}`,
        reply_markup: { inline_keyboard: [[{ text: '✅ موافق', callback_data: `y:${machine}` }, { text: '❌ رفض', callback_data: `n:${machine}` }]] },
      });
    } catch (e) {
      console.error(e.message);
      if (old) await this.ctx.storage.put({ [id]: old });
      else await this.ctx.storage.delete(id);
      return reply(502, { error: 'not sent' });
    }
    return reply(200, { state: 'waiting' });
  }

  // زرار موافق أو رفض. من حساب صاحب البرنامج بس
  async answer({ callback_query: press }) {
    const [, choice, machine] = String(press?.data || '').match(/^([yn]):([0-9A-F-]{19})$/) || [];
    if (!choice || String(press.from?.id) !== String(this.env.OWNER_ID)) return reply(200, {});
    const id = `m:${machine}`;
    const row = await this.ctx.storage.get(id);
    let note = 'الطلب ده اترد عليه قبل كده';
    if (row?.state === 'waiting') {
      try {
        const next = { ...row, state: choice === 'y' ? 'approved' : 'rejected', at: Date.now() };
        if (choice === 'y') next.key = await signLicense({ v: 1, shop: row.name, machine, issued: new Date().toISOString().slice(0, 10), expires: null }, this.env.LICENSE_KEY);
        await this.ctx.storage.put({ [id]: next });
        note = choice === 'y' ? '✅ اتوافق عليه — الجهاز هيفتح لوحده' : '❌ اترفض';
      } catch (e) {
        console.error(e.message);
        await this.telegram('answerCallbackQuery', { callback_query_id: press.id, text: 'مفتاح التفعيل على الوسيط فيه مشكلة — شغّل أداة التجهيز تاني', show_alert: true }).catch(() => {});
        return reply(200, {});
      }
    }
    // القرار اتحفظ خلاص، فلو الرسالة متعدلتش مش مشكلة
    await this.telegram('answerCallbackQuery', { callback_query_id: press.id, text: note }).catch(() => {});
    if (press.message) await this.telegram('editMessageText', { chat_id: press.message.chat.id, message_id: press.message.message_id, text: `${press.message.text || machine}\n\n${note}` }).catch(() => {});
    return reply(200, {});
  }
}
