// الجهاز البعيد: نفس شكل api بس كل عملية بتتنفذ على جهاز الكافيه عن طريق الوسيط
const PREFIX = 'JP1-';
const PRINTERS = ['cashierPrinter', 'kitchenPrinter', 'a4Printer'];
const fail = (message) => { throw Object.assign(new Error(message), { userMessage: message }); };

const makeCode = ({ relay, id, secret }) => PREFIX + Buffer.from([relay.replace(/\/+$/, ''), id, secret].join('|')).toString('base64url');
function readCode(code) {
  const text = String(code || '').replace(/\s+/g, '');
  const [relay, id, secret] = text.startsWith(PREFIX) ? Buffer.from(text.slice(PREFIX.length), 'base64url').toString('utf8').split('|') : [];
  // https بس، علشان الباسورد ميعديش مكشوف (localhost للتجربة)
  if (!/^(https:\/\/[a-z0-9.-]+(:\d+)?|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?)$/i.test(relay || '') || !/^[a-f0-9]{32}$/.test(id || '') || !/^[a-f0-9]{64}$/.test(secret || '')) fail('كود الاتصال مش مظبوط — انسخه كامل من جهاز الكافيه');
  return { relay, id, secret };
}

const OFFLINE = 'جهاز الكافيه مقفول أو نته فاصل. العملية دي متسجلتش';
const UNKNOWN = 'الكافيه مردش. لو كنت بتسجل حاجة، راجعها قبل ما تكررها علشان متتسجلش مرتين';

function createRemote({ code, printers = {}, savePrinters = () => {}, timeout = 45000, fetcher = fetch }) {
  const { relay, id, secret } = readCode(code);
  let user = null;
  let token = '';
  let online = null;
  let problem = '';

  async function send(name, args) {
    let response;
    let out;
    try {
      response = await fetcher(`${relay}/c/${id}`, {
        method: 'POST', signal: AbortSignal.timeout(timeout),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}`, 'X-Session': token },
        body: JSON.stringify({ name, args }),
      });
      out = await response.json();
    } catch (e) {
      online = false;
      // العنوان متفتحش أصلاً: الطلب مخرجش من الجهاز
      const never = /ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ENETUNREACH/.test(String(e?.cause?.code || ''));
      problem = never ? 'مفيش نت على الجهاز ده. العملية دي متسجلتش' : UNKNOWN;
      fail(problem);
    }
    if (!response.ok) {
      online = false;
      problem = response.status === 403 || response.status === 404 ? 'كود الاتصال اتغير أو اتوقف — اطلب الكود الجديد من صاحب الكافيه'
        : response.status === 503 && out.offline ? OFFLINE
        : response.status === 413 ? 'الملف أو الصورة أكبر من المسموح'
        : response.status === 429 ? 'الاستخدام المجاني بتاع النهارده خلص — هيرجع يشتغل بكرة. الكافيه نفسه شغال عادي' : UNKNOWN;
      fail(problem);
    }
    online = true;
    problem = '';
    if (out.error) {
      if (out.error === 'سجّل الدخول الأول') { token = ''; user = null; }
      fail(out.error);
    }
    if (out.token) token = out.token;
    return out.data;
  }

  async function call(name, args = {}) {
    if (name === 'saveSettings') {
      const mine = Object.fromEntries(PRINTERS.filter((k) => k in args).map((k) => [k, String(args[k] ?? '')]));
      if (Object.keys(mine).length) { Object.assign(printers, mine); savePrinters({ ...printers }); }
      const rest = Object.fromEntries(Object.entries(args).filter(([k]) => !PRINTERS.includes(k)));
      return Object.keys(rest).length ? send(name, rest) : undefined;
    }
    // الخروج بيتم على الجهاز ده حتى لو النت فاصل
    if (name === 'logout') { const done = send(name, args).catch(() => {}); user = null; token = ''; return void await done; }
    const data = await send(name, args);
    if (name === 'login') user = data;
    if (name === 'status') user = data.user;
    // الطابعات بتاعة الجهاز ده، مش بتاعة الكافيه
    if (name === 'settings') return { ...data, ...Object.fromEntries(PRINTERS.map((k) => [k, printers[k] || ''])) };
    return data;
  }

  return {
    call,
    currentUser: () => user,
    can: (feature) => ['owner', 'programmer'].includes(user?.role) || !!user?.features?.includes(feature),
    log: (action, details) => send('remoteLog', { action, details }).catch(() => {}),
    state: () => ({ online, problem }),
  };
}
module.exports = { createRemote, makeCode, readCode };
