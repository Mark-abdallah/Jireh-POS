const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { linkTo } = require('../scripts/readme-link');

test('download button: points at the file named with the version, release after release', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  const one = linkTo(readme, '1.0.2');
  assert.match(one, /### \[⬇ Download for Windows 1\.0\.2 \/ تحميل البرنامج 1\.0\.2\]\(https:\/\/github\.com\/Mark-abdallah\/Jireh-POS\/releases\/download\/v1\.0\.2\/JirehPOS-Setup-1\.0\.2\.exe\)/);
  const two = linkTo(one, '1.0.3');
  assert.ok(!two.includes('1.0.2'));
  assert.equal(two, linkTo(readme, '1.0.3'));
  assert.equal(two.split('\n').length, readme.split('\n').length);
  assert.throws(() => linkTo(readme, ''), /bad version/);
});
