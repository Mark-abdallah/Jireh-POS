// لبن كل وصفة: الأنواع المفتوحة فيها وكمية كل نوع
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  db.exec(`INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0');
    INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1,'بن','جرام',1,9000),(2,'لبن كامل الدسم','مل',0.05,9000),(3,'لبن لوز','مل',0.12,9000),(4,'لبن شوفان','مل',0.2,9000);
    INSERT INTO products (id, name, category, price) VALUES (1,'لاتيه','قهوة',100),(2,'شاي','شاي',50),(3,'كابتشينو','قهوة',90);
    INSERT INTO recipes VALUES (1,1,18),(1,2,200),(2,1,5),(3,1,18),(3,2,150)`);
  const api = createApi(db);
  api.call('setup', { name: 'م', pin: '1234' });
  api.call('login', { name: 'م', pin: '1234' });
  const product = (id) => api.call('menu').products.find((p) => p.id === id);
  const rows = (id) => db.prepare('SELECT ingredient_id AS ingredientId, qty FROM recipes WHERE product_id=? ORDER BY rowid').all(id);
  const save = (id, milk, r = rows(id)) => api.call('saveRecipe', { productId: id, rows: r, milk });
  const sell = (productId, milkId) => {
    const o = api.call('newOrder', { type: 'تيك أواي' });
    const item = api.call('addItem', { orderId: o.id, productId, milkId }).items[0];
    const ticket = api.call('sendKitchen', { orderId: o.id }).items[0].ingredients.filter((g) => g.name.startsWith('لبن')).map((g) => [g.name, g.qty]);
    api.call('pay', { orderId: o.id, payments: [{ method: 'كاش', amount: item.price }] });
    return { price: item.price, options: item.options, ticket };
  };
  const stock = (id) => db.prepare('SELECT stock FROM ingredients WHERE id=?').get(id).stock;
  return { db, api, product, rows, save, sell, stock };
}

test('each recipe opens its own milks with their amounts: menu, price, ticket and stock follow', () => {
  const { product, save, sell, stock, api } = setup();
  save(1, { types: [2, 3], qty: { 3: 150 } });
  const p = product(1);
  assert.deepEqual([p.hasMilk, p.milk.id, p.milk.others.map((m) => m.id)], [true, 2, [3]]);
  assert.deepEqual(Object.keys(p.prices).filter((k) => k.endsWith('-0')), ['0-0', '3-0']);
  // 150×0.12 − 200×0.05 = 8، × 1.5 = 12 لأقرب 5
  assert.deepEqual(sell(1, 3), { price: 110, options: 'لبن لوز', ticket: [['لبن لوز', 150]] });
  assert.equal(stock(3), 8850);
  assert.deepEqual(sell(1).ticket, [['لبن كامل الدسم', 200]]);
  assert.throws(() => sell(1, 4), /مش متاح/);
  // الوصفة اللي محدش لمسها زي ما هي
  assert.equal(product(3).milk, undefined);
  assert.deepEqual(sell(3, 4).ticket, [['لبن شوفان', 150]]);
  assert.deepEqual(api.call('recipeMilk', { productId: 1 }).mine.sort(), [2, 3]);
});

test('the milk in the ingredients keeps one amount, closing the choice keeps it, and a missing amount is refused', () => {
  const { product, rows, save, sell } = setup();
  save(1, { types: [2, 3], qty: { 2: 999 } }); // من غير كمية = زي المكونات
  save(1, undefined, rows(1).map((r) => (r.ingredientId === 2 ? { ...r, qty: 180 } : r)));
  assert.deepEqual([sell(1).ticket, sell(1, 3).ticket], [[['لبن كامل الدسم', 180]], [['لبن لوز', 200]]]);
  assert.throws(() => save(1, { types: [2, 3], qty: { 3: '' } }), /كمية لبن لوز/);
  assert.equal(product(1).milk.others.length, 1);
  // نوع واحد غير المكتوب: المشروب بينزل بيه على طول
  save(1, { types: [3], qty: { 3: 170 } });
  assert.equal(product(1).hasMilk, false);
  assert.deepEqual([sell(1).price, sell(1).ticket], [100, [['لبن لوز', 170]]]);
  save(1, { types: [] });
  assert.equal(product(1).hasMilk, false);
  assert.deepEqual(sell(1).ticket, [['لبن كامل الدسم', 180]]);
  // وصفة من غير لبن في مكوناتها
  assert.throws(() => save(2, { types: [3] }), /كمية لبن لوز/);
  save(2, { types: [3, 4], qty: { 3: 40, 4: 30 } });
  const { id, others } = product(2).milk;
  const amount = { 3: 40, 4: 30 };
  assert.deepEqual([sell(2).ticket[0][1], sell(2, others[0].id).ticket[0][1], sell(2).ticket.length], [amount[id], amount[others[0].id], 1]);
});

test('own milks follow sizes, unit changes, and removed milk types', () => {
  const { db, api, product, save, sell } = setup();
  save(1, { types: [2, 3, 4], qty: { 3: 150, 4: 160 } });
  api.call('changeUnit', { id: 2, unit: 'لتر', factor: 0.001 });
  assert.equal(db.prepare('SELECT qty FROM product_milks WHERE product_id=1 AND ingredient_id=3').get().qty, 0.15);
  assert.deepEqual(sell(1, 3).ticket, [['لبن لوز', 150]]);
  api.call('saveMilkTypes', { base: 2, types: [{ id: 2 }, { id: 3 }] });
  assert.deepEqual(product(1).milk.others.map((m) => m.id), [3]);
  api.call('deleteIngredient', { id: 4, seen: 0 });
  save(3, { types: [3], qty: { 3: 0.1 } });
  api.call('saveMilkTypes', { base: 2, types: [{ id: 2 }] });
  assert.equal(product(3).hasMilk, false);
  assert.deepEqual(sell(3).ticket, [['لبن كامل الدسم', 150]]);
});
