// نسخة مشفرة لفولدر Google Drive. الداتا الشغالة نفسها عمرها ما بتتحط هناك
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { openDb, tx } = require('./db');
const { createApi } = require('./api');
const { labelOf, QUIET } = require('./audit');

const MAGIC = Buffer.from('JPC1');
const LAST = 'jireh-last.jpc';
const DAILY = /^jireh-\d{4}-\d{2}-\d{2}\.jpc$/;
const fail = (message) => { throw Object.assign(new Error(message), { userMessage: message }); };
const keyOf = (pass, salt) => crypto.scryptSync(String(pass), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

function encrypt(data, pass) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyOf(pass, salt), iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}
function decrypt(data, pass) {
  if (data.length < 48 || !data.subarray(0, 4).equals(MAGIC)) fail('الملف ده مش نسخة من البرنامج، أو لسه بينزل من Google Drive');
  try {
    const plain = crypto.createDecipheriv('aes-256-gcm', keyOf(pass, data.subarray(4, 20)), data.subarray(20, 32)).setAuthTag(data.subarray(32, 48));
    return Buffer.concat([plain.update(data.subarray(48)), plain.final()]);
  } catch {
    return fail('كلمة سر النسخة غلط، أو الملف لسه مكملش نزول من Google Drive');
  }
}

// بيكتب آخر نسخة + نسخة لكل يوم (آخر 7). الملف بيتكتب باسم مؤقت وبعدين يتنقل، فمفيش نص ملف
function writeCopy({ db, dir, pass, day, temp }) {
  if (!fs.existsSync(dir)) fail('فولدر النسخة مش موجود — اتأكد إن Google Drive شغال على الجهاز');
  fs.rmSync(temp, { force: true });
  try {
    db.prepare('VACUUM INTO ?').run(temp);
    const data = encrypt(fs.readFileSync(temp), pass);
    for (const name of [LAST, `jireh-${day}.jpc`]) {
      const part = path.join(dir, `${name}.tmp`);
      fs.writeFileSync(part, data, { flush: true });
      fs.renameSync(part, path.join(dir, name));
    }
  } finally {
    fs.rmSync(temp, { force: true });
  }
  fs.readdirSync(dir).filter((f) => DAILY.test(f)).sort().slice(0, -7).forEach((f) => fs.unlinkSync(path.join(dir, f)));
}

// فتح نسخة للعرض بس: أي عملية بتتلغي من الملف المؤقت بعد ما تتعرض، فمفيش حاجة بتتغير
function openCopy({ file, pass, temp }) {
  const at = fs.statSync(file).mtime;
  const data = decrypt(fs.readFileSync(file), pass);
  for (const f of [temp, `${temp}-wal`, `${temp}-shm`]) fs.rmSync(f, { force: true });
  fs.writeFileSync(temp, data);
  const db = openDb(temp);
  const api = createApi(db);
  const UNDO = Symbol('undo');
  const changes = () => db.prepare('SELECT total_changes() AS n').get().n;
  function call(name, args) {
    if (name === 'saveSettings') fail('دي نسخة للعرض بس — التعديل بيتم وانت متوصل بالكافيه');
    let result;
    let touched = false;
    try {
      tx(db, () => {
        const before = changes();
        result = api.call(name, args);
        touched = changes() !== before && !QUIET.has(name);
        throw UNDO;
      });
    } catch (e) {
      if (e !== UNDO) throw e;
    }
    if (touched) fail(`دي نسخة للعرض بس — «${labelOf(name)}» بتتعمل وانت متوصل بالكافيه`);
    return result;
  }
  return { db, at, api: { ...api, call, log: () => {} } };
}
module.exports = { encrypt, decrypt, writeCopy, openCopy, LAST };
