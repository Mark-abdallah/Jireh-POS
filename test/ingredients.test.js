// إضافة الخامات وتعديلها ومسحها
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  const api = createApi(db);
  api.call('setup', { name: 'المدير', pin: '1234' });
  api.call('login', { name: 'المدير', pin: '1234' });
  return { db, api };
}
const names = (api) => api.call('stock').map((i) => i.name);

test('an ingredient is added with its stock, edited, and a never used one is deleted for good', () => {
  const { db, api } = setup();
  const id = api.call('addIngredient', { name: 'بندق', unit: 'جرام', unitCost: 2, stock: 500 });
  const row = api.call('stock').find((i) => i.id === id);
  assert.deepEqual([row.name, row.unit, row.unit_cost, row.stock], ['بندق', 'جرام', 2, 500]);
  api.call('renameIngredient', { id, name: 'بندق محمص' });
  api.call('saveIngredient', { ...row, stock: 300, unit_cost: 3 });
  assert.equal(api.call('ingredientUse', { id }).history, false);
  api.call('deleteIngredient', { id });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ingredients WHERE id=?').get(id).n, 0);
  assert.throws(() => api.call('addIngredient', { name: 'x', unit: 'جرام', stock: -1 }));
});

test('a sold ingredient leaves recipes, preps and every list, old sales keep their cost, and its name is free again', () => {
  const { db, api } = setup();
  const nuts = api.call('addIngredient', { name: 'بندق', unit: 'جرام', unitCost: 2, stock: 500 });
  const milk = api.call('addIngredient', { name: 'لبن كامل الدسم', unit: 'مل', unitCost: 1, stock: 1000 });
  const mix = api.call('addIngredient', { name: 'خلطة', unit: 'جرام' });
  db.exec(`INSERT INTO products (id, name, category, price) VALUES (1, 'لاتيه بندق', 'قهوة', 100), (2, 'كيك بندق', 'حلويات', 100);
    INSERT INTO recipes VALUES (1, ${nuts}, 10), (1, ${milk}, 100), (2, ${nuts}, 20)`);
  api.call('savePrep', { id: mix, yieldQty: 10, rows: [{ ingredientId: nuts, qty: 5 }, { ingredientId: milk, qty: 5 }] });
  const order = api.call('newOrder', { type: 'صالة', tableNo: '1' }).id;
  api.call('addItem', { orderId: order, productId: 1 });
  api.call('pay', { orderId: order, payments: [{ method: 'كاش', amount: 100 }] });
  const moves = () => db.prepare('SELECT COUNT(*) AS n, SUM(qty) AS q FROM stock_moves').get();
  const was = { ...moves() };
  assert.ok(was.n >= 2);

  const use = api.call('ingredientUse', { id: nuts });
  assert.deepEqual([use.products, use.preps, use.history, use.baseMilk], [['كيك بندق', 'لاتيه بندق'], ['خلطة'], true, false]);
  assert.equal(api.call('ingredientUse', { id: milk }).baseMilk, true);
  assert.throws(() => api.call('deleteIngredient', { id: nuts }), /3 وصفة/); // لازم يكون شاف القايمة
  api.call('deleteIngredient', { id: nuts, seen: 3 });

  assert.ok(!names(api).some((n) => n.includes('بندق')));
  assert.ok(!api.call('kitchenData').ingredients.some((i) => i.id === nuts));
  assert.ok(!api.call('stockCountData').rows.some((i) => i.id === nuts));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM recipes WHERE ingredient_id=?').get(nuts).n, 0);
  assert.equal(db.prepare('SELECT unit_cost FROM ingredients WHERE id=?').get(mix).unit_cost, 0.5); // التحضير اتحسب من غيرها
  assert.deepEqual({ ...moves() }, was);
  assert.throws(() => api.call('deleteIngredient', { id: nuts }), /مش موجودة/);
  assert.throws(() => api.call('saveRecipe', { productId: 2, rows: [{ ingredientId: nuts, qty: 1 }] }), /اختار الخامة/);
  // نفس الاسم يتضاف من جديد ويتمسح تاني
  const again = api.call('addIngredient', { name: 'بندق', unit: 'كيلو' });
  assert.notEqual(again, nuts);
  // التحضير بيتمسح مع خامته
  api.call('deleteIngredient', { id: mix, seen: 0 });
  assert.equal(api.call('kitchenData').preps.length, 0);
});
