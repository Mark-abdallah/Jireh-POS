// نسخة كل يوم جنب ملف الداتا نفسه، في ساعة محددة، وبتاخد مكان نسخة امبارح.
// لو البرنامج كان مقفول في الساعة دي بتتاخد أول ما يفتح
const fs = require('node:fs');
const path = require('node:path');

const FILE = 'jireh-backup.db';
const NOON = '12:00';
const timeOf = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : NOON);

// آخر ميعاد عدى قبل دلوقتي
function slot(now, at) {
  const [h, m] = timeOf(at).split(':').map(Number);
  const s = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  if (s > now) s.setDate(s.getDate() - 1);
  return s;
}
const last = (dir) => { try { return fs.statSync(path.join(dir, FILE)).mtimeMs; } catch { return 0; } };
// تاريخ النسخة في المستقبل معناه إن ساعة الجهاز اتغيرت، فبناخد نسخة جديدة
const due = (now, at, taken) => taken < slot(now, at).getTime() || taken > now.getTime() + 60000;

module.exports = { FILE, NOON, slot, due, last };
