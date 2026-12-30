const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec("INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1,'بن','جرام',1,400),(2,'لبن','مل',0.05,900),(3,'سكر','جرام',0.02,5000),(4,'صوص','جرام',0.5,0)");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  api.call('saveSupplier', { name: 'مورد البن' });
  return { db, api, orders: () => api.call('supplyOrders') };
}

test('low ingredients are listed under their own supplier, never below the minimum order', () => {
  const { api, orders } = setup();
  assert.deepEqual([orders().groups.length, orders().noLevel], [0, 4]);
  assert.equal(api.call('saveSupplyRules', { rows: [{ id: 1, reorder_level: 500, min_order: 1000, supplier_id: 1 }, { id: 2, reorder_level: 1000, min_order: 250 }, { id: 3, reorder_level: 1000 }] }).count, 3);
  const [bean, general] = orders().groups;
  assert.deepEqual([bean.name, bean.items.map((i) => [i.name, i.qty])], ['مورد البن', [['بن', 1000]]]);
  assert.deepEqual([general.name, general.id, general.items.map((i) => [i.name, i.qty])], ['توريد عام', null, [['لبن', 250]]]);
  // الشاشة القديمة للمخزن مبتمسحش البيانات دي
  api.call('saveIngredient', { id: 1, stock: 400, reorder_level: 500, unit_cost: 1 });
  assert.equal(orders().groups[0].items[0].min_order, 1000);
  assert.throws(() => api.call('saveSupplyRules', { rows: [{ id: 1, min_order: -5 }] }));
  assert.throws(() => api.call('saveSupplyRules', { rows: [{ id: 1, supplier_id: 99 }] }), /المورد/);
});

test('suggested quantity covers the days until the next order, from real usage', () => {
  const { db, api, orders } = setup();
  const today = new Date().toLocaleDateString('en-CA');
  db.prepare("INSERT INTO stock_moves (order_id, ingredient_id, qty, at) VALUES (1,1,-2800,?),(2,3,-3500,?)").run(`${today} 10:00:00`, `${today} 10:00:00`);
  api.call('saveSupplyRules', { rows: [{ id: 1, reorder_level: 500, min_order: 1000 }, { id: 3, reorder_level: 2000, min_order: 1000 }] });
  const item = (name) => orders().groups[0].items.find((i) => i.name === name);
  assert.deepEqual([item('بن').weekly, item('بن').qty], [2800, 3000]); // 500 + 2800 - 400 = 2900
  assert.deepEqual([item('سكر').low, item('سكر').soon], [false, true]); // 5000 - 3500 أقل من الحد
  api.call('saveSupplyDays', { cycleDays: 14 });
  assert.equal(item('بن').qty, 6000);
  assert.throws(() => api.call('saveSupplyDays', { cycleDays: 0 }), /60/);
});

test('an order waits until its invoice arrives, comes back when the invoice is voided, and can be cancelled', () => {
  const { api, orders } = setup();
  api.call('saveSupplyRules', { rows: [{ id: 1, reorder_level: 500, min_order: 1000, supplier_id: 1 }, { id: 4, reorder_level: 100, min_order: 500, supplier_id: 1 }] });
  assert.throws(() => api.call('sendSupplyOrder', { supplierId: 1, items: [{ id: 1, qty: 999 }] }), /أقل كمية/);
  api.call('sendSupplyOrder', { supplierId: 1, items: [{ id: 1, qty: 1000 }, { id: 4, qty: 500 }] });
  assert.deepEqual([orders().groups.length, orders().waiting[0].items.length], [0, 2]);
  assert.throws(() => api.call('sendSupplyOrder', { supplierId: 1, items: [{ id: 1, qty: 1000 }] }), /متطلبة/);
  assert.throws(() => api.call('deleteIngredient', { id: 4 }), /طلبية/);
  const inv = api.call('addPurchase', { supplierId: 1, invoiceTotal: 1000, payments: { كاش: 1000 }, lines: [{ ingredientId: 1, qty: 1000, total: 1000 }] });
  assert.deepEqual(orders().waiting[0].items.map((i) => i.name), ['صوص']);
  api.call('voidPurchase', { id: inv.id, reason: 'غلط' });
  assert.equal(orders().waiting[0].items.length, 2);
  api.call('cancelSupplyOrder', { id: orders().waiting[0].id });
  assert.deepEqual([orders().waiting.length, orders().groups[0].items.length], [0, 2]);
});

test('the order day alert shows only on that day, and the whole feature can be closed', () => {
  const { api } = setup();
  api.call('saveSupplyRules', { rows: [{ id: 1, reorder_level: 500, supplier_id: 1 }] });
  const alert = () => api.call('alerts').find((a) => a.key.startsWith('supply-'));
  const now = new Date().getDay();
  assert.equal(alert(), undefined);
  api.call('saveSupplyDays', { days: [{ id: 1, day: (now + 1) % 7 }] });
  assert.equal(alert(), undefined);
  api.call('saveSupplyDays', { days: [{ id: 1, day: String(now) }] });
  assert.match(alert().text, /مورد البن: 1 صنف/);
  assert.deepEqual(alert().go, ['orders']);
  assert.throws(() => api.call('saveSupplyDays', { days: [{ id: 1, day: 9 }] }));
  api.call('saveUser', { name: 'المالك', pin: '9999', role: 'owner' });
  api.call('login', { name: 'المالك', pin: '9999' });
  api.call('savePermissions', { closed: ['orders'] });
  assert.equal(alert(), undefined);
  assert.throws(() => api.call('supplyOrders'), /مقفولة/);
});
