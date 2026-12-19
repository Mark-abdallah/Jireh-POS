// أداة صاحب البرنامج لإصدار أكواد التفعيل. مش بتتشحن مع البرنامج.
//   node tools/license.js keygen                                  ← مرة واحدة بس: يعمل المفتاح الخاص
//   node tools/license.js issue "اسم المحل" XXXX-XXXX-XXXX-XXXX      ← ترخيص دايم لجهاز
//   node tools/license.js issue "اسم المحل" XXXX-XXXX-XXXX-XXXX 2027-12-31   ← ترخيص لحد تاريخ
//   node tools/license.js list                                    ← كل الأكواد اللي اتطلعت
// المفتاح الخاص في license-keys/private.pem — لو ضاع مش هتقدر تطلّع أكواد للنسخ المتباعة. خلّي منه نسخة في مكان آمن.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { sign, decode, parseCode, verify } = require('../electron/license');

const dir = path.join(__dirname, '..', 'license-keys');
const privateFile = path.join(dir, 'private.pem');
const logFile = path.join(dir, 'issued.csv');
const libFile = path.join(__dirname, '..', 'electron', 'license.js');
const [command, ...args] = process.argv.slice(2);
const stop = (message) => { console.error(message); process.exit(1); };

if (command === 'keygen') {
  if (fs.existsSync(privateFile)) stop('في مفتاح خاص بالفعل — عمل مفتاح جديد هيبوّظ كل الأكواد القديمة. لو متأكد امسح license-keys/private.pem الأول.');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(privateFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).trim();
  const lib = fs.readFileSync(libFile, 'utf8').replace(/const PUBLIC_KEY = `[\s\S]*?`;/, `const PUBLIC_KEY = \`${pub}\`;`);
  fs.writeFileSync(libFile, lib);
  console.log('✔ اتعمل المفتاح الخاص في license-keys/private.pem والمفتاح العام اتحط في electron/license.js');
} else if (command === 'issue') {
  const [shop, machine, expires] = args;
  if (!shop || !parseCode(machine || '')) stop('الاستخدام: node tools/license.js issue "اسم المحل" XXXX-XXXX-XXXX-XXXX [YYYY-MM-DD]');
  if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) stop('التاريخ لازم يكون YYYY-MM-DD');
  if (!fs.existsSync(privateFile)) stop('مفيش مفتاح خاص — شغّل keygen الأول');
  const privateKey = crypto.createPrivateKey(fs.readFileSync(privateFile));
  const payload = { v: 1, shop, machine: machine.toUpperCase(), issued: new Date().toISOString().slice(0, 10), expires: expires || null };
  const key = sign(payload, privateKey);
  // نتأكد إن الكود بيتقري بالمفتاح العام اللي جوه البرنامج
  const parts = parseCode(machine);
  if (!verify(key, parts).ok) stop('الكود مش بيتطابق مع المفتاح العام اللي في electron/license.js');
  fs.appendFileSync(logFile, `${payload.issued},"${shop.replace(/"/g, '""')}",${payload.machine},${payload.expires || 'دايم'},${key}\n`);
  console.log(`\nكود التفعيل لـ ${shop}${expires ? ` (لحد ${expires})` : ' (دايم)'}:\n\n${key}\n`);
} else if (command === 'list') {
  console.log(fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : 'لسه مفيش أكواد');
} else if (command === 'show') {
  console.log(decode(args[0]) || 'كود غلط');
} else {
  stop('الأوامر: keygen | issue "اسم المحل" كود-الجهاز [تاريخ] | list | show كود');
}
