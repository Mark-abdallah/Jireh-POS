// نسخة التجربة منفصلة عن نسخة الكافيه في كل حاجة
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pkg = require('../package.json');
const { devPackage } = require('../scripts/dev-build');
const { notesOf } = require('../scripts/notes');
const { linkTo, devLinkTo } = require('../scripts/readme-link');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('the development app shares nothing with the shop app, and keeps the same protection', () => {
  const dev = devPackage(pkg);
  for (const key of ['name', 'productName']) assert.notEqual(dev[key], pkg[key]);
  assert.ok(!dev.name.startsWith(pkg.name));
  for (const key of ['appId', 'productName']) assert.notEqual(dev.build[key], pkg.build[key]);
  for (const key of ['artifactName', 'shortcutName']) assert.notEqual(dev.build.nsis[key], pkg.build.nsis[key]);
  assert.match(dev.build.publish.url, /releases\/download\/dev$/);
  assert.deepEqual([dev.version, dev.build.electronFuses, dev.build.files], [pkg.version, pkg.build.electronFuses, pkg.build.files]);
  assert.equal(pkg.channel, undefined);
});

test('every version has its notes', () => {
  assert.ok(notesOf(read('CHANGELOG.md'), pkg.version).length > 20);
  assert.throws(() => notesOf(read('CHANGELOG.md'), '9.9.9'), /no section/);
});

test('each link in the README moves alone', () => {
  const readme = read('README.md');
  const one = devLinkTo(linkTo(readme, '1.0.2'), '1.0.3');
  assert.match(one, /v1\.0\.2\/JirehPOS-Setup-1\.0\.2\.exe/);
  assert.match(one, /download\/dev\/JirehPOS-Dev-Setup-1\.0\.3\.exe/);
  const two = devLinkTo(one, '1.0.4');
  assert.ok(two.includes('v1.0.2/') && !two.includes('1.0.3'));
  assert.equal(two.match(/🧪/g).length, 1);
  assert.match(linkTo(two, '1.0.4'), /Dev-Setup-1\.0\.4\.exe/);
});
