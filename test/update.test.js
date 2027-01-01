const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const createUpdate = require('../electron/update');

const refuse = (m) => { throw Object.assign(new Error(m), { userMessage: m }); };
const fake = (over = {}) => Object.assign(new EventEmitter(), {
  steps: [],
  async checkForUpdates() { return { isUpdateAvailable: true, updateInfo: { version: '1.0.2', files: [{ size: 5 }] } }; },
  async downloadUpdate() { this.emit('download-progress', { percent: 40.7 }); this.steps.push('download'); },
  quitAndInstall() { this.steps.push('install'); },
}, over);

test('update: nothing downloads by itself, data is backed up before the installer runs, a second press is refused', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const u = fake();
  const update = createUpdate({ version: '1.0.1', installed: true, refuse, load: () => u, prepare: async (from, to) => u.steps.push(`backup ${from} ${to}`) });
  await assert.rejects(update.install(), /آخر نسخة/);
  const found = await update.check();
  assert.deepEqual([found.available, found.latest, found.busy], [true, '1.0.2', null]);
  assert.deepEqual([u.autoDownload, u.autoInstallOnAppQuit, u.steps.length], [false, false, 0]);
  const going = update.install();
  await assert.rejects(update.install(), /شغال بالفعل/);
  assert.equal((await going).busy, 'install');
  t.mock.timers.tick(1200);
  assert.deepEqual(u.steps, ['download', 'backup 1.0.1 1.0.2', 'install']);
});

test('update: already on the latest, no internet, a damaged file and a failed backup never run the installer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const make = (over, prepare = async () => {}) => { const u = fake(over); return [u, createUpdate({ version: '1.0.1', installed: true, refuse, load: () => u, prepare })]; };
  const [, same] = make({ checkForUpdates: async () => ({ isUpdateAvailable: false, updateInfo: { version: '1.0.1' } }) });
  assert.equal((await same.check()).available, false);
  const [, off] = make({ checkForUpdates: async () => { throw new Error('net::ERR_INTERNET_DISCONNECTED'); } });
  await assert.rejects(off.check(), /مفيش نت/);
  assert.equal(off.info().busy, null);
  const [bad, damaged] = make({ downloadUpdate: async () => { throw Object.assign(new Error('sha512 checksum mismatch'), { code: 'ERR_CHECKSUM_MISMATCH' }); } });
  await damaged.check();
  await assert.rejects(damaged.install(), /منزلش سليم/);
  const [full, noBackup] = make({}, async () => { throw new Error('disk'); });
  await noBackup.check();
  await assert.rejects(noBackup.install(), /disk/);
  t.mock.timers.tick(5000);
  assert.ok(!bad.steps.includes('install') && !full.steps.includes('install'));
  assert.equal(noBackup.info().busy, null);
  const dev = createUpdate({ version: '1.0.1', installed: false, refuse, load: () => fake(), prepare: async () => {} });
  await assert.rejects(dev.check(), /المتسطب بس/);
});

test('update: the background look finds the new version quietly, and an open page shares its answer', async () => {
  let looks = 0;
  let offline = true;
  const u = fake({ async checkForUpdates() { looks += 1; if (offline) throw new Error('net::ERR_INTERNET_DISCONNECTED'); return { isUpdateAvailable: true, updateInfo: { version: '1.0.2', files: [] } }; } });
  const update = createUpdate({ version: '1.0.1', installed: true, refuse, load: () => u, prepare: async () => {} });
  await update.quietCheck(); // من غير نت: ولا رسالة ولا وقفة
  assert.deepEqual([update.info().available, update.info().busy], [false, null]);
  offline = false;
  const [, page] = await Promise.all([update.quietCheck(), update.check()]);
  assert.deepEqual([page.available, page.latest, looks], [true, '1.0.2', 2]);
  assert.equal(u.steps.length, 0);
  const dev = createUpdate({ version: '1.0.1', installed: false, refuse, load: () => { throw new Error('x'); }, prepare: async () => {} });
  await dev.quietCheck();
});
