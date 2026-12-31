// داتا البداية اللي بتنزل مع نسخة العميل: المنيو والوصفات والأسعار والخامات والأصول والموردين والموظفين والإعدادات،
// من غير عمليات ولا حسابات ولا باسوردات ولا مفاتيح ولا إعدادات تخص الجهاز ده (طابعات وعناوين).
// بيقرا الداتا بس ومبيغيرش فيها. الاستخدام: npm run start-data -- "%APPDATA%\JirehPOS"
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { openDb } = require('../electron/db');
const { freshStart } = require('./fresh-start');

const THIS_MACHINE = ['qrSecret', 'hostIp', 'port', 'cashierPrinter', 'kitchenPrinter', 'a4Printer', 'guestOnline'];

function startData(dir, out) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'jireh-start-'));
  const file = path.join(temp, 'jireh.db');
  try {
    const source = new DatabaseSync(path.join(dir, 'jireh.db'), { readOnly: true });
    source.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    source.close();
    openDb(file).close(); // آخر شكل للجداول
    freshStart(temp, 'start');
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode=DELETE; DELETE FROM users; UPDATE employees SET pin_salt=NULL, pin_hash=NULL');
    for (const key of THIS_MACHINE) db.prepare('DELETE FROM settings WHERE key=?').run(key);
    db.exec('VACUUM'); // المتمسوح ميفضلش جوه الملف
    db.close();
    fs.writeFileSync(out, fs.readFileSync(file));
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

if (require.main === module) {
  if (!process.argv[2]) { console.error('اكتب فولدر الداتا'); process.exit(1); }
  const out = path.join(__dirname, '..', 'seed', 'start.db');
  startData(process.argv[2], out);
  console.log('داتا البداية جاهزة:', out);
}
module.exports = { startData, THIS_MACHINE };
