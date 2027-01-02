// إجمالي الخزن: أرصدة كل خزنة من حركة البرنامج كلها
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

test('each box shows what it holds: sales, expenses, transfers, closing, and a balance set by hand', () => {
  const db = openDb(':memory:');
  db.exec("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0'),('payPhotos','0'),('requirePhotos','0'); INSERT INTO products (id, name, category, price) VALUES (1,'قهوة','ساخن',100)");
  const api = createApi(db);
  api.call('setup', { name: 'م', pin: '1234' });
  api.call('login', { name: 'م', pin: '1234' });
  api.call('saveUser', { name: 'سارة', pin: '1234', role: 'cashier' });
  api.call('openingCash', { amount: 50 });
  const sell = (method, qty) => { const { id } = api.call('newOrder', { type: 'تيك أواي' }); for (let i = 0; i < qty; i++) api.call('addItem', { orderId: id, productId: 1 }); api.call('pay', { orderId: id, payments: [{ method, amount: qty * 100 }] }); return id; };
  const of = () => Object.fromEntries(api.call('boxes').rows.map((r) => [r.box, r.balance]));
  sell('كاش', 10); sell('إنستاباي', 3);
  const gone = sell('إنستاباي', 2);
  const spend = (amount, method, fromDrawer) => api.call('addExpense', { category: 'نت', kind: 'ثابت', amount, method, fromDrawer });
  spend(40, 'إنستاباي');
  api.call('addTransfer', { from: 'كاش', to: 'إنستاباي', amount: 200, reason: 'إيداع', takenBy: 'كريم' });
  api.call('addOwnerEntry', { kind: 'مسحوبات شخصية', amount: 30, details: 'بيت' });
  assert.equal(of().drawer, api.call('shift').expectedCash);
  assert.deepEqual([of().drawer, of()['إنستاباي'], of()['فيزا']], [820, 660, 0]);
  api.call('cancelOrder', { orderId: gone, reason: 'غلط' });
  assert.equal(of()['إنستاباي'], 460);
  // الرصيد الفعلي، والحركة بعده بتتحسب عليه
  api.call('setBox', { box: 'إنستاباي', amount: 5000 });
  sell('إنستاباي', 1);
  assert.equal(of()['إنستاباي'], 5100);
  assert.throws(() => api.call('setBox', { box: 'drawer', amount: 1 }), /الدرج/);
  assert.throws(() => api.call('setBox', { box: 'x', amount: 1 }), /مش موجودة/);
  const before = api.call('boxes').total;
  api.call('closeShift', { actualCash: 820, actualElectronic: 0 });
  // التقفيل: الكاش خرج من الدرج ومضاعش من الإجمالي
  assert.deepEqual([of().drawer, of().safe, api.call('boxes').total], [0, 770, before]);
  api.call('setBox', { box: 'safe', amount: 820 });
  api.call('openingCash', { amount: 100 });
  assert.deepEqual([of().drawer, of().safe], [100, 720]);
  const moves = api.call('boxMoves', { box: 'إنستاباي' });
  assert.ok(moves.some((m) => m.what === 'ظبط الرصيد' && m.amount === 4540) && moves.some((m) => m.what === 'مصروف' && m.amount === -40));
  assert.equal(moves.reduce((s, m) => s + m.amount, 0), 5100);
  api.call('savePayMethods', { rows: api.call('payMethods').map((m) => ({ was: m.name, ...m, name: m.name === 'إنستاباي' ? 'البنك' : m.name })) });
  assert.equal(of()['البنك'], 5100);
  api.call('login', { name: 'سارة', pin: '1234' });
  assert.throws(() => api.call('boxes'), /مش مسموح/);
});
