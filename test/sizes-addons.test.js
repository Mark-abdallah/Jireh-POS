const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const receipts = require('../electron/receipts');

function setup() {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec(`INSERT INTO products (id, name, name_en, category, price) VALUES (1, 'لاتيه', 'Latte', 'ساخن', 50), (2, 'كيك', 'Cake', 'حلو', 30), (3, 'قهوة سنجل', 'Single', 'ساخن', 40), (4, 'قهوة دبل', 'Double', 'ساخن', 60), (5, 'شوت إسبريسو', 'Espresso shot', 'إضافات', 30), (6, 'مكسرات', '', 'إضافات', 20);
    INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'بن', 'جرام', 1, 1000), (2, 'كوب ساخن مقاس 8', 'قطعة', 3, 100), (3, 'كوب ساخن مقاس 12', 'قطعة', 5, 50), (4, 'لبن', 'مل', 0.1, 10000), (5, 'بندق', 'جرام', 2, 500);
    INSERT INTO recipes VALUES (1, 1, 10), (1, 4, 100), (1, 2, 1), (3, 1, 8), (4, 1, 16), (5, 1, 9), (6, 5, 5);`);
  const api = createApi(db);
  api.call('setup', { name: 'مدير', pin: '1234' });
  api.call('login', { name: 'مدير', pin: '1234' });
  const stock = (id) => db.prepare('SELECT stock FROM ingredients WHERE id=?').get(id).stock;
  const product = (id) => db.prepare('SELECT * FROM products WHERE id=?').get(id);
  const byName = (name) => db.prepare('SELECT * FROM products WHERE name=?').get(name);
  const recipe = (id) => db.prepare('SELECT ingredient_id AS i, qty AS q FROM recipes WHERE product_id=? ORDER BY ingredient_id').all(id).map((r) => [r.i, r.q]);
  const card = (id) => api.call('menu').products.find((p) => p.id === id);
  const sizes = () => api.call('saveSizes', { id: 1, rows: [{ id: 1, size: 'وسط', sizeEn: 'Medium', price: 50 }, { size: 'كبير', sizeEn: 'Large', price: 70, factor: 1.5, cup: 3 }] });
  return { db, api, stock, product, byName, recipe, card, sizes };
}
const pay = (api, orderId, amount) => api.call('pay', { orderId, payments: [{ method: 'كاش', amount }] });

test('a product gets sizes: each has its own price, scaled recipe and cup, in one menu card', () => {
  const { api, stock, byName, recipe, card, sizes } = setup();
  sizes();
  const big = byName('لاتيه كبير');
  assert.deepEqual(recipe(big.id), [[1, 15], [3, 1], [4, 150]]); // المكونات مرة ونص، والكوباية الأكبر مكان التانية
  assert.deepEqual([big.price, big.category, big.name_en], [70, 'ساخن', 'Latte Large']);
  const latte = card(1);
  assert.deepEqual([latte.name, latte.shown, latte.sizes.map((s) => [s.id, s.size, s.sizeEn, s.shown])], ['لاتيه', 50, [[1, 'وسط', 'Medium', 50], [big.id, 'كبير', 'Large', 70]]]);
  assert.equal(api.call('menu').products.filter((p) => p.name.startsWith('لاتيه')).length, 1);
  const o = api.call('newOrder', { type: 'تيك أواي' });
  api.call('addItem', { orderId: o.id, productId: 1 });
  const { items } = api.call('addItem', { orderId: o.id, productId: big.id });
  // الحجم مكتوب مرة واحدة: في الاسم أو جنبه
  assert.deepEqual(items.map((i) => [i.name, i.options, i.price]), [['لاتيه', 'وسط', 50], ['لاتيه كبير', '', 70]]);
  const paid = pay(api, o.id, 120);
  assert.equal(paid.cost, 10 + 10 + 3 + 15 + 15 + 5);
  assert.deepEqual([stock(1), stock(2), stock(3), stock(4)], [975, 99, 49, 9750]);
});

test('two products already in the menu become sizes of one, and go back when removed', () => {
  const { api, product, recipe, card } = setup();
  assert.ok(api.call('productSizes', { id: 3 }).others.some((p) => p.id === 4));
  api.call('saveSizes', { id: 3, title: 'قهوة تركي', titleEn: 'Turkish coffee', rows: [{ id: 3, size: 'سنجل', sizeEn: 'Single', price: 40 }, { from: 4, size: 'دبل', sizeEn: 'Double', price: 65 }] });
  assert.deepEqual([card(3).name, card(3).name_en, card(3).sizes.map((s) => [s.id, s.size, s.price])], ['قهوة تركي', 'Turkish coffee', [[3, 'سنجل', 40], [4, 'دبل', 65]]]);
  assert.deepEqual([product(4).name, recipe(4)], ['قهوة دبل', [[1, 16]]]); // الاسم والوصفة زي ما هم
  assert.throws(() => api.call('deleteProduct', { id: 3 }), /أحجام/);
  assert.throws(() => api.call('saveSizes', { id: 1, rows: [{ id: 1, size: 'ا', price: 5 }, { from: 4, size: 'ب', price: 6 }] }), /حجم في منتج تاني/);
  assert.throws(() => api.call('saveSizes', { id: 3, rows: [{ id: 3, size: 'سنجل', price: 40 }, { id: 4, size: 'سنجل', price: 65 }] }), /مكرر/);
  api.call('saveProduct', { ...product(3), category: 'قهوة' });
  assert.equal(product(4).category, 'قهوة'); // القسم واحد لكل الأحجام
  api.call('saveSizes', { id: 3, rows: [] });
  assert.equal(card(3).name, 'قهوة سنجل');
  assert.equal(card(4).name, 'قهوة دبل');
  assert.deepEqual([product(3).size_name, product(3).size_title, product(4).size_of], [null, null, null]);
});

test('renaming the product renames the sizes the app named, and a hidden size leaves the card', () => {
  const { api, product, byName, card, sizes } = setup();
  sizes();
  const { id } = byName('لاتيه كبير');
  api.call('saveProduct', { ...product(1), name: 'كافيه لاتيه', name_en: 'Cafe Latte' });
  assert.deepEqual([product(id).name, product(id).name_en], ['كافيه لاتيه كبير', 'Cafe Latte Large']);
  api.call('saveSizes', { id: 1, rows: [{ id: 1, size: 'وسط', price: 50 }, { id, size: 'كبير', price: 70, active: false }] });
  assert.equal(card(1).sizes, undefined);
  assert.throws(() => api.call('addItem', { orderId: api.call('newOrder', { type: 'تيك أواي' }).id, productId: id }), /مش موجود/);
  assert.deepEqual(api.call('productSizes', { id }).rows.map((r) => [r.size, r.active]), [['وسط', true], ['كبير', false]]);
});

test('add-ons appear only with the chosen sections or products, and follow the drink quantity, price, stock and cost', () => {
  const { api, stock, card } = setup();
  assert.equal(api.call('addAddons', { ids: [5, 6] }), 2);
  api.call('saveAddonTargets', { ids: [5], sections: ['ساخن'] });
  api.call('saveAddonTargets', { ids: [6], sections: [], products: [2] });
  assert.deepEqual([card(1).addons, card(2).addons, card(5).addons], [[5], [6], []]);
  const o = api.call('newOrder', { type: 'تيك أواي' });
  assert.throws(() => api.call('addItem', { orderId: o.id, productId: 1, addons: [{ id: 6, n: 1 }] }), /مش متاحة مع/);
  assert.throws(() => api.call('addItem', { orderId: o.id, productId: 1, addons: [{ id: 5, n: 6 }] }), /العدد/);
  api.call('addItem', { orderId: o.id, productId: 1, addons: [{ id: 5, n: 2 }] });
  api.call('addItem', { orderId: o.id, productId: 1 });
  let { items } = api.call('addItem', { orderId: o.id, productId: 1, addons: [{ id: 5, n: 2 }] }); // نفس الإضافات = نفس السطر
  assert.deepEqual(items.map((i) => [i.name, i.qty, i.price, !!i.for_item]), [['لاتيه', 2, 50, false], ['شوت إسبريسو', 4, 30, true], ['لاتيه', 1, 50, false]]);
  assert.throws(() => api.call('setQty', { itemId: items[1].id, qty: 3 }), /العدد لكل واحد/);
  ({ items } = api.call('setQty', { itemId: items[0].id, qty: 3 }).order);
  assert.equal(items[1].qty, 6);
  ({ items } = api.call('setQty', { itemId: items[1].id, qty: 3 }).order);
  assert.deepEqual(items.map((i) => i.qty), [3, 3, 1]);
  const paid = pay(api, o.id, 4 * 50 + 3 * 30);
  assert.equal(paid.cost, 4 * 23 + 3 * 9);
  assert.equal(stock(1), 1000 - 40 - 27);
  // شيل الصنف بيشيل إضافاته
  const p = api.call('newOrder', { type: 'تيك أواي' });
  const one = api.call('addItem', { orderId: p.id, productId: 1, addons: [{ id: 5, n: 1 }] }).items[0];
  assert.equal(api.call('setQty', { itemId: one.id, qty: 0 }).order.items.length, 0);
});

test('wifi is an add-on with a price only: alone on the order, no stock, and never on the kitchen ticket', () => {
  const { db, api } = setup();
  const id = api.call('saveAddon', { name: 'واي فاي', nameEn: 'WiFi', price: 25, kitchen: false, sections: [], products: [], rows: [] });
  assert.ok(api.call('menu').addons.some((a) => a.id === id && a.price === 25 && a.nameEn === 'WiFi'));
  assert.ok(!api.call('menu').products.some((p) => p.id === id)); // مش كارت في المنيو
  const o = api.call('newOrder', { type: 'صالة', tableNo: 1 });
  api.call('addItem', { orderId: o.id, productId: id });
  assert.equal(api.call('sendKitchen', { orderId: o.id }).items.length, 0);
  api.call('addItem', { orderId: o.id, productId: 2 });
  assert.deepEqual(api.call('sendKitchen', { orderId: o.id }).items.map((i) => i.name), ['كيك']);
  const before = db.prepare('SELECT COUNT(*) AS n FROM stock_moves').get().n;
  const paid = pay(api, o.id, 55);
  assert.deepEqual([paid.total, paid.cost, db.prepare('SELECT COUNT(*) AS n FROM stock_moves').get().n], [55, 0, before]);
  assert.ok(receipts.customer(api.call('order', { id: o.id }), {}).includes('واي فاي'));
  // متوقفة: مبتتضافش تاني
  api.call('saveAddon', { id, name: 'واي فاي', price: 25, on: false });
  assert.ok(!api.call('menu').addons.some((a) => a.id === id));
  assert.throws(() => api.call('addItem', { orderId: api.call('newOrder', { type: 'تيك أواي' }).id, productId: id }), /مش موجود/);
});

test('add-on setup: names stay unique, sections rename with it, and an old sale is never wiped', () => {
  const { db, api, card } = setup();
  assert.throws(() => api.call('saveAddon', { name: 'لاتيه', price: 5 }), /منتج اسمه/);
  assert.throws(() => api.call('saveAddon', { name: '', price: 5 }), /اسم الإضافة/);
  api.call('addAddons', { ids: [5] });
  api.call('saveAddonTargets', { ids: [5], sections: ['ساخن'] });
  api.call('saveSection', { was: 'ساخن', name: 'مشروبات ساخنة', nameEn: 'Hot' });
  assert.deepEqual(card(1).addons, [5]);
  const setupData = api.call('addonSetup');
  assert.deepEqual(setupData.rows.map((r) => [r.name, r.price, r.cost, r.sections]), [['شوت إسبريسو', 30, 9, ['مشروبات ساخنة']]]);
  const extra = api.call('saveAddon', { name: 'كريمة', price: 15, rows: [{ ingredientId: 4, qty: 20 }], sections: ['مشروبات ساخنة'] });
  assert.equal(api.call('addonSetup').rows.find((r) => r.id === extra).cost, 2);
  api.call('removeAddon', { id: extra, wipe: true });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products WHERE id=?').get(extra).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM addon_targets WHERE addon_id=?').get(extra).n, 0);
  api.call('removeAddon', { id: 5 });
  assert.ok(card(5)); // رجعت منتج عادي
  assert.deepEqual(card(1).addons, []);
});

test('waste, void and packaging treat the drink and its add-ons as one', () => {
  const { db, api, stock } = setup();
  api.call('addAddons', { ids: [5] });
  api.call('saveAddonTargets', { ids: [5], sections: ['ساخن'] });
  const o = api.call('newOrder', { type: 'صالة', tableNo: 1 });
  api.call('addItem', { orderId: o.id, productId: 1, addons: [{ id: 5, n: 1 }] });
  let items = api.call('addItem', { orderId: o.id, productId: 1, addons: [{ id: 5, n: 1 }] }).items;
  const ticket = receipts.kitchen(o, api.call('sendKitchen', { orderId: o.id }).items, {});
  assert.ok(ticket.indexOf('+ 2 × شوت إسبريسو') > ticket.indexOf('2 × لاتيه'));
  assert.throws(() => api.call('wasteItem', { itemId: items[1].id, kind: 'طبيعي', qty: 1, note: 'وقع', remake: false }), /على الصنف نفسه/);
  const w = api.call('wasteItem', { itemId: items[0].id, kind: 'طبيعي', qty: 1, note: 'وقع', remake: false });
  assert.deepEqual(w.order.items.map((i) => i.qty), [1, 1]);
  const row = db.prepare('SELECT * FROM waste ORDER BY id DESC').get();
  assert.match(row.item, /لاتيه.*شوت/);
  assert.equal(row.cost, 10 + 10 + 9); // كوباية الصالة داخلية
  assert.equal(stock(1), 1000 - 19);
  assert.deepEqual(api.call('packing', { orderId: o.id }).lines.map((l) => l.name), ['لاتيه']); // الإضافة مش سطر تغليف
  items = w.order.items;
  const v = api.call('setQty', { itemId: items[0].id, qty: 0, reason: 'العميل مشي' });
  assert.deepEqual(v.ticket.map((i) => [i.name, i.qty]), [['لاتيه', 1], ['شوت إسبريسو', 1]]);
  assert.equal(v.order.items.length, 0);
});

test('the guest page: sizes and add-ons for the new page, the flat list for the old one, and the request keeps them', () => {
  const { api, byName, sizes } = setup();
  sizes();
  const big = byName('لاتيه كبير').id;
  api.call('addAddons', { ids: [5, 6] });
  api.call('saveAddonTargets', { ids: [5], sections: ['ساخن'] });
  api.call('saveSettings', { guestOrders: '1' });
  const { key } = api.call('tableKeys')[1];
  const at = { table: 2, key, lang: 'en' };
  const old = api.public.guestMenu(at);
  assert.ok(old.products.some((p) => p.id === big) && !('addons' in old) && !old.products.some((p) => p.sizes));
  const menu = api.public.guestMenu({ ...at, v: 2 });
  const latte = menu.products.find((p) => p.id === 1);
  assert.deepEqual(latte.sizes.map((s) => [s.id, s.size, s.sizeEn, s.price, s.addons]), [[1, 'وسط', 'Medium', 50, [5]], [big, 'كبير', 'Large', 70, [5]]]);
  assert.deepEqual(menu.addons.map((a) => [a.id, a.price]), [[5, 30], [6, 20]]);
  assert.ok(!JSON.stringify(menu).includes('unit_cost'));
  assert.throws(() => api.public.guestRequest({ ...at, items: [{ productId: big, qty: 1, addons: [{ id: 6, n: 1 }] }] }), /مش متاحة مع/);
  api.public.guestRequest({ ...at, items: [{ productId: big, qty: 2, addons: [{ id: 5, n: 2 }] }] });
  const [request] = api.call('guestRequests');
  assert.deepEqual([request.total, request.items[0].addons.map((a) => [a.name, a.n])], [2 * (70 + 60), [['شوت إسبريسو', 2]]]);
  const { order, items } = api.call('decideGuest', { id: request.id, ok: true });
  assert.deepEqual(api.call('order', { id: order.id }).items.map((i) => [i.name, i.qty, i.price, i.sent]), [['لاتيه كبير', 2, 70, 1], ['شوت إسبريسو', 4, 30, 1]]);
  assert.equal(items.length, 2);
  const mine = api.public.guestMenu({ ...at, v: 2 }).mine;
  assert.deepEqual(mine.map((l) => [l.name, l.qty, !!l.extra]), [['لاتيه كبير', 2, false], ['شوت إسبريسو', 4, true]]);
  const bill = receipts.customer(api.call('order', { id: order.id }), {}, api.public.names());
  assert.match(bill, /2 × Latte Large[\s\S]*\+ 4 × Espresso shot/);
});
