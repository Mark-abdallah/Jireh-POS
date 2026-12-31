// الجهاز ده شغال إزاي: الجهاز الأساسي للكافيه، ولا متوصل بيه من بعيد. الأسرار مشفرة بحساب ويندوز
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// عنوان الوسيط بعد ما يتنشر على حساب Cloudflare. ممكن يتغير من شاشة «الدخول من بعيد»
const RELAY = 'https://jireh-relay.jireh-pos.workers.dev';

function createStore(dir, safe) {
  const file = path.join(dir, 'connection.json');
  const read = () => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
  };
  const save = (values) => {
    const next = { ...read(), ...values };
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2));
    fs.renameSync(`${file}.tmp`, file);
    return next;
  };
  const seal = (text) => {
    if (!safe.isEncryptionAvailable()) throw Object.assign(new Error(), { userMessage: 'الويندوز مش سامح بحفظ الأسرار مشفرة على الجهاز ده' });
    return safe.encryptString(String(text)).toString('base64');
  };
  const open = (text) => {
    try { return text ? safe.decryptString(Buffer.from(text, 'base64')) : ''; } catch { return ''; }
  };
  // هوية الكافيه عند الوسيط: بتتعمل مرة واحدة، وكود الاتصال (secret) بس هو اللي بيتغير
  function host(fresh = false) {
    const h = read().host || {};
    const had = h.id && open(h.key) && open(h.secret);
    const next = { on: !!h.on, id: had ? h.id : crypto.randomBytes(16).toString('hex'), key: had ? h.key : seal(crypto.randomBytes(32).toString('hex')), secret: had && !fresh ? h.secret : seal(crypto.randomBytes(32).toString('hex')), relay: h.relay || '' };
    if (!had || fresh) save({ host: next });
    return { on: next.on, id: next.id, hostKey: open(next.key), secret: open(next.secret), relay: next.relay || process.env.JIREH_RELAY || RELAY };
  }
  return { read, save, seal, open, host, setHost: (values) => { host(); save({ host: { ...read().host, ...values } }); } };
}
module.exports = { createStore, RELAY };
