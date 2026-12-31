const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const lic = require('../electron/license');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pub = publicKey.export({ type: 'spki', format: 'pem' });
const here = { hw: 'AAAA1111', mg: 'BBBB2222' };
const issue = (extra = {}) => lic.sign({ v: 1, shop: 'كافيه', machine: lic.machineCode(here), issued: '2026-12-19', expires: null, ...extra }, privateKey);

test('license works only on the machine it was issued for', () => {
  const key = issue();
  assert.equal(lic.machineCode(here), 'AAAA-1111-BBBB-2222');
  assert.ok(lic.verify(key, here, { publicKey: pub }).ok);
  // ويندوز اتسطب من جديد على نفس الجهاز: لسه شغال
  assert.ok(lic.verify(key, { hw: 'AAAA1111', mg: 'FFFF0000' }, { publicKey: pub }).ok);
  // جهاز تاني حتى لو ويندوز متنسخ بنفس البصمة
  assert.match(lic.verify(key, { hw: 'CCCC3333', mg: 'BBBB2222' }, { publicKey: pub }).reason, /لجهاز تاني/);
  // جهاز ملوش UUID حقيقي: بنعتمد على بصمة ويندوز
  const weak = lic.sign({ v: 1, shop: 'x', machine: lic.machineCode({ hw: '', mg: 'BBBB2222' }), issued: '2026-12-19' }, privateKey);
  assert.ok(lic.verify(weak, { hw: '', mg: 'BBBB2222' }, { publicKey: pub }).ok);
  assert.ok(!lic.verify(weak, { hw: '', mg: 'DDDD4444' }, { publicKey: pub }).ok);
});

test('a changed or foreign-signed code is refused', () => {
  const key = issue();
  const [body, sig] = key.split('.');
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), expires: null, shop: 'تاني' })).toString('base64url');
  assert.match(lic.verify(`${forged}.${sig}`, here, { publicKey: pub }).reason, /غلط/);
  const other = crypto.generateKeyPairSync('ed25519').privateKey;
  assert.ok(!lic.verify(lic.sign({ v: 1, machine: lic.machineCode(here) }, other), here, { publicKey: pub }).ok);
  assert.ok(!lic.verify('كلام', here, { publicKey: pub }).ok);
});

test('expiry and clock rollback', () => {
  const key = issue({ expires: '2027-01-31' });
  assert.ok(lic.verify(key, here, { publicKey: pub, now: new Date('2027-01-31T10:00:00') }).ok);
  assert.ok(lic.verify(key, here, { publicKey: pub, now: new Date('2027-02-01T10:00:00') }).expired);
  assert.match(lic.verify(key, here, { publicKey: pub, now: new Date('2027-01-10T10:00:00'), lastSeen: '2027-01-20' }).reason, /التاريخ/);
  assert.ok(lic.verify(key, here, { publicKey: pub, now: new Date('2027-01-19T10:00:00'), lastSeen: '2027-01-20' }).ok);
});

test('activate saves the code and check reads it; data copied to another machine stops', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lic-'));
  assert.match((await lic.check(dir, { ids: here, publicKey: pub })).reason, /تفعيل/);
  await assert.rejects(lic.activate(dir, issue(), { ids: { hw: 'CCCC3333', mg: 'x' }, publicKey: pub }), /لجهاز تاني/);
  await lic.activate(dir, issue(), { ids: here, publicKey: pub });
  const ok = await lic.check(dir, { ids: here, publicKey: pub });
  assert.ok(ok.ok);
  assert.equal(ok.shop, 'كافيه');
  const moved = await lic.check(dir, { ids: { hw: 'CCCC3333', mg: 'BBBB2222' }, publicKey: pub });
  assert.equal(moved.ok, false);
  assert.equal(moved.machineCode, 'CCCC-3333-BBBB-2222');
  assert.equal(lic.validUuid('FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF'), '');
  assert.equal(lic.validUuid('03000200-0400-0500-0006-000700080009'), '');
});

test('a second look before locking, date rollback caught even if the seen file is deleted, and a new code starts fresh', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lic-'));
  const at = (day) => new Date(`${day}T10:00:00`);
  const limited = issue({ expires: '2027-01-31' });
  const read = async ({ quick } = {}) => (quick ? { hw: 'AAAA1111', mg: 'BBBB2222' } : { hw: 'CCCC3333', mg: 'BBBB2222' });
  // كود اتلصق من واتساب بمسافات وسطور
  await lic.activate(dir, `\u200e${limited.slice(0, 40)}\n ${limited.slice(40)} `, { ids: here, publicKey: pub, now: at('2027-01-20') });
  assert.equal((await lic.check(dir, { ids: here, publicKey: pub, now: at('2027-01-21') })).daysLeft, 10);
  // القراية السريعة متزورة: الفتح بيعدي، والتأكيد من الهاردوير بيكشفها
  assert.ok((await lic.check(dir, { readIds: read, publicKey: pub, now: at('2027-01-21') })).ok);
  assert.match((await lic.check(dir, { readIds: read, full: true, publicKey: pub, now: at('2027-01-21') })).reason, /لجهاز تاني/);
  // قراية فاضية مرة واحدة متقفلش البرنامج
  let tries = 0;
  assert.ok((await lic.check(dir, { readIds: async () => { tries += 1; return tries < 3 ? { hw: '', mg: '' } : here; }, wait: 1, publicKey: pub, now: at('2027-01-21') })).ok);
  // الرجوع بالتاريخ
  assert.match((await lic.check(dir, { ids: here, publicKey: pub, now: at('2027-01-10') })).reason, /التاريخ/);
  await assert.rejects(lic.activate(dir, limited, { ids: here, publicKey: pub, now: at('2027-01-10') }), /التاريخ/);
  fs.rmSync(path.join(dir, 'license.seen'));
  assert.match((await lic.check(dir, { ids: here, publicKey: pub, now: at('2027-01-10'), lastWork: () => '2027-01-21' })).reason, /التاريخ/);
  assert.match((await lic.check(dir, { ids: here, publicKey: pub, now: at('2026-12-01') })).reason, /التاريخ/);
  // كود جديد من صاحب البرنامج بيشتغل حتى لو تاريخ الجهاز كان غلط قبل كده
  await lic.activate(dir, issue({ expires: '2027-06-30', issued: '2027-01-12' }), { ids: here, publicKey: pub, now: at('2027-01-12') });
  assert.ok((await lic.check(dir, { ids: here, publicKey: pub, now: at('2027-01-12') })).ok);
});
