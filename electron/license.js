// ترخيص كل نسخة: البرنامج مش بيشتغل غير على الجهاز اللي اتفعّل عليه.
// كود الجهاز = بصمة الهاردوير (UUID اللوحة الأم) + بصمة ويندوز (MachineGuid).
// كود التفعيل موقّع بالمفتاح الخاص اللي عند صاحب البرنامج بس (tools/license.js)، والبرنامج معاه المفتاح العام يتأكد بيه.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAI00gDztAlQwbhHlC2PgSdwzPqaWowVQ7OHbanmau9Hg=
-----END PUBLIC KEY-----`;

const run = (file, args) => new Promise((resolve) => {
  execFile(file, args, { windowsHide: true, timeout: 15000 }, (error, stdout) => resolve(error ? '' : String(stdout)));
});
const short = (value) => crypto.createHash('sha256').update(`jireh|${value}`).digest('hex').slice(0, 8).toUpperCase();

// UUID اللوحة الأم. بعض الأجهزة الرخيصة بيكون عندها UUID مش حقيقي (كله أصفار أو F) فبنتجاهله
function validUuid(raw) {
  const uuid = String(raw).trim().toUpperCase();
  if (!/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(uuid)) return '';
  // أرقام ثابتة بتيجي مع لوحات كتير من غير ما تتغير
  const FAKE = ['03000200-0400-0500-0006-000700080009', '00020003-0004-0005-0006-000700080009', '12345678-1234-5678-90AB-CDDEEFAABBCC'];
  return new Set(uuid.replace(/-/g, '')).size < 3 || FAKE.includes(uuid) ? '' : uuid;
}

async function readIds() {
  if (process.platform !== 'win32') return { hw: '', mg: '' };
  const [uuid, reg] = await Promise.all([
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_ComputerSystemProduct).UUID']),
    run('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid']),
  ]);
  const hw = validUuid(uuid);
  const mg = (reg.match(/MachineGuid\s+REG_SZ\s+(\S+)/) || [])[1] || '';
  return { hw: hw ? short(hw) : '', mg: mg ? short(mg) : '' };
}

// الكود اللي المحل بيبعته: 8 للهاردوير و8 لويندوز
const machineCode = ({ hw, mg }) => `${hw || '00000000'}-${mg || '00000000'}`.replace(/(\w{4})(\w{4})-(\w{4})(\w{4})/, '$1-$2-$3-$4');
const parseCode = (code) => {
  const clean = String(code).toUpperCase().replace(/[^0-9A-F]/g, '');
  return clean.length === 16 ? { hw: clean.slice(0, 8), mg: clean.slice(8) } : null;
};

const b64 = (buf) => Buffer.from(buf).toString('base64url');

function sign(payload, privateKey) {
  const body = Buffer.from(JSON.stringify(payload));
  return `${b64(body)}.${b64(crypto.sign(null, body, privateKey))}`;
}

function decode(key, publicKey = PUBLIC_KEY) {
  const [body, sig] = String(key).trim().replace(/\s+/g, '').split('.');
  if (!body || !sig) return null;
  try {
    const raw = Buffer.from(body, 'base64url');
    if (!crypto.verify(null, raw, publicKey, Buffer.from(sig, 'base64url'))) return null;
    return JSON.parse(raw.toString('utf8'));
  } catch {
    return null;
  }
}

const back2 = (day) => new Date(Date.parse(`${day}T12:00:00Z`) - 2 * 86400000).toISOString().slice(0, 10);
const today = (now) => new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// التحقق: الهاردوير لازم يطابق. لو الجهاز ملوش UUID حقيقي بنعتمد على بصمة ويندوز.
// كده نقل البرنامج أو بياناته لجهاز تاني بيقفله، وتسطيب ويندوز من جديد على نفس الجهاز مش بيقفله
function verify(key, ids, { now = new Date(), lastSeen = '', publicKey = PUBLIC_KEY } = {}) {
  const lic = decode(key, publicKey);
  if (!lic || lic.v !== 1) return { ok: false, reason: 'كود التفعيل غلط' };
  const want = parseCode(lic.machine);
  if (!want) return { ok: false, reason: 'كود التفعيل غلط' };
  const sameMachine = ids.hw && want.hw !== '00000000' ? ids.hw === want.hw : !!ids.mg && ids.mg === want.mg;
  if (!sameMachine) return { ok: false, reason: 'كود التفعيل ده لجهاز تاني' };
  const day = today(now);
  // الرجوع بالتاريخ يهم بس في الترخيص اللي ليه ميعاد، وبنسيب يومين سماح لفروق الساعة
  if (lic.expires && lastSeen && day < back2(lastSeen)) return { ok: false, reason: 'تاريخ الجهاز راجع لورا — ظبط التاريخ والساعة' };
  if (lic.expires && day > lic.expires) return { ok: false, reason: `الترخيص خلص يوم ${lic.expires}`, expired: true };
  return { ok: true, shop: lic.shop, expires: lic.expires || null, issued: lic.issued };
}

// الملفات جوه فولدر البيانات: كود التفعيل وآخر يوم اشتغل فيه البرنامج (علشان نعرف لو التاريخ اترجع)
function store(dir) {
  const keyFile = path.join(dir, 'license.key');
  const seenFile = path.join(dir, 'license.seen');
  const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
  return {
    key: () => read(keyFile),
    lastSeen: () => read(seenFile),
    save: (key) => fs.writeFileSync(keyFile, String(key).trim()),
    seen: (day) => fs.writeFileSync(seenFile, day),
  };
}

async function check(dir, options = {}) {
  const ids = options.ids || await readIds();
  const files = store(dir);
  const code = machineCode(ids);
  const key = files.key();
  if (!ids.hw && !ids.mg) return { ok: false, machineCode: code, reason: 'مش قادرين نقرا بصمة الجهاز — شغّل البرنامج تاني' };
  if (!key) return { ok: false, machineCode: code, reason: 'البرنامج محتاج تفعيل' };
  const result = verify(key, ids, { ...options, lastSeen: files.lastSeen() });
  if (result.ok) files.seen(today(options.now || new Date()));
  return { ...result, machineCode: code };
}

async function activate(dir, key, options = {}) {
  const ids = options.ids || await readIds();
  const result = verify(key, ids, { ...options, lastSeen: '' });
  if (!result.ok) throw Object.assign(new Error(result.reason), { userMessage: result.reason });
  const files = store(dir);
  files.save(key);
  files.seen(today(options.now || new Date()));
  return result;
}

module.exports = { check, activate, verify, sign, decode, machineCode, parseCode, readIds, validUuid };
