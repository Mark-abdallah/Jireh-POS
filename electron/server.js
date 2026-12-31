// سيرفر محلي على شبكة المحل: كل حساب يدخل من موبايله أو التابلت بجلسة لوحده،
// والصلاحيات هي هي بتاعة البرنامج. الطباعة والملفات من جهاز الكاشير بس
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { explain } = require('./errors');

// عمليات مينفعش تتعمل من برّه: أول تشغيل، والإعدادات (بتعيد تشغيل السيرفر نفسه)
const DENIED = new Set(['setup', 'saveSettings']);
const LIMITED = new Set(['uploadSlot', 'attendanceState', 'punch', 'portal', 'requestLeave', 'decideLeave', 'cancelLeave', 'leaveFile']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
const IDLE = 12 * 60 * 60 * 1000;
// إعدادات خاصة بجهاز الكافيه نفسه: متتغيرش من بعيد
const LOCAL_SETTINGS = ['cashierPrinter', 'kitchenPrinter', 'a4Printer', 'port', 'hostIp', 'tablets', 'guestOnline'];
const TICKETS = new Set(['kitchen', 'void', 'remake']);

// البوابة: الجلسات والمحاولات الغلط واحدة سواء الطلب جاي من الواي فاي أو من النت
function createGate({ api, printKitchen, printTicket }) {
  const hits = new Map(); // تحديد عدد المحاولات من نفس الجهاز
  function limit(key, max, message) {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < 60000);
    if (recent.length >= max) throw { userMessage: message };
    recent.push(now);
    hits.set(key, recent);
  }

  // الزبون والحضور: من غير دخول، وكل عملية بتتحقق من كود الترابيزة أو رقم الموظف
  async function handlePublic(ip, name, args) {
    if (!Object.hasOwn(api.public, name)) throw { userMessage: 'عملية غير معروفة' };
    if (name === 'guestOrder') limit(`order:${ip}`, args?.table === 0 ? 15 : 4, 'استنى دقيقة قبل ما تطلب تاني');
    if (name === 'callWaiter') limit(`call:${ip}`, 4, 'النداء وصل — استنى دقيقة قبل ما تنادي تاني');
    if (name === 'askBill') limit(`bill:${ip}`, 4, 'طلب الحساب وصل — استنى دقيقة');
    if (name === 'sendReview') limit(`review:${ip}`, 10, 'استنى دقيقة وجرّب تاني');
    if (LIMITED.has(name)) limit(`pin:${ip}`, 20, 'محاولات كتير — استنى دقيقة');
    // أي طلب من موبايل زبون (واي فاي أو باقة) بيستنى الكاشير، إلا لو الموافقة مقفولة من الإعدادات.
    // التيك أواي (صفر) دايماً بموافقة، لأن الكود واحد لكل الناس
    if (name === 'guestOrder' && (api.guestApproval() || args?.table === 0)) return { data: api.public.guestRequest(args) };
    const data = api.public[name](args);
    if (name !== 'guestOrder') return { data };
    try {
      await printKitchen(data.order, data.items);
    } catch (e) {
      console.error(e);
    }
    return { data: { ok: true } };
  }

  // الزبون من كود الترابيزة عن طريق النت: المنيو والطلب بس.
  async function handleGuest(name, args) {
    if (!['names', 'guestMenu', 'guestOrder', 'guestStatus', 'callWaiter', 'waiterStatus', 'askBill', 'reviewForm', 'sendReview'].includes(name)) throw { userMessage: 'عملية غير معروفة' };
    // ناس كتير بيطلعوا بنفس العنوان من شركة الموبايل، فالعدد محسوب على الترابيزة
    const from = `table:${Number(args.table)}:${String(args.key || '').slice(0, 20)}`;
    return handlePublic(from, name, args);
  }

  const sessions = new Map(); // token → { session, seen }
  const failures = new Map(); // ip → { count, until }
  let wrong = []; // كل محاولات الدخول الغلط من بعيد، من أي عنوان

  // من بعيد (عن طريق النت): لازم الحساب يكون معاه صلاحية «الدخول من بعيد»
  async function handleRemote(ip, token, name, args) {
    const entry = sessions.get(token);
    if (entry && !entry.remote) throw { userMessage: 'سجّل الدخول الأول' };
    if (name === 'login') {
      wrong = wrong.filter((t) => Date.now() - t < 600000);
      if (wrong.length >= 30) throw { userMessage: 'محاولات كتير غلط من بعيد — استنى 10 دقايق' };
      let out;
      try {
        out = await handle(`remote:${ip}`, '', name, args, true);
      } catch (e) {
        wrong.push(Date.now());
        throw e;
      }
      const fresh = sessions.get(out.token);
      if (!fresh.session.can('remote')) {
        fresh.session.call('logout', {});
        sessions.delete(out.token);
        throw { userMessage: 'الحساب ده مش مسموح له يدخل من بعيد — صاحب البيزنس يقدر يفتحها من الصلاحيات' };
      }
      fresh.name = out.data.name;
      return out;
    }
    if (name === 'status') {
      const out = await handle(ip, token, name, args, true);
      const allowed = new Set(api.usersWith('remote'));
      return { data: { ...out.data, users: out.data.users.filter((u) => allowed.has(u.name)) } };
    }
    if (name === 'names') return handle(ip, token, name, args, true);
    if (!entry) throw { userMessage: 'سجّل الدخول الأول' };
    if (!entry.session.can('remote')) {
      sessions.delete(token);
      throw { userMessage: 'سجّل الدخول الأول' };
    }
    entry.seen = Date.now();
    // تيكت المطبخ بيتطبع في الكافيه مهما كان مين طلبه
    if (name === 'print') {
      if (!TICKETS.has(args.kind)) throw { userMessage: 'العملية دي من جهاز الكافيه بس' };
      const order = entry.session.call('order', { id: args.orderId });
      const items = (Array.isArray(args.items) ? args.items : []).slice(0, 100);
      await printTicket(order, items, args.kind);
      return { data: null };
    }
    if (name === 'remoteLog') {
      entry.session.log(String(args.action || '').slice(0, 60), String(args.details || '').slice(0, 200));
      return { data: null };
    }
    if (name === 'saveSettings') return { data: entry.session.call(name, Object.fromEntries(Object.entries(args).filter(([k]) => !LOCAL_SETTINGS.includes(k)))) };
    return handle(ip, token, name, args, true);
  }

  async function handle(ip, token, name, args, remote = false) {
    if (DENIED.has(name) || !api.has(name)) throw { userMessage: 'العملية دي من جهاز الكاشير بس' };
    for (const [key, value] of sessions) if (Date.now() - value.seen > IDLE) sessions.delete(key);

    const entry = sessions.get(token);
    if (entry && !!entry.remote !== remote) throw { userMessage: 'سجّل الدخول الأول' };
    const session = entry?.session ?? api.createSession(remote ? 'عن بعد' : undefined);
    if (entry) entry.seen = Date.now();

    if (name === 'login') {
      const bad = failures.get(ip);
      if (bad && bad.count >= 5 && Date.now() < bad.until) throw { userMessage: 'محاولات كتير غلط — استنى دقيقة' };
      try {
        const user = session.call('login', args);
        failures.delete(ip);
        const fresh = crypto.randomBytes(24).toString('hex');
        sessions.set(fresh, { session, seen: Date.now(), remote });
        return { data: user, token: fresh };
      } catch (e) {
        failures.set(ip, { count: (bad && Date.now() < bad.until ? bad.count : 0) + 1, until: Date.now() + 60000 });
        throw e;
      }
    }

    const data = session.call(name, args);
    if (name === 'status') data.needsSetup = false;
    if (name === 'logout') sessions.delete(token);
    // التيكت بيتطبع من جهاز الكاشير، مش من التابلت
    // (الجهاز البعيد بيطلب التيكت بنفسه بعدها زي جهاز الكاشير)
    if ((name === 'sendKitchen' || (name === 'decideGuest' && data.order)) && !remote) {
      try {
        await printKitchen(data.order, data.items);
      } catch (e) {
        console.error(e);
        data.printError = true;
      }
    }
    return { data };
  }

  return {
    handle, handlePublic, handleRemote, handleGuest,
    // مين داخل من بعيد دلوقتي (آخر حركة في خلال دقيقتين)
    online: () => [...sessions.values()].filter((s) => s.remote && Date.now() - s.seen < 120000).map((s) => ({ name: s.name, at: s.seen })),
    dropRemote() { for (const [key, s] of sessions) if (s.remote) sessions.delete(key); },
  };
}

function createServer({ api, dist, printKitchen, gate = createGate({ api, printKitchen }) }) {
  const { handle, handlePublic } = gate;

  const zipped = new Map();
  function serveFile(req, res) {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(dist, url === '/' ? 'index.html' : url);
    if (!file.startsWith(path.join(dist, path.sep))) return res.writeHead(403).end();
    const type = path.extname(file);
    const headers = { 'Content-Type': TYPES[type] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' };
    // ملفات assets اسمها بيتغير مع كل نسخة، فالموبايل بيحفظها ومينزلهاش تاني
    if (path.dirname(file) === path.join(dist, 'assets')) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    // الكلام والأكواد بتتبعت مضغوطة (ربع الحجم)، وبتتضغط مرة واحدة بس
    const zip = ['.html', '.js', '.css'].includes(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (zip) Object.assign(headers, { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    if (zip && zipped.has(file)) return res.writeHead(200, headers).end(zipped.get(file));
    return fs.readFile(file, (error, content) => {
      if (error) return res.writeHead(404).end();
      if (!zip) return res.writeHead(200, headers).end(content);
      return zlib.gzip(content, (bad, small) => {
        if (bad) return res.writeHead(500).end();
        zipped.set(file, small);
        return res.writeHead(200, headers).end(small);
      });
    });
  }

  return http.createServer((req, res) => {
    if (req.method === 'GET') {
      try { return serveFile(req, res); } catch { return res.writeHead(400).end(); }
    }
    if (req.method !== 'POST' || !['/api', '/api/public'].includes(req.url) || !String(req.headers['content-type']).startsWith('application/json')) return res.writeHead(404).end();
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 700000) req.destroy();
    });
    req.on('end', async () => {
      let reply;
      let asked = '';
      try {
        const { name, args } = JSON.parse(body);
        asked = name;
        const ip = req.socket.remoteAddress;
        reply = req.url === '/api/public'
          ? await handlePublic(ip, name, args || {})
          : await handle(ip, String(req.headers.authorization || ''), name, args || {});
      } catch (e) {
        if (!e.userMessage) console.error(e);
        reply = { error: explain(e, asked) };
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(reply));
    });
    return undefined;
  });
}

module.exports = { createServer, createGate };
