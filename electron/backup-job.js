// كل نسخ الداتا بتتعمل في الخلفية: مسار لوحده بيفتح ملف الداتا للقراءة بس، فالشاشة والبيع مبيقفوش.
// النسخة بتتكتب باسم مؤقت وبعدين تاخد اسمها، فلو النور قطع في النص القديمة تفضل سليمة
const fs = require('node:fs');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');

const JOBS = {
  // file: اسم النسخة، once: لو موجودة سيبها، keep: امسح الأقدم من نفس النوع (بادئة الاسم)
  file(db, { file, once, keep }) {
    if (once && fs.existsSync(file)) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    fs.rmSync(temp, { force: true });
    try {
      db.prepare('VACUUM INTO ?').run(temp);
      fs.renameSync(temp, file);
    } finally { fs.rmSync(temp, { force: true }); }
    if (!keep) return;
    const dir = path.dirname(file);
    fs.readdirSync(dir).filter((f) => f.startsWith(keep.prefix) && f.endsWith('.db')).map((f) => path.join(dir, f))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).slice(keep.count).forEach((f) => fs.unlinkSync(f));
  },
  drive: (db, args) => require('./cloud-copy').writeCopy({ db, ...args }),
};

if (!isMainThread && workerData?.backupJob) {
  const { live, name, args } = workerData.backupJob;
  let db;
  try {
    db = new (require('node:sqlite').DatabaseSync)(live, { readOnly: true });
    JOBS[name](db, args);
    parentPort.postMessage({ done: true });
  } catch (e) {
    parentPort.postMessage({ error: { message: e.message, code: e.code, userMessage: e.userMessage } });
  } finally { db?.close(); }
}

// نسخة واحدة في المرة. idle: قبل ما ملف الداتا يتبدل لازم مفيش نسخة ماسكاه
let line = Promise.resolve();
const run = (live, name, args) => {
  const job = line.then(() => new Promise((resolve, reject) => {
    let result = { error: { message: 'backup stopped' } };
    const worker = new Worker(__filename, { workerData: { backupJob: { live, name, args } } });
    worker.on('message', (m) => { result = m; });
    worker.on('error', (e) => { result = { error: { message: e.message, code: e.code } }; });
    worker.on('exit', () => (result.done ? resolve() : reject(Object.assign(new Error(result.error.message), result.error))));
  }));
  line = job.catch(() => {});
  return job;
};
const toFile = (live, file, options = {}) => run(live, 'file', { file, ...options });
const toDrive = (live, args) => run(live, 'drive', args);

module.exports = { toFile, toDrive, idle: () => line };
