const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec(`INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100), (2, 'شاي', 40);
    INSERT INTO ingredients (id, name, unit, unit_cost, stock, reorder_level) VALUES
      (1, 'لبن كامل الدسم', 'مل', 0.05, 5000, 1000), (2, 'لبن صويا', 'جرام', 0.28, 3000, 0), (3, 'بن', 'جرام', 0.6, 900, 200), (4, 'شاي سايب', 'جرام', 0.5, 300, 0);
    INSERT INTO recipes VALUES (1, 1, 200), (1, 3, 18), (2, 4, 3);`);
  const api = createApi(db);
  api.call('setup', { name: 'مدير', pin: '1234' });
  api.call('login', { name: 'مدير', pin: '1234' });
  const ing = (id) => db.prepare('SELECT * FROM ingredients WHERE id=?').get(id);
  const qty = (p, i) => db.prepare('SELECT qty FROM recipes WHERE product_id=? AND ingredient_id=?').get(p, i).qty;
  return { db, api, ing, qty };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('changing a unit converts stock, price, recipes and history, so value and drink cost do not move', () => {
  const { db, api, ing, qty } = setup();
  db.exec("INSERT INTO price_history (ingredient_id, price, prev_price, at, source) VALUES (3, 0.6, 0.5, '2026-01-01', 'manual')");
  db.exec("INSERT INTO stock_moves (order_id, ingredient_id, qty, at) VALUES (99, 3, -18, '2026-01-01')");
  const cost = () => api.call('pricingData').rows.map((r) => r.cost);
  const before = cost();
  api.call('changeUnit', { id: 3, unit: 'كيلو', factor: 1 / 1000 });
  assert.deepEqual([ing(3).unit, ing(3).stock, ing(3).unit_cost, ing(3).reorder_level, qty(1, 3)], ['كيلو', 0.9, 600, 0.2, 0.018]);
  assert.deepEqual(cost(), before);
  assert.deepEqual({ ...db.prepare('SELECT price, prev_price FROM price_history WHERE ingredient_id=3').get() }, { price: 600, prev_price: 500 });
  assert.equal(db.prepare('SELECT qty FROM stock_moves WHERE order_id=99').get().qty, -0.018);
  // رايح جاي بيرجع لنفس الأرقام
  api.call('changeUnit', { id: 3, unit: 'جرام', factor: 1000 });
  assert.deepEqual([ing(3).stock, ing(3).unit_cost, qty(1, 3)], [900, 0.6, 18]);
  // تحويل مش عشري: 1 فتلة = 3 جرام
  api.call('changeUnit', { id: 4, unit: 'فتلة', factor: 1 / 3 });
  near(ing(4).stock, 100); near(ing(4).unit_cost, 1.5); near(qty(2, 4), 1);
  assert.deepEqual(cost(), before);
  assert.ok(db.prepare("SELECT details FROM audit_log WHERE action='تغيير وحدة خامة' ORDER BY id DESC").get().details.includes('1 فتلة = 3 جرام'));
});

test('milk types stay on one scale, so swapping milk costs and uses the same after a change', () => {
  const { api, ing } = setup();
  const sell = () => {
    const stock = ing(2).stock * (ing(2).unit === 'لتر' ? 1000 : 1);
    const order = api.call('newOrder', { type: 'تيك أواي' });
    api.call('addItem', { orderId: order.id, productId: 1, milkId: 2 });
    const { items } = api.call('sendKitchen', { orderId: order.id });
    api.call('pay', { orderId: order.id, payments: [{ method: 'كاش', amount: api.call('order', { id: order.id }).subtotal }] });
    return { used: Math.round((stock - ing(2).stock * (ing(2).unit === 'لتر' ? 1000 : 1)) * 1e6) / 1e6, ticket: items[0].ingredients.map((i) => i.qty), price: items[0].price };
  };
  const before = sell();
  assert.deepEqual(api.call('unitPlan', { id: 1 }).together, ['لبن صويا']);
  api.call('changeUnit', { id: 1, unit: 'لتر', factor: 1 / 1000 });
  assert.deepEqual([ing(2).unit, ing(2).unit_cost], ['لتر', 280]);
  assert.deepEqual(sell(), before); // نفس السعر والاستهلاك، والتيكت لسه بالمل
  assert.equal(before.used, 200);
});

test('fixing only the name keeps numbers; bad input and cashiers are refused', () => {
  const { api, ing } = setup();
  api.call('changeUnit', { id: 2, unit: 'مل', factor: 1 });
  assert.deepEqual([ing(2).unit, ing(2).stock, ing(1).stock], ['مل', 3000, 5000]);
  assert.throws(() => api.call('changeUnit', { id: 3, unit: 'كيلو', factor: 0 }), /التحويل/);
  assert.throws(() => api.call('changeUnit', { id: 3, unit: ' ', factor: 1 }), /الوحدة/);
  assert.throws(() => api.call('changeUnit', { id: 3, unit: 'جرام', factor: 5 }), /نفس الوحدة/);
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('changeUnit', { id: 3, unit: 'كيلو', factor: 0.001 }), /مش مسموح/);
});

test('an invoice bought in grams can be cancelled after the unit became kilos, and stock returns exactly', () => {
  const { db, api, ing } = setup();
  const done = api.call('addPurchase', { supplierId: null, lines: [{ ingredientId: 3, qty: 1000, total: 600 }], invoiceTotal: 600, payments: { كاش: 600 } });
  const id = done?.id ?? db.prepare('SELECT MAX(id) AS id FROM purchases').get().id;
  assert.equal(ing(3).stock, 1900);
  api.call('changeUnit', { id: 3, unit: 'كيلو', factor: 0.001 });
  const line = db.prepare('SELECT unit, qty, total, unit_price FROM purchase_lines WHERE purchase_id=?').get(id);
  assert.deepEqual({ ...line }, { unit: 'كيلو', qty: 1, total: 600, unit_price: 600 });
  api.call('voidPurchase', { id, reason: 'غلط' });
  assert.ok(Math.abs(ing(3).stock - 0.9) < 1e-9);
});
