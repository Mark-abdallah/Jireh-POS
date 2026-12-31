const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec(`INSERT INTO products (id, name, price) VALUES (1, 'نعناع', 40), (2, 'قهوة', 50), (3, 'مياه', 10);
    INSERT INTO ingredients (id, name, unit, unit_cost, stock, sweetener_dose) VALUES (1, 'سكر بني', 'جرام', 0.16, 1000, 10), (2, 'عسل نحل', 'جرام', 0.175, 1000, 15), (3, 'سكر استيفيا', 'جرام', 9, 1000, 2), (4, 'ورق نعناع', 'جرام', 0.1, 1000, 0);
    INSERT INTO recipes VALUES (1, 2, 30), (1, 4, 5), (2, 1, 7.5), (3, 4, 1);`);
  const api = createApi(db);
  api.call('setup', { name: 'مدير', pin: '1234' });
  api.call('login', { name: 'مدير', pin: '1234' });
  const stock = (id) => db.prepare('SELECT stock FROM ingredients WHERE id=?').get(id).stock;
  const sell = (item) => {
    const order = api.call('newOrder', { type: 'تيك أواي' });
    api.call('addItem', { orderId: order.id, ...item });
    const { items } = api.call('sendKitchen', { orderId: order.id });
    const full = api.call('order', { id: order.id });
    api.call('pay', { orderId: order.id, payments: [{ method: 'كاش', amount: full.subtotal }] });
    return { ...full.items[0], ticket: items[0].ingredients };
  };
  return { db, api, stock, sell, product: (id) => api.call('menu').products.find((p) => p.id === id) };
}

test('a honey drink offers the sweetener choice, and the chosen one goes into the recipe, stock, ticket and price', () => {
  const { sell, stock, product } = setup();
  assert.equal(product(1).sweet.name, 'عسل نحل');
  assert.equal(product(1).hasSugar, false); // صفحة الزبون القديمة متعرضش سكر بني على إنه الأساسي
  assert.equal(product(2).sweet.name, 'سكر بني');
  assert.equal(product(3).sweet, null);
  const sugar = sell({ productId: 1, sweetenerId: 1 });
  assert.deepEqual([stock(1), stock(2), stock(4)], [980, 1000, 995]); // جرعتين عسل = جرعتين سكر
  assert.deepEqual([sugar.options, sugar.price], ['سكر بني', 40]);
  assert.ok(sugar.ticket.some((i) => i.name === 'سكر بني' && i.qty === 20) && !sugar.ticket.some((i) => i.name === 'عسل نحل'));
  const stevia = sell({ productId: 1, sweetenerId: 3 });
  assert.equal(stock(3), 996);
  assert.equal(stevia.price, product(1).prices['0-3']);
  assert.ok(stevia.price > 40);
});

test('the recipe sweetener itself is recorded as the default, and a product without one ignores the choice', () => {
  const { sell, stock } = setup();
  const honey = sell({ productId: 1, sweetenerId: 2 });
  assert.deepEqual([honey.sweetener_id, honey.options, stock(2)], [null, '', 970]);
  assert.equal(sell({ productId: 3, sweetenerId: 1 }).options, '');
  assert.equal(stock(1), 1000);
});

test('the owner edits the sweetener list and switches the choice off per product; a cashier cannot', () => {
  const { api, sell, stock, product } = setup();
  api.call('saveSweeteners', { rows: [{ id: 1, dose: 10 }, { id: 2, dose: 20 }] });
  assert.deepEqual(api.call('menu').sweeteners.map((s) => s.id), [1, 2]);
  assert.throws(() => sell({ productId: 1, sweetenerId: 3 }), /التحلية مش موجودة/);
  assert.throws(() => api.call('saveSweeteners', { rows: [{ id: 1, dose: 0 }] }), /جرعة/);
  assert.equal(api.call('menu').sweeteners.length, 2);
  api.call('saveProduct', { id: 1, name: 'نعناع', category: 'أخرى', price: 40, active: 1, sweet_choice: 0 });
  assert.equal(product(1).sweet, null);
  sell({ productId: 1, sweetenerId: 1 });
  assert.deepEqual([stock(1), stock(2)], [1000, 970]);
  api.call('saveProduct', { id: 1, name: 'نعناع', category: 'أخرى', price: 45, active: 1 });
  assert.equal(product(1).sweet, null); // تعديل السعر مبيرجعش الاختيار
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('saveSweeteners', { rows: [] }), /مش مسموح/);
});
