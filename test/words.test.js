// كلمة واحدة لكل حاجة: العميل والكافيه، في الكود واللي متسجل من قبل
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../electron/db');

const OLD = /زبون|زباين|(?<![\u0621-\u0652])[بولف]*(?:ال|لل)محل(?![\u0621-\u0652])/;
test('the screens say one word for the customer and one for the cafe', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const root = path.join(__dirname, '..');
  const bad = ['src', 'electron', 'guest'].flatMap((d) => walk(path.join(root, d))).filter((f) => /\.(jsx?|json|html)$/.test(f) && !f.endsWith(`${path.sep}db.js`))
    .filter((f) => OLD.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
  assert.deepEqual(bad, []);
});

test('old records take the new words once', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'words-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a.db');
  let db = openDb(file);
  db.exec(`PRAGMA user_version = 0;
    INSERT INTO orders (id, type, created_at, created_by) VALUES (1,'صالة','2026-01-01','زبون'),(2,'صالة','2026-01-01','أحمد');
    INSERT INTO audit_log (at, user, action, details) VALUES ('2026-01-01','زبون','طلب من الزبون','x'),('2026-01-01','أحمد','دفع','زبون زعلان')`);
  db.close();
  db = openDb(file);
  assert.deepEqual(db.prepare('SELECT created_by AS c FROM orders ORDER BY id').all().map((r) => r.c), ['عميل', 'أحمد']);
  assert.deepEqual(db.prepare('SELECT user, action, details FROM audit_log ORDER BY id').all().map((r) => Object.values(r).join('|')), ['عميل|طلب من العميل|x', 'أحمد|دفع|زبون زعلان']);
  db.close();
});
