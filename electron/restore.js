// استرجاع نسخة احتياطية: بنفحصها الأول، وبنجهزها جنب الداتا، وبعدين بتتبدل والملف مقفول
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openDb } = require('./db');
const { decrypt } = require('./cloud-copy');

const fail = (message) => { throw Object.assign(new Error(message), { userMessage: message }); };
const wipe = (file) => { for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true }); };
const NEXT = 'restore-next.db';
const TEMP = 'restore.tmp.db';

function summary(db) {
  const one = (sql) => db.prepare(sql).get();
  return {
    lastOrder: one("SELECT MAX(COALESCE(paid_at, created_at)) AS v FROM orders WHERE status<>'cancelled'").v,
    lastWork: one('SELECT MAX(at) AS v FROM audit_log').v,
    orders: one("SELECT COUNT(*) AS n FROM orders WHERE status='paid'").n,
    products: one('SELECT COUNT(*) AS n FROM products').n,
    employees: one('SELECT COUNT(*) AS n FROM employees WHERE active=1').n,
    users: db.prepare('SELECT name FROM users WHERE active=1 ORDER BY id').all().map((u) => u.name),
  };
}

// النسخ المحفوظة على الجهاز، الأحدث الأول
function list(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /\.db$/.test(f)).map((name) => {
    const s = fs.statSync(path.join(dir, name));
    return { name, at: s.mtimeMs, size: s.size, kind: name.startsWith('before-restore') ? 'قبل استرجاع' : name.startsWith('before-clear') ? 'قبل مسح البيع' : name.startsWith('before-import') ? 'قبل استيراد شيت' : name.startsWith('before-update') ? 'قبل تحديث' : 'يومية' };
  }).sort((a, b) => b.at - a.at);
}

// بيجهز ملف سليم متحدث لآخر نسخة من البرنامج، من غير ما يلمس الملف الأصلي ولا الداتا الشغالة
function prepare({ file, pass, dir }) {
  if (!fs.existsSync(file)) fail('ملف النسخة مش موجود');
  const temp = path.join(dir, TEMP);
  wipe(temp);
  try {
    if (/\.jpc$/i.test(file)) fs.writeFileSync(temp, decrypt(fs.readFileSync(file), pass || ''));
    else {
      let from;
      // فتح الملف ممكن يعمل ملفات جنبه، فبنشيل اللي احنا عملناه بس
      const made = ['-wal', '-shm'].map((x) => file + x).filter((x) => !fs.existsSync(x));
      try {
        from = new DatabaseSync(file, { readOnly: true });
        from.prepare('VACUUM INTO ?').run(temp);
      } catch { fail('الملف ده مش نسخة سليمة من البرنامج'); } finally { from?.close(); for (const x of made) fs.rmSync(x, { force: true }); }
    }
    let db;
    try {
      // لازم يكون ملف البرنامج نفسه قبل ما نفتحه بالترقية، وإلا أي ملف فاضي هيبان سليم
      db = new DatabaseSync(temp);
      const has = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name));
      if (!['users', 'orders', 'products', 'ingredients', 'settings', 'shifts'].every((t) => has.has(t)) || db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('bad');
      db.close();
      db = openDb(temp);
      const info = summary(db);
      if (!db.prepare("SELECT 1 FROM users WHERE active=1 AND role IN ('accountant','owner','programmer')").get()) throw new Error('empty');
      return info;
    } catch { return fail('الملف ده مش نسخة سليمة من البرنامج'); } finally { try { db?.close(); } catch { /* مقفولة */ } }
  } catch (e) {
    wipe(temp);
    throw e;
  }
}

// بعد التأكيد: نسخة أمان من الداتا الحالية، والملف المتجهز يستنى التبديل
function stage({ db, dir, by, role, at, name }) {
  const temp = path.join(dir, TEMP);
  if (!fs.existsSync(temp)) fail('اختار النسخة من جديد');
  const backups = path.join(dir, 'backups');
  fs.mkdirSync(backups, { recursive: true });
  const safety = `before-restore-${at.replace(/[: ]/g, '-')}.db`;
  fs.rmSync(path.join(backups, safety), { force: true });
  db.prepare('VACUUM INTO ?').run(path.join(backups, safety));
  const next = openDb(temp);
  try {
    next.prepare('INSERT INTO audit_log (at, user, action, details, role, device) VALUES (?,?,?,?,?,?)').run(at, by, 'استرجاع نسخة احتياطية', `${name} — الداتا اللي قبلها محفوظة في ${safety}`, role, 'الكاشير');
  } finally { next.close(); }
  wipe(path.join(dir, NEXT));
  fs.renameSync(temp, path.join(dir, NEXT));
  fs.readdirSync(backups).filter((f) => /^before-restore-.*\.db$/.test(f)).sort().slice(0, -10).forEach((f) => fs.unlinkSync(path.join(backups, f)));
  return safety;
}

// قبل فتح الداتا: لو فيه نسخة مستنية بتبقى هي الداتا. الاسم بيتبدل مرة واحدة فمفيش نص ملف
function apply(dir) {
  const next = path.join(dir, NEXT);
  if (!fs.existsSync(next)) return false;
  const live = path.join(dir, 'jireh.db');
  for (const f of [`${live}-wal`, `${live}-shm`]) fs.rmSync(f, { force: true });
  fs.renameSync(next, live);
  return true;
}
const cancel = (dir) => wipe(path.join(dir, TEMP));

module.exports = { list, prepare, stage, apply, cancel, summary };
