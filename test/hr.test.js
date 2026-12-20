const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi, localDate } = require('../electron/api');

const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDate(d); };
const PHOTO = 'data:image/jpeg;base64,AAAA';

function setup() {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  const saved = [];
  const api = createApi(db, { save: (x) => { saved.push(x); return `f${saved.length}.jpg`; }, read: () => PHOTO });
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveEmployee', { name: 'مدير الصالة', baseSalary: 6000, pin: '1111' });
  api.call('saveEmployee', { name: 'باريستا', baseSalary: 3000, pin: '2222', managerId: 1, workFrom: '10:00', workTo: '18:00', mealAllowance: 900 });
  return { db, api, p: api.public };
}

test('leave rules: notice, casual limit, sick attachment, overlap and tree approval', () => {
  const { api, p } = setup();
  const me = { id: 2, pin: '2222' };
  assert.throws(() => p.requestLeave({ ...me, type: 'اعتيادي', from: day(1), to: day(1) }), /قبلها بـ 2/);
  assert.throws(() => p.requestLeave({ ...me, type: 'عارضة', from: day(0), to: day(3) }), /3 يوم/);
  assert.throws(() => p.requestLeave({ ...me, type: 'مرضي', from: day(-1), to: day(1) }), /ترفق/);
  const sick = p.requestLeave({ ...me, type: 'مرضي', from: day(-1), to: day(1), attachment: PHOTO }).id;
  assert.throws(() => p.requestLeave({ ...me, type: 'عارضة', from: day(0), to: day(0) }), /متسجلة/);
  const annual = p.requestLeave({ ...me, type: 'اعتيادي', from: day(5), to: day(7) }).id;

  // المدير المباشر بس اللي يوافق من موبايله
  assert.throws(() => p.decideLeave({ ...me, leaveId: sick, approve: true }), /مديره المباشر/);
  const boss = p.portal({ id: 1, pin: '1111' });
  assert.deepEqual(boss.approvals.map((l) => l.id), [sick, annual]);
  assert.equal(p.leaveFile({ id: 1, pin: '1111', leaveId: sick }), PHOTO);
  p.decideLeave({ id: 1, pin: '1111', leaveId: sick, approve: true });
  assert.throws(() => p.decideLeave({ id: 1, pin: '1111', leaveId: annual, approve: false }), /سبب/);
  p.decideLeave({ id: 1, pin: '1111', leaveId: annual, approve: false, note: 'زحمة' });
  assert.deepEqual(p.portal(me).leaves.map((l) => l.status), ['rejected', 'approved']);

  // القواعد بتتعدل من الإعدادات
  api.call('saveHrPolicy', { leaveTypes: [{ name: 'عارضة', maxDays: 5, noticeDays: 0, retroDays: 0, fileAfterDays: '' }, { name: 'زواج', maxDays: 7, noticeDays: 0, retroDays: 0, fileAfterDays: '' }] });
  assert.ok(p.requestLeave({ ...me, type: 'زواج', from: day(10), to: day(16) }).id);
  assert.throws(() => p.requestLeave({ ...me, type: 'اعتيادي', from: day(20), to: day(20) }), /اختار نوع/); // اتوقف
  assert.throws(() => api.call('saveEmployee', { id: 1, name: 'مدير الصالة', managerId: 2 }), /يلف/);
});

test('punch uses real time and schedule, allowance opens per worked day, HR report', () => {
  const { db, api, p } = setup();
  const me = { id: 2, pin: '2222' };
  assert.throws(() => p.punch({ ...me, action: 'out', photo: PHOTO }), /مفيش تسجيل دخول/);
  assert.equal(p.punch({ ...me, action: 'in', photo: PHOTO }).action, 'تسجيل دخول');
  assert.throws(() => p.punch({ ...me, action: 'in', photo: PHOTO }), /سجّل خروج/);
  const row = db.prepare('SELECT * FROM attendance').get();
  assert.deepEqual([row.from_time, row.to_time], ['10:00', '18:00']);

  // 900 ÷ 30 × يوم واحد = 30 ج
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'قهوة', 20)");
  const allow = () => api.call('staffAllowances')[0];
  assert.deepEqual([allow().days, allow().remaining], [1, 30]);
  const order = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: order.id, productId: 1 });
  api.call('addItem', { orderId: order.id, productId: 1 });
  assert.throws(() => api.call('pay', { orderId: order.id, staffId: 2 }), /المدفوع لازم يساوي 10/);
  api.call('setQty', { itemId: api.call('order', { id: order.id }).items[0].id, qty: 1 });
  const paid = api.call('pay', { orderId: order.id, staffId: 2 });
  assert.deepEqual([paid.total, paid.hospitality], [0, 20]);
  assert.equal(allow().remaining, 10);

  const report = api.call('hrReport', { from: day(-3), to: day(0) });
  const r = report.rows.find((x) => x.name === 'باريستا');
  assert.deepEqual([r.manager, r.present, r.mealsUsed, r.schedule], ['مدير الصالة', 1, 20, '10:00-18:00']);
  assert.ok(report.types.includes('مرضي'));
});
