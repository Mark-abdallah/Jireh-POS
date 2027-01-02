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

// القراية السريعة (quick) من الريجستري في أقل من عُشر ثانية علشان البرنامج يفتح علطول،
// والكاملة من الهاردوير نفسه: بتتعمل عند التفعيل، وبعد الفتح للتأكيد
async function readIds({ quick = false } = {}) {
  if (process.platform !== 'win32') return { hw: '', mg: '' };
  const [last, reg, uuid] = await Promise.all([
    run('reg.exe', ['query', 'HKLM\\SYSTEM\\HardwareConfig', '/v', 'LastConfig']),
    run('reg.exe', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid']),
    quick ? '' : run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_ComputerSystemProduct).UUID']),
  ]);
  const hw = validUuid(uuid) || validUuid((last.match(/\{([0-9A-Fa-f-]{36})\}/) || [])[1] || '');
  const mg = (reg.match(/MachineGuid\s+REG_SZ\s+(\S+)/) || [])[1] || '';
  return { hw: hw ? short(hw) : '', mg: mg ? short(mg) : '' };
}

// الكود اللي الكافيه بيبعته: 8 للهاردوير و8 لويندوز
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

// الكود بيتبعت على واتساب، فممكن ينزل فيه مسافات أو سطور
const clean = (key) => String(key).replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, '');

function decode(key, publicKey = PUBLIC_KEY) {
  const [body, sig] = clean(key).split('.');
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
  const last = [lastSeen, lic.issued].filter(Boolean).sort().at(-1);
  if (lic.expires && last && day < back2(last)) return { ok: false, reason: 'تاريخ الجهاز راجع لورا — ظبط التاريخ والساعة' };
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

// full: من الهاردوير نفسه. من غيرها بنجرب السريعة الأول، ولو مطابقتش بنتأكد بالكاملة قبل ما نقفل
async function check(dir, { full = false, lastWork, ...options } = {}) {
  const files = store(dir);
  const key = files.key();
  const read = options.readIds || readIds;
  const look = (ids) => {
    const code = machineCode(ids);
    if (!ids.hw && !ids.mg) return { ok: false, machineCode: code, reason: 'مش قادرين نقرا بصمة الجهاز — شغّل البرنامج تاني' };
    if (!key) return { ok: false, machineCode: code, reason: 'البرنامج محتاج تفعيل' };
    return { ...verify(key, ids, { ...options, lastSeen: files.lastSeen() || lastWork?.() || '' }), machineCode: code };
  };
  let result = options.ids ? look(options.ids) : !full && key ? look(await read({ quick: true })) : null;
  if (!options.ids && !result?.ok) {
    let ids = await read();
    // قراية فاضية ممكن تكون لخبطة لحظية من ويندوز: مرة تانية قبل ما نقفل البرنامج
    if (!ids.hw && !ids.mg) { await new Promise((r) => setTimeout(r, options.wait ?? 2000)); ids = await read(); }
    result = look(ids);
  }
  if (result.ok) {
    files.seen(today(options.now || new Date()));
    result.daysLeft = daysLeft(result.expires, options.now);
  }
  return result;
}

async function activate(dir, key, options = {}) {
  const ids = options.ids || await (options.readIds || readIds)();
  const files = store(dir);
  // كود جديد من صاحب البرنامج بيبدأ عدّ التاريخ من أول وجديد. نفس الكود القديم لأ، علشان الرجوع بالتاريخ ميرجعوش
  const old = decode(files.key(), options.publicKey);
  const fresh = !old || (clean(key) !== clean(files.key()) && String(decode(key, options.publicKey)?.issued || '') >= String(old.issued || ''));
  const result = verify(key, ids, { ...options, lastSeen: fresh ? '' : files.lastSeen() });
  if (!result.ok) throw Object.assign(new Error(result.reason), { userMessage: result.reason });
  files.save(clean(key));
  files.seen(today(options.now || new Date()));
  return { ...result, machineCode: machineCode(ids), daysLeft: daysLeft(result.expires, options.now) };
}

// كام يوم فاضل على ميعاد الترخيص (null لو دايم)
function daysLeft(expires, now = new Date()) {
  return expires ? Math.round((Date.parse(expires) - Date.parse(today(now))) / 86400000) : null;
}

module.exports = { check, activate, verify, sign, decode, machineCode, parseCode, readIds, validUuid, daysLeft };
