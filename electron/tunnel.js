// جهاز الكافيه: اتصال واحد خارج للوسيط، وكل طلب من بعيد بيتنفذ هنا بنفس الصلاحيات
const crypto = require('node:crypto');
const { explain } = require('./errors');

const PART = 200000; // حجم حتة الرد الواحدة (حروف)
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

// مفتاح كود الفريق اللي في الـ QR: من سر الكافيه، فكود الاتصال الجديد بيوقفه هو كمان
const phoneKey = (secret) => sha(`phone:${secret}`);

function openTunnel({ relay, id, hostKey, secret, gate, staff = true, guest = false, phones = false, Socket = globalThis.WebSocket, beat = 30000, retry = 2000 }) {
  let ws = null;
  let stopped = false;
  let timer = null;
  let heart = null;
  let delay = retry;
  let error = '';

  async function answer(socket, text) {
    const { id: request, ip, token, body, guest: visitor, phone } = JSON.parse(text);
    let out;
    let asked = '';
    try {
      const { name, args } = JSON.parse(body);
      asked = String(name || '');
      if (visitor ? !guest : phone ? !phones : !staff) throw { userMessage: 'الخدمة دي مقفولة دلوقتي' };
      out = visitor ? await gate.handleGuest(asked, args || {}) : await gate.handleRemote(ip, token, asked, args || {}, !!phone);
    } catch (e) {
      if (!e.userMessage) console.error(e);
      out = { error: explain(e, asked) };
    }
    const all = JSON.stringify(out);
    if (socket.readyState !== 1) return;
    for (let i = 0; i === 0 || i < all.length; i += PART) socket.send(JSON.stringify({ id: request, last: i + PART >= all.length, data: all.slice(i, i + PART) }));
  }

  function connect() {
    if (stopped) return;
    let alive = true;
    let socket;
    const lost = () => {
      if (ws !== socket) return;
      ws = null;
      clearInterval(heart);
      if (stopped) return;
      // بيستنى أكتر كل مرة، لحد دقيقتين
      timer = setTimeout(connect, delay);
      timer.unref?.();
      delay = Math.min(delay * 2, 120000);
    };
    try {
      socket = new Socket(`${relay.replace(/^http/, 'ws').replace(/\/+$/, '')}/host/${id}`, { headers: { Authorization: `Bearer ${hostKey}`, ...(phones ? { 'X-Phone': sha(phoneKey(secret)) } : {}), 'X-Code': sha(staff ? secret : crypto.randomBytes(32).toString('hex')), 'X-Guest': guest ? '1' : '0' } });
    } catch (e) {
      error = 'عنوان الوسيط مكتوب غلط';
      return;
    }
    ws = socket;
    socket.addEventListener('open', () => {
      delay = retry;
      error = '';
      heart = setInterval(() => {
        if (!alive) { socket.close(); lost(); return; }
        alive = false;
        socket.send('ping');
      }, beat);
      heart.unref?.();
    });
    socket.addEventListener('message', (e) => {
      alive = true;
      if (e.data !== 'pong') answer(socket, e.data).catch((x) => console.error(x));
    });
    socket.addEventListener('close', lost);
    socket.addEventListener('error', () => { error = 'مش قادر يوصل للوسيط — اتأكد من النت'; lost(); });
  }
  connect();
  return {
    status: () => ({ on: true, connected: ws?.readyState === 1, error: ws?.readyState === 1 ? '' : error }),
    close() { stopped = true; clearTimeout(timer); clearInterval(heart); ws?.close(); },
  };
}
module.exports = { openTunnel, sha, phoneKey };
