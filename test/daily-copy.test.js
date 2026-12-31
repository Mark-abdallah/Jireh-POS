const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { openDb } = require('../electron/db');
const daily = require('../electron/daily-copy');
const backups = require('../electron/backup-job');
const { decrypt, LAST } = require('../electron/cloud-copy');

const at = (day, h, m = 0) => new Date(2026, 11, day, h, m);

test('daily copy: due once at noon, again the next noon, and on opening when the app was closed at noon', () => {
  const took = at(30, 12).getTime() + 5000;
  assert.equal(daily.due(at(30, 11, 59), '12:00', 0), true, 'never taken');
  assert.equal(daily.due(at(30, 12, 1), '12:00', took), false);
  assert.equal(daily.due(at(31, 11, 59), '12:00', took), false);
  assert.equal(daily.due(at(31, 12), '12:00', took), true);
  assert.equal(daily.due(at(31, 22), '12:00', took), true, 'opened late');
  assert.equal(daily.due(at(31, 9), '08:30', took), true, 'other hour');
  assert.equal(daily.due(at(31, 9), 'x', took), false, 'wrong setting falls back to noon');
  assert.equal(daily.due(at(29, 13), '12:00', took), true, 'clock moved back');
});

const open = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jireh-copy-'));
  const live = path.join(dir, 'jireh.db');
  const db = openDb(live);
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { dir, live, db };
};
const waiters = (file) => { const c = new DatabaseSync(file, { readOnly: true }); const n = c.prepare('SELECT COUNT(*) AS n FROM waiters').get().n; c.close(); return n; };

test('backup job: one file beside the database, replaced by the new one, the old one survives a failure', async (t) => {
  const { dir, live, db } = open(t);
  const file = path.join(dir, daily.FILE);
  await backups.toFile(live, file);
  assert.equal(waiters(file), 0);
  db.exec("INSERT INTO waiters (name) VALUES ('أ')");
  await backups.toFile(live, file);
  assert.equal(waiters(file), 1);
  assert.ok(daily.last(dir) > Date.now() - 60000);
  await assert.rejects(backups.toFile(path.join(dir, 'none.db'), file));
  assert.equal(waiters(file), 1);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('jireh-backup')), ['jireh-backup.db']);
});

test('backup job: the program keeps selling while a copy is written, copies wait for each other', async (t) => {
  const { dir, live, db } = open(t);
  db.exec('CREATE TABLE big (v TEXT)');
  db.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<60000) INSERT INTO big SELECT hex(randomblob(300)) FROM n");
  const order = [];
  const first = backups.toFile(live, path.join(dir, 'a.db')).then(() => order.push('a'));
  const second = backups.toFile(live, path.join(dir, 'b.db')).then(() => order.push('b'));
  let sales = 0;
  let longest = 0;
  let last = Date.now();
  const timer = setInterval(() => { longest = Math.max(longest, Date.now() - last); db.prepare('INSERT INTO waiters (name) VALUES (?)').run(`w${sales += 1}`); last = Date.now(); }, 5);
  await Promise.all([first, second, backups.idle()]);
  clearInterval(timer);
  assert.deepEqual(order, ['a', 'b']);
  assert.ok(sales > 3, `only ${sales} writes went through`);
  assert.equal(waiters(live), sales);
  t.diagnostic(`${sales} writes during the copies, longest wait ${longest} ms`);
});

test('backup job: old dated copies pruned, other files kept, today is not taken twice', async (t) => {
  const { dir, live, db } = open(t);
  const at = (n) => path.join(dir, 'backups', n);
  for (let i = 1; i <= 4; i += 1) await backups.toFile(live, at(`jireh-2026-01-0${i}.db`), { once: true, keep: { prefix: 'jireh-', count: 3 } });
  await backups.toFile(live, at('before-update-1-to-2.db'), { keep: { prefix: 'before-update-', count: 5 } });
  db.exec("INSERT INTO waiters (name) VALUES ('أ')");
  await backups.toFile(live, at('jireh-2026-01-04.db'), { once: true, keep: { prefix: 'jireh-', count: 3 } });
  assert.deepEqual(fs.readdirSync(path.join(dir, 'backups')).sort(), ['before-update-1-to-2.db', 'jireh-2026-01-02.db', 'jireh-2026-01-03.db', 'jireh-2026-01-04.db']);
  assert.equal(waiters(at('jireh-2026-01-04.db')), 0);
});

test('backup job: encrypted copy to the Google Drive folder, clear message when the folder is gone', async (t) => {
  const { dir, live } = open(t);
  const drive = path.join(dir, 'drive');
  const args = { dir: drive, pass: 'سر طويل 1', day: '2026-12-31', temp: path.join(dir, 'copy.tmp.db') };
  await assert.rejects(backups.toDrive(live, args), (e) => /فولدر النسخة/.test(e.userMessage));
  fs.mkdirSync(drive);
  await backups.toDrive(live, args);
  assert.deepEqual(fs.readdirSync(drive).sort(), ['jireh-2026-12-31.jpc', LAST]);
  assert.equal(decrypt(fs.readFileSync(path.join(drive, LAST)), 'سر طويل 1').subarray(0, 13).toString(), 'SQLite format');
});
