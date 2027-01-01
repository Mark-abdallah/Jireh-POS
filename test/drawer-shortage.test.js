// عجز الدرج بينزل خصم على مرتب صاحب الحساب اللي قفل اليوم
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  db.exec(`INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0');
    INSERT INTO employees (id, name, job, base_salary) VALUES (1,'أحمد','كاشير',3000),(2,'سارة علي','كاشير',3000)`);
  const api = createApi(db);
  const as = (name) => api.call('login', { name, pin: '1234' });
  api.call('setup', { name: 'م', pin: '1234' });
  as('م');
  for (const name of ['احمد', 'سارة']) api.call('saveUser', { name, pin: '1234', role: 'cashier' });
  const close = (name, actualCash, electronic = 0) => {
    as(name); api.call('openingCash', { amount: 500 });
    const d = api.call('drawer'); const r = api.call('closeShift', { actualCash, actualElectronic: electronic });
    as('م'); return { to: d.chargeTo, charged: r.charged && { ...r.charged }, id: r.id };
  };
  const cuts = () => db.prepare("SELECT employee_id AS e, amount, voided FROM adjustments WHERE kind='خصم' ORDER BY id").all().map((r) => [r.e, r.amount, r.voided]);
  return { db, api, as, close, cuts };
}

test('the shortage goes to the employee behind the signed-in account, matched by name or linked by hand', () => {
  const { api, close, cuts } = setup();
  const first = close('احمد', 450);
  assert.deepEqual([first.to, first.charged], ['أحمد', { name: 'أحمد', amount: 50 }]);
  // حساب مش مربوط: بيتقفل عادي، ومحدش بيتحمل، وبيطلع تنبيه
  assert.deepEqual(close('سارة', 480).charged, null);
  assert.ok(api.call('alerts').some((a) => /منزلش على حد: حساب سارة/.test(a.text || a.message || JSON.stringify(a))));
  const sara = api.call('users').find((u) => u.name === 'سارة');
  assert.equal(sara.employeeId, 0);
  api.call('linkUser', { id: sara.id, employeeId: 2 });
  assert.deepEqual(close('سارة', 480).charged, { name: 'سارة علي', amount: 20 });
  assert.deepEqual(cuts(), [[1, 50, 0], [2, 20, 0]]);
  // بيتخصم من المرتب، والمحاسب يقدر يلغيه
  const row = api.call('payroll').summary.find((s) => s.id === 1);
  assert.equal(row.otherCuts, 50);
  api.call('voidAdjustment', { id: 1 });
  assert.equal(api.call('dayReport', { shiftId: first.id }).charged, null);
  assert.throws(() => { api.call('login', { name: 'احمد', pin: '1234' }); api.call('linkUser', { id: sara.id, employeeId: 1 }); });
});

test('no charge when the drawer is right, over, short only in electronic, or the rule is off', () => {
  const { db, api, close, cuts } = setup();
  close('احمد', 500); close('احمد', 530);
  db.exec("INSERT INTO orders (id, type, status, created_at, shift_id, total) VALUES (900,'تيك أواي','paid','x',(SELECT MAX(id)+1 FROM shifts),100); INSERT INTO payments (order_id, method, amount) VALUES (900,'فيزا',100)");
  close('احمد', 500, 0);
  api.call('linkUser', { id: api.call('users').find((u) => u.name === 'احمد').id, employeeId: 0 });
  assert.equal(close('احمد', 400).to, null);
  api.call('linkUser', { id: api.call('users').find((u) => u.name === 'احمد').id, employeeId: 1 });
  api.call('saveSettings', { cashierCharge: '0' });
  close('احمد', 400);
  assert.deepEqual(cuts(), []);
});
