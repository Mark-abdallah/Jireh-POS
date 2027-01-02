// على التابلت مفيش Electron: نفس الواجهة بس عن طريق شبكة الكافيه
export const isTablet = !window.pos;
// كود الفريق من أي مكان: الصفحة على الوسيط، ورقم الكافيه ومفتاحه بعد # فمبيتبعتوش مع طلب الصفحة
const [, cafe, key] = window.location.hash.match(/^#([a-f0-9]{32})\.([a-f0-9]{64})$/) || [];
export const isFar = isTablet && (!!cafe || /\/team(\.html)?$/.test(window.location.pathname));

// الطلبات اللي الشاشة بتكررها لوحدها كل كام ثانية: على النت كل ربع دقيقة كفاية، وأي عملية تانية بتجدد الكل
const POLLED = new Set(['openOrders', 'eventsToday', 'guestRequests', 'guestPing', 'alerts', 'waiterCalls']);
const seen = new Map();

const printed = new Map(); // التيكت اللي السيرفر طبعه مع العملية نفسها: الشاشة متطبعوش تاني

async function send(name, args) {
  const headers = { 'Content-Type': 'application/json' };
  const token = sessionStorage.getItem('token') || '';
  if (!isFar) return (await fetch('/api', { method: 'POST', headers: { ...headers, Authorization: token }, body: JSON.stringify({ name, args }) })).json();
  if (!cafe) throw new Error('صوّر كود دخول الفريق من جهاز الكافيه');
  const response = await fetch(`/p/${cafe}`, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${key}`, 'X-Session': token }, body: JSON.stringify({ name, args }) });
  if (response.ok) return response.json();
  throw new Error({ 403: 'الكود ده اتغير أو اتقفل — خد كود دخول الفريق الجديد من جهاز الكافيه', 404: 'الكود ده مش صالح — صوّر كود دخول الفريق تاني', 413: 'الملف أو الصورة أكبر من المسموح', 429: 'الاستخدام المجاني بتاع النهارده خلص — هيرجع يشتغل بكرة. الكافيه نفسه شغال عادي', 503: 'جهاز الكافيه مقفول أو نته فاصل. العملية دي متسجلتش' }[response.status] || 'الكافيه مردش. لو كنت بتسجل حاجة، راجعها قبل ما تكررها علشان متتسجلش مرتين');
}

if (isTablet) {
  window.pos = {
    remote: true,
    call: async (name, args) => {
      if (name === 'connection') return { mode: 'tablet' };
      if (name === 'print' && args?.kind === 'kitchen' && Date.now() - printed.get(args.orderId) < 5000) { printed.delete(args.orderId); return null; }
      const old = isFar && POLLED.has(name) && seen.get(name);
      if (old && (document.hidden || Date.now() - old.at < 15000)) return JSON.parse(old.text);
      if (!POLLED.has(name)) seen.clear();
      if (name === 'printers') return []; // شاشة الإعدادات بتفتح من غير رسالة غلط
      // الملفات والطابعات والأكواد على جهاز الكاشير بس
      if (['exportReport', 'backup', 'importSheet', 'network', 'qrCodes', 'printQr', 'openQr', 'photoQr', 'exportCount', 'importCount', 'exportRecipes', 'readRecipes', 'exportSales', 'exportTable', 'remoteAccess', 'saveRemoteAccess', 'connectTo', 'openCopy', 'licenseInfo', 'renewLicense'].includes(name)) {
        throw new Error('العملية دي من جهاز الكاشير بس');
      }
      let reply;
      try {
        reply = await send(name, args);
      } catch (e) {
        if (/[\u0621-\u064A]/.test(e.message)) throw e;
        throw new Error(isFar ? 'مفيش نت على الموبايل. لو كنت بتسجل حاجة، راجعها قبل ما تكررها' : 'مفيش اتصال بجهاز الكاشير — اتأكد من الواي فاي');
      }
      if (reply.error) {
        // الجلسة انتهت (البرنامج اتقفل واتفتح): ارجع لشاشة الدخول
        if (reply.error === 'سجّل الدخول الأول') { sessionStorage.removeItem('token'); location.reload(); }
        throw new Error(reply.error);
      }
      if (reply.token) sessionStorage.setItem('token', reply.token);
      if (name === 'logout') sessionStorage.removeItem('token');
      if (POLLED.has(name)) seen.set(name, { at: Date.now(), text: JSON.stringify(reply.data) });
      else seen.clear();
      if (!isFar && (name === 'sendKitchen' || (name === 'decideGuest' && reply.data?.order))) printed.set(reply.data.order.id, Date.now());
      return reply.data;
    },
  };
}
