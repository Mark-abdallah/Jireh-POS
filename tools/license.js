// أداة صاحب البرنامج لإصدار أكواد التفعيل. مش بتتشحن مع البرنامج. ليها شباك سهل: «اكواد التفعيل.cmd»
//   node tools/license.js issue "اسم الكافيه" XXXX-XXXX-XXXX-XXXX      ← ترخيص دايم لجهاز
//   node tools/license.js issue "اسم الكافيه" XXXX-XXXX-XXXX-XXXX 2027-12-31   ← ترخيص لحد تاريخ
//   node tools/license.js list                                    ← كل الأكواد اللي اتطلعت
//   node tools/license.js keygen                                  ← مرة واحدة بس: يعمل المفتاح الخاص
// المفتاح الخاص في license-keys/private.pem — لو ضاع مش هتقدر تطلّع أكواد جديدة. خلّي منه نسخة في مكان آمن.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { sign, decode, parseCode, machineCode, verify } = require('../electron/license');

const dir = path.join(__dirname, '..', 'license-keys');
const privateFile = path.join(dir, 'private.pem');
const logFile = path.join(dir, 'issued.csv');
const libFile = path.join(__dirname, '..', 'electron', 'license.js');
const fail = (message) => { throw Object.assign(new Error(message), { userMessage: message }); };
const localDay = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

function issue({ shop, machine, expires }) {
  const name = String(shop || '').trim();
  const parts = parseCode(machine || '');
  if (!name) fail('اكتب اسم العميل');
  if (!parts) fail('كود الجهاز ناقص أو غلط — 16 حرف ورقم زي 1A2B-3C4D-5E6F-7890');
  const until = String(expires || '').trim();
  if (until && (!/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(until)))) fail('التاريخ لازم يكون YYYY-MM-DD');
  if (until && until < localDay()) fail('تاريخ النهاية فات');
  if (!fs.existsSync(privateFile)) fail('المفتاح الخاص مش موجود في license-keys');
  const payload = { v: 1, shop: name, machine: machineCode(parts), issued: localDay(), expires: until || null };
  const key = sign(payload, crypto.createPrivateKey(fs.readFileSync(privateFile)));
  // نتأكد إن الكود بيتقري بالمفتاح العام اللي جوه البرنامج
  if (!verify(key, parts).ok) fail('الكود مش بيتطابق مع المفتاح العام اللي في electron/license.js');
  fs.appendFileSync(logFile, `${payload.issued},"${name.replace(/"/g, '""')}",${payload.machine},${payload.expires || 'دايم'},${key}\n`);
  return { ...payload, key };
}

// الأكواد اللي طلعت قبل كده، الأحدث الأول. البيانات بتتقري من الكود نفسه
function issued() {
  if (!fs.existsSync(logFile)) return [];
  return fs.readFileSync(logFile, 'utf8').split('\n').map((line) => line.trim().split(',').at(-1)).filter(Boolean)
    .map((key) => ({ ...decode(key), key })).filter((r) => r.machine).reverse();
}

function keygen() {
  if (fs.existsSync(privateFile)) fail('في مفتاح خاص بالفعل — عمل مفتاح جديد هيبوّظ كل الأكواد القديمة. لو متأكد امسح license-keys/private.pem الأول.');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(privateFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).trim();
  fs.writeFileSync(libFile, fs.readFileSync(libFile, 'utf8').replace(/const PUBLIC_KEY = `[\s\S]*?`;/, `const PUBLIC_KEY = \`${pub}\`;`));
}

module.exports = { issue, issued };

if (require.main === module) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'keygen') { keygen(); console.log('✔ اتعمل المفتاح الخاص في license-keys/private.pem والمفتاح العام اتحط في electron/license.js'); }
    else if (command === 'issue') {
      const r = issue({ shop: args[0], machine: args[1], expires: args[2] });
      console.log(`\nكود التفعيل لـ ${r.shop}${r.expires ? ` (لحد ${r.expires})` : ' (دايم)'}:\n\n${r.key}\n`);
    } else if (command === 'list') console.log(issued().map((r) => `${r.issued}  ${r.shop}  ${r.machine}  ${r.expires || 'دايم'}`).join('\n') || 'لسه مفيش أكواد');
    else if (command === 'show') console.log(decode(args[0] || '') || 'كود غلط');
    else fail('الأوامر: issue "اسم الكافيه" كود-الجهاز [تاريخ] | list | show كود | keygen');
  } catch (e) { console.error(e.userMessage || e.message); process.exit(1); }
}
