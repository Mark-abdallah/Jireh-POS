const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const createProblems = require('../electron/problems');

test('a real stall is written to the problems log with its time, and the file stays small', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jireh-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'problems.log');
  const problems = createProblems(file, 2000);
  const stop = problems.watch(20, 1000);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(fs.existsSync(file), false); // الشغل العادي ميتكتبش
  const until = Date.now() + 1300;
  while (Date.now() < until); // وقفة حقيقية
  await new Promise((r) => setTimeout(r, 60));
  stop();
  assert.match(fs.readFileSync(file, 'utf8'), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \| البرنامج وقف \| \d+(\.\d)? ثانية\n$/);
  for (let i = 0; i < 100; i += 1) problems.write('تجربة', 'س'.repeat(50));
  assert.ok(fs.statSync(file).size < 2600);
});

test('no window may ever lock the app behind it', () => {
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'electron')).filter((x) => x.endsWith('.js'))) {
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'electron', f), 'utf8'), /modal:|showMessageBoxSync|showOpenDialogSync|showSaveDialogSync|execSync|spawnSync/, f);
  }
});
