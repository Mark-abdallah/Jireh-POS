const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const { makeAdmin, readAdmin } = require('../electron/admin');
const { adminFrom } = require('../scripts/admin-account');

const PASS = 'Str0ng-pass-2026!';
const admin = makeAdmin('mark', PASS);
const start = (db = openDb(':memory:'), who = admin) => ({ db, api: createApi(db, undefined, { admin: who }) });
const user = (api, name) => api.call('users').find((u) => u.name === name);

test('admin: the first account on a new system, with the fixed password and everything open', () => {
  const { api } = start();
  const status = api.call('status');
  assert.equal(status.needsSetup, false);
  assert.deepEqual(status.users.map((u) => u.name), ['mark']);
  assert.throws(() => api.call('setup', { name: 'x', pin: 'Abcd-1234' }), /متظبط/);
  assert.throws(() => api.call('login', { name: 'mark', pin: 'wrong' }), /غلط/);
  const me = api.call('login', { name: 'mark', pin: PASS });
  assert.equal(me.admin, true);
  assert.ok(api.call('permissions').users.find((u) => u.name === 'mark').top);
});

test('admin: nobody, the admin included, can make a second admin or change this one', () => {
  const { api, db } = start();
  api.call('login', { name: 'mark', pin: PASS });
  const id = user(api, 'mark').id;
  assert.ok(user(api, 'mark').fixed);
  api.call('saveUser', { name: 'المالك', pin: 'Abcd-1234', role: 'owner' });
  const tryAll = () => {
    assert.throws(() => api.call('saveUser', { name: 'تاني', pin: 'Abcd-1234', role: 'programmer' }), /حساب الأدمن ثابت/);
    assert.throws(() => api.call('saveUser', { name: 'mark', pin: 'Abcd-1234', role: 'cashier' }), /حساب الأدمن ثابت/);
    assert.throws(() => api.call('disableUser', { id }));
  };
  tryAll();
  assert.throws(() => api.call('saveAccess', { name: 'mark', features: ['pos'] }), /دايماً/);
  api.call('login', { name: 'المالك', pin: 'Abcd-1234' });
  tryAll();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='programmer'").get().n, 1);
});

test('admin: the owner is an ordinary account, opened and closed from Permissions, which only the admin opens', () => {
  const { api } = start();
  api.call('login', { name: 'mark', pin: PASS });
  api.call('saveUser', { name: 'المالك', pin: 'Abcd-1234', role: 'owner' });
  api.call('saveUser', { name: 'محاسب', pin: 'Abcd-1234', role: 'accountant' });
  const now = api.call('permissions');
  assert.equal(now.owner_role, true);
  assert.equal(api.call('login', { name: 'المالك', pin: 'Abcd-1234' }).admin, false);
  assert.ok(api.can('reports'));
  assert.throws(() => api.call('permissions'), /للأدمن بس/);
  assert.throws(() => api.call('savePermissions', { roles: { owner: [] } }), /للأدمن بس/);
  api.call('login', { name: 'mark', pin: PASS });
  api.call('savePermissions', { roles: { owner: ['pos', 'settings'] }, users: {} });
  api.call('login', { name: 'المالك', pin: 'Abcd-1234' });
  assert.ok(!api.can('reports'));
  // معاه الإعدادات، بس ميعملش حساب صلاحياته أكتر منه ولا يغيّر باسورد حساب أعلى
  assert.throws(() => api.call('saveUser', { name: 'لعبة', pin: 'Abcd-1234', role: 'accountant' }), /أكتر من صلاحياتك/);
  assert.throws(() => api.call('saveUser', { name: 'محاسب', pin: 'Abcd-9999', role: 'waiter' }), /أكتر من صلاحياتك/);
  api.call('saveUser', { name: 'ويتر', pin: 'Abcd-1234', role: 'waiter' });
  api.call('login', { name: 'محاسب', pin: 'Abcd-1234' });
  assert.throws(() => api.call('saveUser', { name: 'المالك', pin: 'Abcd-9999', role: 'owner' }), /حساب صاحب البيزنس/);
});

test('admin: an existing café keeps its accounts, old developer accounts lose the top role, a new secret replaces the old admin', () => {
  const db = openDb(':memory:');
  const old = createApi(db);
  old.call('setup', { name: 'المحاسب', pin: 'Abcd-1234' });
  old.call('login', { name: 'المحاسب', pin: 'Abcd-1234' });
  old.call('saveUser', { name: 'المالك', pin: 'Abcd-1234', role: 'owner' });
  old.call('login', { name: 'المالك', pin: 'Abcd-1234' });
  old.call('saveUser', { name: 'dev', pin: 'Abcd-1234', role: 'programmer' });
  const { api } = start(db);
  for (const name of ['المحاسب', 'المالك', 'dev']) assert.equal(api.call('login', { name, pin: 'Abcd-1234' }).admin, false);
  assert.equal(api.call('login', { name: 'mark', pin: PASS }).admin, true);
  assert.equal(user(api, 'dev').role, 'owner');
  const at = user(api, 'mark').id;
  start(db); // فتح تاني من غير تغيير
  assert.equal(user(api, 'mark').id, at);
  const next = start(db, makeAdmin('boss', `${PASS}x`)).api;
  assert.throws(() => next.call('login', { name: 'mark', pin: PASS }), /غلط/);
  assert.equal(next.call('login', { name: 'boss', pin: `${PASS}x` }).admin, true);
});

test('admin secrets: weak or missing ones stop the release, and only a hash is written', () => {
  assert.throws(() => adminFrom({}), /ADMIN_USERNAME, ADMIN_PASSWORD/);
  for (const bad of ['Short-1!', 'nodigitsorsymbols', 'has space 12345!', 'mark-Str0ng-2026!']) assert.throws(() => adminFrom({ ADMIN_USERNAME: 'mark', ADMIN_PASSWORD: bad }), /ADMIN_PASSWORD/);
  const made = adminFrom({ ADMIN_USERNAME: ' mark ', ADMIN_PASSWORD: `${PASS}\n` });
  assert.ok(!JSON.stringify(made).includes(PASS));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'admin-')), 'admin.json');
  assert.equal(readAdmin(file), null);
  fs.writeFileSync(file, JSON.stringify(made));
  assert.equal(start(undefined, readAdmin(file)).api.call('login', { name: 'mark', pin: PASS }).admin, true);
});
