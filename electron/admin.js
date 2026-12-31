// حساب الأدمن الواحد: اسمه وباسورده من GitHub Secrets وقت الإصدار (scripts/admin-account.js).
// اللي بينزل مع البرنامج بصمة الباسورد بس، وبطيئة عن العادية علشان تخمينها يبقى صعب
const crypto = require('node:crypto');

const MARK = 'admin:';
const FROM = 'GitHub';
const hashPin = (pin, salt) => (String(salt).startsWith(MARK)
  ? crypto.scryptSync(String(pin).normalize('NFC'), salt, 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 })
  : crypto.scryptSync(String(pin), salt, 32)).toString('hex');
const makeAdmin = (name, password) => {
  const salt = MARK + crypto.randomBytes(16).toString('hex');
  return { name, salt, hash: hashPin(password, salt) };
};
function readAdmin(file) {
  let admin;
  try { admin = JSON.parse(require('node:fs').readFileSync(file, 'utf8')); } catch { return null; }
  return admin?.name && String(admin.salt).startsWith(MARK) && /^[a-f0-9]{64}$/.test(admin.hash) ? admin : null;
}

// بيتعمل مع كل فتح: الأدمن موجود وشغال بالباسورد اللي نزل مع النسخة، ومفيش أدمن غيره
function ensureAdmin({ get, all, run, stamp }, admin) {
  for (const u of all("SELECT id, name, pw_changed_by, salt FROM users WHERE role='programmer' AND name<>?", admin.name)) {
    // أدمن بالاسم القديم اللي كان في الأسرار بيتوقف. حساب مبرمج حد عمله بيكمل كصاحب بيزنس، بصلاحيات من الشاشة
    if (String(u.salt).startsWith(MARK)) run("UPDATE users SET active=0, role='owner' WHERE id=?", u.id);
    else run("UPDATE users SET role='owner' WHERE id=?", u.id);
  }
  const was = get('SELECT * FROM users WHERE name=?', admin.name);
  if (was && was.role === 'programmer' && was.active && was.hash === admin.hash && was.salt === admin.salt) return;
  run(`INSERT INTO users (name, role, salt, hash, active, pw_changed_at, pw_changed_by, pw_strength) VALUES (?,'programmer',?,?,1,?,?,'قوي جداً')
    ON CONFLICT(name) DO UPDATE SET role='programmer', salt=excluded.salt, hash=excluded.hash, active=1, pw_changed_at=excluded.pw_changed_at, pw_changed_by=excluded.pw_changed_by, pw_strength=excluded.pw_strength`,
  admin.name, admin.salt, admin.hash, stamp(), FROM);
}
module.exports = { hashPin, makeAdmin, readAdmin, ensureAdmin };
