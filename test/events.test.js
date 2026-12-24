const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const { explain } = require('../electron/errors');

const pad = (n) => String(n).padStart(2, '0');
const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const time = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const started = () => { const d = new Date(Date.now() - 10 * 60000); return { day: day(d), time: time(d) }; };

function setup() {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100)");
  const api = createApi(db);
  api.call('setup', { name: 'مدير', pin: '1234' });
  api.call('login', { name: 'مدير', pin: '1234' });
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('saveEventPricing', { kinds: [{ name: 'عيد ميلاد', base: 500, perPerson: 20, minPerson: 50, hour: 100, freeHours: 2, cake: 150, food: 200 }, { name: 'اجتماع', base: 0 }] });
  return { db, api };
}
const booking = (extra = {}) => ({ kind: 'عيد ميلاد', customer: 'أستاذ سامي', ...started(), hours: 4, tables: [3, 4], guests: 10, cake: true, note: 'زينة زرقا', ...extra });

test('booking price: booking + guests + extra hours + outside cake, and minimum charge', () => {
  const { api } = setup();
  const q = api.call('quoteEvent', { kind: 'عيد ميلاد', guests: 10, hours: 4, cake: true });
  assert.equal(q.total, 500 + 200 + 200 + 150);
  assert.equal(q.minTotal, 500);
  assert.equal(api.call('quoteEvent', { kind: 'عيد ميلاد', guests: 10, hours: 1, food: true }).total, 500 + 200 + 200);
});

test('booked tables: no double booking, table opens for the booking only, fee goes on one bill and into the reports', () => {
  const { api, db } = setup();
  const e = api.call('saveEvent', booking());
  assert.equal(e.fee, 1050);
  assert.throws(() => api.call('saveEvent', booking({ customer: 'تاني', tables: [4, 5] })), /ترابيزة 4 محجوزة/);
  assert.equal(api.call('saveEvent', booking({ customer: 'تاني', tables: [5] })).tables[0], 5);
  assert.ok(api.call('quoteEvent', booking()).busy[3]);
  assert.throws(() => api.call('newOrder', { type: 'صالة', tableNo: 3 }), /محجوزة لـ أستاذ سامي/);

  const first = api.call('newOrder', { type: 'صالة', tableNo: 3, eventId: e.id });
  const second = api.call('newOrder', { type: 'صالة', tableNo: 4, eventId: e.id });
  // مفيش طلبات لسه: 1050 + المينيمم 500
  assert.equal(first.due, 1550);
  assert.equal(second.due, 0);
  api.call('addItem', { orderId: first.id, productId: 1 });
  api.call('addItem', { orderId: second.id, productId: 1 });
  // طلبات الترابيزتين 200 بتتحسب من المينيمم
  const bill = api.call('order', { id: first.id });
  assert.deepEqual([bill.event.base, bill.event.gap, bill.due], [1050, 300, 1450]);
  assert.throws(() => api.call('setOrderEvent', { orderId: second.id, eventId: e.id }), /متضافة على أوردر/);
  assert.throws(() => api.call('pay', { orderId: first.id, hospitality: true }), /رسوم حجز/);
  assert.throws(() => api.call('cancelEvent', { id: e.id, reason: 'x' }), /متضافة على أوردر/);
  // الخصم على الأصناف بس، مش على رسوم الحجز المتفق عليها
  const paid = api.call('pay', { orderId: first.id, discountPct: 10, discountReason: 'عميل دايم', payments: [{ method: 'كاش', amount: 1440 }] });
  assert.deepEqual([paid.total, paid.event_fee, paid.discount], [1440, 1350, 10]);
  assert.equal(paid.event.gap, 300);
  assert.equal(api.call('events').rows.find((x) => x.id === e.id).state, 'اتحاسب');
  assert.throws(() => api.call('saveEvent', booking({ id: e.id })), /اتحاسب/);
  api.call('pay', { orderId: second.id, payments: [{ method: 'كاش', amount: 100 }] });
  const range = { from: '2000-01-01', to: '2100-01-01' };
  const r = api.call('report', range);
  assert.deepEqual([r.gross, r.discount, r.events, r.net], [200, 10, 1350, 1540]);
  const tree = api.call('accountTree', range);
  assert.equal(tree.check, 0);
  assert.equal(tree.branches[0].accounts.find((a) => a.key === 'rev-events').balance, 1350);
  assert.equal(api.call('accountEntries', { key: 'rev-events', ...range }).rows.length, 1);
  // إلغاء الأوردر بيرجّع الحجز
  api.call('cancelOrder', { orderId: first.id, reason: 'غلط' });
  assert.equal(api.call('events').rows.find((x) => x.id === e.id).billed, false);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM events').get().c, 2);
});

test('fee added from the payment screen, removed again, and a bill with the fee only', () => {
  const { api } = setup();
  const later = new Date(Date.now() + 5 * 86400000);
  const e = api.call('saveEvent', booking({ day: day(later), time: '18:00', fee: 900, minPerson: 0 }));
  const o = api.call('newOrder', { type: 'تيك أواي' });
  assert.throws(() => api.call('pay', { orderId: o.id, payments: [] }), /الأوردر فاضي/);
  assert.equal(api.call('setOrderEvent', { orderId: o.id, eventId: e.id }).due, 900);
  assert.throws(() => api.call('closeShift', { actualCash: 0, actualElectronic: 0 }), /لسه مفتوح/);
  assert.equal(api.call('setOrderEvent', { orderId: o.id, eventId: null }).due, 0);
  api.call('setOrderEvent', { orderId: o.id, eventId: e.id });
  assert.equal(api.call('pay', { orderId: o.id, payments: [{ method: 'كاش', amount: 900 }] }).total, 900);
  assert.equal(api.call('billableEvents').length, 0);
});

test('service and tax on the booking fee only when the setting is on', () => {
  const { api } = setup();
  api.call('saveSettings', { taxOn: '1', taxRate: '14' });
  const e = api.call('saveEvent', booking({ fee: 1000, minPerson: 0 }));
  const o = api.call('newOrder', { type: 'صالة', tableNo: 3, eventId: e.id });
  assert.equal(api.call('order', { id: o.id }).due, 1000);
  api.call('saveSettings', { eventTaxed: '1' });
  assert.equal(api.call('order', { id: o.id }).due, 1140);
});

test('cashier cannot go under the price list; cancelling frees the tables', () => {
  const { api } = setup();
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('saveEvent', booking({ fee: 10 })), /أقل من التسعيرة/);
  assert.throws(() => api.call('saveEventPricing', { kinds: [{ name: 'x' }] }), /مش مسموح/);
  const e = api.call('saveEvent', booking());
  assert.throws(() => api.call('cancelEvent', { id: e.id }), /سبب إلغاء/);
  api.call('cancelEvent', { id: e.id, reason: 'العميل اعتذر' });
  assert.ok(api.call('newOrder', { type: 'صالة', tableNo: 3 }).id);
});

test('audit log: every change is written, with user, device, before and after; search and summaries', () => {
  const { api, db } = setup();
  assert.throws(() => api.call('login', { name: 'كاشير', pin: 'غلط' }), /الباسورد غلط/);
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('saveSettings', { tableCount: 5 }), /مش مسموح/);
  const o = api.call('newOrder', { type: 'صالة', tableNo: 7 });
  const item = api.call('addItem', { orderId: o.id, productId: 1 }).items[0];
  api.call('setQty', { itemId: item.id, qty: 3 });
  api.call('login', { name: 'مدير', pin: '1234' });
  api.call('saveProduct', { id: 1, name: 'لاتيه', category: 'أخرى', price: 120, active: true });
  api.call('saveSettings', { tableCount: 25 });
  const phone = api.createSession();
  phone.call('login', { name: 'كاشير', pin: '5555' });

  const all = api.call('audit');
  const seen = all.rows.map((r) => r.action);
  for (const a of ['محاولة دخول غلط', 'محاولة مرفوضة', 'فتح أوردر', 'إضافة صنف', 'تعديل كمية', 'تعديل منتج', 'تعديل الإعدادات', 'تسعير المناسبات']) assert.ok(seen.includes(a), a);
  assert.equal(all.rows[0].device, 'موبايل / تابلت');
  assert.match(all.rows.find((r) => r.action === 'تعديل منتج').details, /السعر 100 ← 120/);
  assert.match(all.rows.find((r) => r.action === 'تعديل الإعدادات').details, /عدد الترابيزات: فاضي ← 25/);
  assert.equal(all.byUser.reduce((s, u) => s + u.count, 0), all.total);
  // البحث: كلمات بأي ترتيب، ومن غير فرق في الهمزات والتاء المربوطة
  assert.equal(api.call('audit', { q: 'ترابيزه 7' }).rows[0].action, 'فتح أوردر');
  assert.equal(api.call('audit', { q: 'اوردر كاشير', action: 'إضافة صنف' }).total, 1);
  assert.equal(api.call('audit', { user: 'كاشير', q: "100%' OR 1=1" }).total, 0);
  assert.equal(api.call('audit', { from: '2001-01-01', to: '2001-01-02' }).total, 0);
  assert.equal(api.call('audit', { limit: 2 }).rows.length, 2);
  // القراية بس متتسجلش
  const n = db.prepare('SELECT COUNT(*) c FROM audit_log').get().c;
  for (const h of ['menu', 'openOrders', 'report', 'books', 'stock', 'events', 'audit', 'alerts']) api.call(h, { from: '2000-01-01', to: '2100-01-01' });
  assert.equal(db.prepare('SELECT COUNT(*) c FROM audit_log').get().c, n);
});

test('technical errors come out in Arabic with the screen action and what to do', () => {
  const e = (code, message = code) => Object.assign(new Error(message), { code });
  assert.match(explain(e('EBUSY'), 'exportSales'), /«تصدير شيت المبيعات».*Excel/);
  assert.match(explain(new Error('Invalid printer settings'), 'print'), /الطابعة المختارة/);
  assert.match(explain(new Error('UNIQUE constraint failed: suppliers.name'), 'saveSupplier'), /الاسم ده متسجل/);
  assert.match(explain(new Error("Can't find end of central directory : is this a zip file ?"), 'importCount'), /مش ملف Excel سليم/);
  assert.match(explain(new Error('weird thing')), /مشكلة غير متوقعة/);
  assert.equal(explain({ userMessage: 'اكتب السبب' }, 'pay'), 'اكتب السبب');
});

test('guest scanning a booked table gets an apology and the free tables; the booking guests can order once staff open it', () => {
  const { api } = setup();
  api.call('saveSettings', { guestOrders: '1', tableCount: '6' });
  const keys = Object.fromEntries(api.call('tableKeys').map((k, i) => [i + 1, k.key]));
  const e = api.call('saveEvent', booking());
  const soon = new Date(Date.now() + 30 * 60000);
  api.call('saveEvent', booking({ customer: 'قريب', day: day(soon), time: time(soon), tables: [5] }));
  api.call('newOrder', { type: 'صالة', tableNo: 1 });
  const order = (table) => api.public.guestOrder({ table, key: keys[table], items: [{ productId: 1, qty: 1 }] });
  const menu = api.public.guestMenu({ table: 3, key: keys[3] });
  // 1 عليها أوردر، 3 و4 محجوزين، 5 محجوزة بعد نص ساعة
  assert.deepEqual(menu.held.free, [2, 6]);
  assert.equal(menu.products, undefined);
  assert.ok(!JSON.stringify(menu).includes('سامي'));
  assert.throws(() => order(3), /آسفين.*محجوزة.*المتاحة: 2، 6/);
  assert.throws(() => api.public.guestMenu({ table: 3, key: 'x' }), /الكود/);
  assert.ok(order(2).order.id);
  const mine = api.call('newOrder', { type: 'صالة', tableNo: 3, eventId: e.id });
  assert.ok(api.public.guestMenu({ table: 3, key: keys[3] }).products.length);
  assert.equal(order(3).order.id, mine.id);
});
