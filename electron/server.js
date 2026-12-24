// سيرفر محلي على شبكة المحل: كل حساب يدخل من موبايله أو التابلت بجلسة لوحده،
// والصلاحيات هي هي بتاعة البرنامج. الطباعة والملفات من جهاز الكاشير بس
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { explain } = require('./errors');

// عمليات مينفعش تتعمل من برّه: أول تشغيل، والإعدادات (بتعيد تشغيل السيرفر نفسه)
const DENIED = new Set(['setup', 'saveSettings']);
const LIMITED = new Set(['uploadSlot', 'attendanceState', 'punch', 'portal', 'requestLeave', 'decideLeave', 'cancelLeave', 'leaveFile']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
const IDLE = 12 * 60 * 60 * 1000;

function createServer({ api, dist, printKitchen }) {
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
    if (name === 'guestOrder') limit(`order:${ip}`, 4, 'استنى دقيقة قبل ما تطلب تاني');
    if (LIMITED.has(name)) limit(`pin:${ip}`, 20, 'محاولات كتير — استنى دقيقة');
    const data = api.public[name](args);
    if (name !== 'guestOrder') return { data };
    try {
      await printKitchen(data.order, data.items);
    } catch (e) {
      console.error(e);
    }
    return { data: { ok: true } };
  }

  const sessions = new Map(); // token → { session, seen }
  const failures = new Map(); // ip → { count, until }

  async function handle(ip, token, name, args) {
    if (DENIED.has(name) || !api.has(name)) throw { userMessage: 'العملية دي من جهاز الكاشير بس' };
    for (const [key, value] of sessions) if (Date.now() - value.seen > IDLE) sessions.delete(key);

    const entry = sessions.get(token);
    const session = entry?.session ?? api.createSession();
    if (entry) entry.seen = Date.now();

    if (name === 'login') {
      const bad = failures.get(ip);
      if (bad && bad.count >= 5 && Date.now() < bad.until) throw { userMessage: 'محاولات كتير غلط — استنى دقيقة' };
      try {
        const user = session.call('login', args);
        failures.delete(ip);
        const fresh = crypto.randomBytes(24).toString('hex');
        sessions.set(fresh, { session, seen: Date.now() });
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
    if (name === 'sendKitchen') {
      try {
        await printKitchen(data.order, data.items);
      } catch (e) {
        console.error(e);
        data.printError = true;
      }
    }
    return { data };
  }

  function serveFile(req, res) {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(dist, url === '/' ? 'index.html' : url);
    if (!file.startsWith(path.join(dist, path.sep))) return res.writeHead(403).end();
    return fs.readFile(file, (error, content) => {
      if (error) return res.writeHead(404).end();
      return res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' }).end(content);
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

module.exports = { createServer };
