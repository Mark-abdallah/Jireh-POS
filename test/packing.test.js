const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const receipts = require('../electron/receipts');

function setup() {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec(`INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 50), (2, 'كيك', 30);
    INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'بن', 'جرام', 1, 1000), (2, 'كوب ساخن مقاس 8', 'قطعة', 3, 100), (3, 'طبق تغليف كبير', 'قطعة', 2, 50);
    INSERT INTO recipes VALUES (1, 1, 10), (1, 2, 1), (2, 1, 1);`);
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  const stock = (id) => db.prepare('SELECT stock FROM ingredients WHERE id=?').get(id).stock;
  const open = (type, tableNo) => { const o = api.call('newOrder', { type, tableNo }); api.call('addItem', { orderId: o.id, productId: 1 }); return o.id; };
  const pay = (orderId, amount = 50) => api.call('pay', { orderId, payments: [{ method: 'كاش', amount }] });
  return { db, api, stock, open, pay };
}

test('a table order uses the in-house cup, takeaway still uses the paper cup', () => {
  const { api, stock, open, pay } = setup();
  const table = open('صالة', 1);
  assert.deepEqual(api.call('sendKitchen', { orderId: table }).items[0].ingredients.map((i) => i.name), ['بن']);
  assert.equal(pay(table).cost, 10);
  assert.equal(stock(2), 100);
  assert.equal(pay(open('تيك أواي')).cost, 13);
  assert.equal(stock(2), 99);
  api.call('savePacking', { inside: false, ids: [2, 3] });
  pay(open('صالة', 1));
  assert.equal(stock(2), 98);
});

test('packaging is free, sent to the kitchen, deducted with the payment and hidden from the bill', () => {
  const { api, stock, open, pay } = setup();
  const id = open('صالة', 2);
  assert.throws(() => api.call('addPacking', { orderId: id, items: [] }), /علّم/);
  assert.throws(() => api.call('addPacking', { orderId: id, items: [{ id: 1, qty: 1 }] }), /مش موجود/);
  assert.deepEqual(api.call('packing', { orderId: id }).lines[0].packs, [{ id: 2, qty: 1, once: false }]);
  const r = api.call('addPacking', { orderId: id, items: [{ id: 2, qty: 2 }, { id: 3, qty: 1 }] });
  assert.deepEqual(r.items.map((i) => [i.name, i.ingredients.map((g) => [g.name, g.qty])]), [['تغليف', [['كوب ساخن مقاس 8', 2], ['طبق تغليف كبير', 1]]]]);
  assert.equal(r.order.due, 50);
  assert.equal(stock(2), 100);
  // الكاشير يقدر يرجع فيه من غير سبب
  const line = r.order.items.find((i) => i.pack_id === 2);
  assert.equal(api.call('setQty', { itemId: line.id, qty: 1 }).voided.qty, 1);
  assert.ok(!receipts.customer(api.call('order', { id }), {}).includes('تغليف'));
  const paid = pay(id);
  assert.deepEqual([paid.total, paid.cost, stock(2), stock(3)], [50, 15, 99, 49]);
  api.call('cancelOrder', { orderId: id, reason: 'تجربة' });
  assert.deepEqual([stock(2), stock(3), stock(1)], [100, 50, 1000]);
});

test('a customer who already paid can still get packaging, until the day is closed', () => {
  const { db, api, stock, open, pay } = setup();
  const id = open('صالة', 3);
  pay(id);
  const r = api.call('addPacking', { orderId: id, items: [{ id: 2, qty: 1 }] });
  assert.deepEqual([r.order.total, r.order.cost, stock(2)], [50, 13, 99]);
  const day = api.call('salesReport', { from: '2000-01-01', to: '2100-01-01' });
  assert.equal(day.cashiers.staff[0].items, 1); // التغليف مش صنف مباع
  db.prepare('UPDATE orders SET shift_id=999 WHERE id=?').run(id);
  assert.throws(() => api.call('addPacking', { orderId: id, items: [{ id: 2, qty: 1 }] }), /اتقفل/);
});

test('the packaging list is the owner choice, and the ready materials are added once', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const has = () => { const db = openDb(path.join(dir, 'a.db')); const n = db.prepare("SELECT COUNT(*) AS n FROM ingredients WHERE name IN ('طبق تغليف','كفر','كب هولدر','كيس تغليف')").get().n; return { db, n }; };
  let x = has(); assert.equal(x.n, 0); // برنامج جديد من غير خامات
  x.db.exec("INSERT INTO ingredients (name, unit) VALUES ('بن', 'جرام')"); x.db.close();
  x = has(); assert.equal(x.n, 4); x.db.exec("DELETE FROM ingredients WHERE name='كفر'"); x.db.close();
  x = has(); assert.equal(x.n, 3); assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM pack_groups').get().n, 2); x.db.close();
  const { api } = setup();
  const names = () => api.call('packingSetup').rows.map((r) => r.name);
  assert.deepEqual(names().sort(), ['طبق تغليف كبير', 'كوب ساخن مقاس 8'].sort());
  api.call('savePacking', { inside: true, ids: [2, 1] });
  assert.deepEqual(names().sort(), ['بن', 'كوب ساخن مقاس 8'].sort());
});

test('any answer to a table clears its call for everyone', () => {
  const { api, open } = setup();
  api.call('saveSettings', { guestOrders: '1' });
  const { key } = api.call('tableKeys')[4];
  const ring = () => { api.public.callWaiter({ table: 5, key }); assert.equal(api.call('waiterCalls').calls.length, 1); };
  const clear = () => assert.equal(api.call('waiterCalls').calls.length, 0);
  ring();
  const request = () => { api.public.guestRequest({ table: 5, key, items: [{ productId: 1, qty: 1 }] }); return api.call('guestRequests')[0].id; };
  api.call('decideGuest', { id: request(), ok: true }); clear();
  ring(); api.call('decideGuest', { id: request(), ok: false, reason: 'خلص' }); clear();
  ring(); open('صالة', 6); assert.equal(api.call('waiterCalls').calls.length, 1); // ترابيزة تانية
  const id = open('صالة', 5); clear();
  ring(); api.call('markBilled', { orderId: id }); clear();
});

test('takeaway packs itself by product type, a table takes none of it, and packing it later suggests the same', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));
  const file = path.join(dir, 'a.db');
  let db = openDb(file);
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  // كافيه نزّل نسخة التغليف الأولى قبل كده
  db.exec(`INSERT INTO settings VALUES ('packingReady','1');
    INSERT INTO products (id, name, price, category) VALUES (1, 'لاتيه', 50, 'قهوة'), (2, 'آيس لاتيه', 60, 'قهوة'), (3, 'وافل', 70, 'وافل'), (4, 'كوكيز', 20, 'حلويات');
    INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1, 'بن', 'جرام', 1, 1000), (2, 'كوب ساخن مقاس 8', 'قطعة', 3, 100), (3, 'كوب بارد مقاس 16', 'قطعة', 4, 100), (4, 'طبق تغليف', 'قطعة', 2, 100), (5, 'كفر', 'قطعة', 1, 100);
    INSERT INTO recipes VALUES (1, 1, 10), (1, 2, 1), (2, 1, 10), (2, 3, 1), (4, 1, 5);`);
  db.close(); db = openDb(file);
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  db.exec("UPDATE ingredients SET unit_cost=0.5, stock=100 WHERE name='كب هولدر'; UPDATE ingredients SET unit_cost=1.5, stock=100 WHERE name='كيس تغليف'");
  const api = createApi(db);
  api.call('setup', { name: 'محاسب', pin: '1234' });
  api.call('login', { name: 'محاسب', pin: '1234' });
  const used = () => Object.fromEntries(db.prepare("SELECT name, 100-stock AS n FROM ingredients WHERE id<>1 AND stock<>100").all().map((r) => [r.name, r.n]));
  const make = (type, tableNo) => { const o = api.call('newOrder', { type, tableNo }); for (const p of [2, 1, 1, 1, 3, 4]) api.call('addItem', { orderId: o.id, productId: p }); return o.id; };
  const all = { 'كوب بارد مقاس 16': 1, 'كوب ساخن مقاس 8': 3, 'كب هولدر': 4, 'كيس تغليف': 6, 'طبق تغليف': 2, 'كفر': 2 };
  // الجاهز: كيس واحد لكل المشروبات، وكيس لكل قطعة حلويات
  assert.equal(api.call('order', { id: make('تيك أواي') }).auto_pack.find((p) => p.name === 'كيس تغليف').qty, 1 + 2);
  db.exec('UPDATE pack_group_items SET once=0'); // باقي الاختبار: كافيه بيحط كيس لكل كوباية
  const away = make('تيك أواي');
  assert.deepEqual(Object.fromEntries(api.call('order', { id: away }).auto_pack.map((p) => [p.name, p.qty])), all);
  const ticket = api.call('sendKitchen', { orderId: away }).items;
  assert.ok(ticket.find((i) => i.product_id === 1).ingredients.some((g) => g.name === 'كب هولدر' && g.qty === 3));
  assert.equal(ticket.flatMap((i) => i.ingredients).filter((g) => g.name === 'كيس تغليف').reduce((s, g) => s + g.qty, 0), 6);
  const paid = api.call('pay', { orderId: away, payments: [{ method: 'كاش', amount: 300 }] });
  assert.deepEqual(used(), all);
  assert.equal(paid.cost, 45 + 4 + 9 + 2 + 9 + 4 + 2);
  assert.equal(paid.items.reduce((s, i) => s + i.cost, 0), paid.cost);
  api.call('cancelOrder', { orderId: away, reason: 'تجربة' });
  assert.deepEqual(used(), {});
  // الترابيزة: الكفر بس، ولو غيّر رأيه بيتقترح نفس تغليف التيك أواي
  const table = make('صالة', 1);
  assert.deepEqual(api.call('order', { id: table }).auto_pack, [{ name: 'كفر', qty: 2 }]); // الحلويات بطبق داخلي وكفر
  const recipes = api.call('packingRecipes');
  assert.deepEqual(recipes.rules[4].filter((r) => r.dine).map((r) => r.ingredientId), [5]);
  assert.equal(recipes.rules[4].length, 3);
  assert.ok(api.call('sendKitchen', { orderId: table }).items.every((i) => i.ingredients.every((g) => ['بن', 'كفر'].includes(g.name))));
  // الكاشير بيعلّم على كام صنف، والأدوات بتتحسب من كل صنف
  const { lines } = api.call('packing', { orderId: table });
  const tools = (picks) => { const sum = {}; for (const [l, n] of picks) for (const p of l.packs) sum[p.id] = (sum[p.id] || 0) + p.qty * n; return Object.entries(sum).map(([id, qty]) => ({ id: Number(id), qty })); };
  const pack = (picks) => api.call('addPacking', { orderId: table, items: tools(picks), lines: picks.map(([l, n]) => ({ itemId: l.itemId, qty: n })) });
  const latte = lines.find((l) => l.name === 'لاتيه');
  const first = pack([[latte, 2]]);
  // تيكت المطبخ: الصنف وتحته أدواته
  assert.deepEqual(first.items.map((i) => [i.name, i.qty, i.ingredients.map((g) => [g.name, g.qty])]), [['غلف: لاتيه', 2, [['كوب ساخن مقاس 8', 2], ['كب هولدر', 2], ['كيس تغليف', 2]]]]);
  assert.ok(receipts.kitchen(first.order, api.withIngredients(first.items), {}).includes('• كب هولدر: 2'));
  assert.equal(api.call('packing', { orderId: table }).lines.find((l) => l.name === 'لاتيه').left, 1);
  assert.throws(() => pack([[latte, 2]]), /الباقي للتغليف 1/);
  pack([...lines.filter((l) => l !== latte).map((l) => [l, 1]), [latte, 1]]);
  assert.ok(api.call('packing', { orderId: table }).lines.every((l) => l.left === 0));
  api.call('pay', { orderId: table, payments: [{ method: 'كاش', amount: 300 }] });
  assert.deepEqual(used(), all);
});

test('the owner edits the packaging groups, and a new product follows its section', () => {
  const { db, api, stock, pay } = setup();
  db.exec("UPDATE products SET category='حلويات' WHERE id=2");
  api.call('savePackRules', { groups: [{ id: 'new1', name: 'أكل', items: [{ id: 3, qty: 2, once: false }] }], products: { 2: 'new1' } });
  db.exec("INSERT INTO products (id, name, price, category) VALUES (9, 'براونيز', 30, 'حلويات')");
  const sell = () => { const o = api.call('newOrder', { type: 'تيك أواي' }); api.call('addItem', { orderId: o.id, productId: 9 }); pay(o.id, 30); };
  sell(); assert.equal(stock(3), 48);
  const { groups, products } = api.call('packingSetup');
  assert.equal(products.find((p) => p.id === 9).group, groups[0].id);
  assert.throws(() => api.call('savePackRules', { groups: [{ ...groups[0], items: [{ id: 3, qty: 0 }] }] }), /عدد/);
  assert.throws(() => api.call('savePackRules', { groups: [{ ...groups[0], items: [{ id: 1, qty: 1 }] }] }), /مش موجود/);
  api.call('savePackRules', { groups, products: { 9: 0 } });
  sell(); assert.equal(stock(3), 48);
  api.call('savePackRules', { groups: [] });
  assert.ok(api.call('packingSetup').products.every((p) => p.group === 0));
});

test('an item set to once per order is packed once, and removing all packaging lets the items be packed again', () => {
  const { db, api, stock, pay } = setup();
  api.call('savePackRules', { groups: [{ id: 'n', name: 'الكل', items: [{ id: 3, qty: 1, once: true }] }], products: { 1: 'n', 2: 'n' } });
  const away = api.call('newOrder', { type: 'تيك أواي' }).id;
  for (const p of [1, 1, 2]) api.call('addItem', { orderId: away, productId: p });
  pay(away, 130);
  assert.equal(stock(3), 49);
  const id = api.call('newOrder', { type: 'صالة', tableNo: 1 }).id;
  api.call('addItem', { orderId: id, productId: 2 });
  const [line] = api.call('packing', { orderId: id }).lines;
  assert.deepEqual(line.packs, [{ id: 3, qty: 1, once: true }]);
  const r = api.call('addPacking', { orderId: id, items: [{ id: 3, qty: 1 }, { id: 2, qty: 1 }], lines: [{ itemId: line.itemId, qty: 1 }] });
  assert.deepEqual(r.items.map((i) => [i.name, i.ingredients.map((g) => g.name)]), [['غلف: كيك', ['طبق تغليف كبير']], ['تغليف زيادة', ['كوب ساخن مقاس 8']]]);
  assert.equal(api.call('packing', { orderId: id }).lines[0].left, 0);
  for (const i of r.order.items.filter((x) => x.pack_id)) api.call('setQty', { itemId: i.id, qty: 0 });
  assert.equal(api.call('packing', { orderId: id }).lines[0].left, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM order_items WHERE order_id=?').get(id).n, 1);
});

test('a takeaway order moves to a free table and stops using takeaway packaging', () => {
  const { api, stock, open, pay } = setup();
  const id = open('تيك أواي');
  api.call('sendKitchen', { orderId: id });
  const busy = open('صالة', 1);
  assert.throws(() => api.call('toTable', { orderId: id, tableNo: 1 }), /أوردر مفتوح/);
  assert.throws(() => api.call('toTable', { orderId: id, tableNo: 0 }), /اختار الترابيزة/);
  assert.throws(() => api.call('toTable', { orderId: busy, tableNo: 2 }), /مش تيك/);
  const r = api.call('toTable', { orderId: id, tableNo: 2 });
  assert.deepEqual([r.order.type, r.order.table_no, r.order.auto_pack], ['صالة', 2, []]);
  assert.match(receipts.kitchen(r.order, api.withIngredients(r.items), {}), /ترابيزة 2[\s\S]*اتقلب ترابيزة[\s\S]*لاتيه/);
  assert.equal(api.call('openOrders').length, 2);
  assert.equal(pay(id).cost, 10);
  assert.equal(stock(2), 100);
});

test('the chef edits recipes, batches and packaging, and nothing about prices or sales', () => {
  const { db, api } = setup();
  api.call('saveUser', { name: 'شيف', pin: '1234', role: 'chef' });
  const chef = api.createSession();
  assert.deepEqual(chef.call('login', { name: 'شيف', pin: '1234' }).features, ['chef']);
  assert.ok(chef.call('kitchenData').recipes.length);
  chef.call('saveRecipe', { productId: 1, rows: [{ ingredientId: 1, qty: 12 }, { ingredientId: 2, qty: 1 }] });
  assert.equal(db.prepare('SELECT qty FROM recipes WHERE product_id=1 AND ingredient_id=1').get().qty, 12);
  chef.call('savePrep', { id: 3, yieldQty: 5, rows: [{ ingredientId: 1, qty: 2 }] });
  chef.call('makeBatch', { id: 3, count: 1 });
  const { groups } = chef.call('packingSetup');
  chef.call('savePackRules', { groups, products: {} });
  assert.ok(chef.call('packingRecipes').ids.length);
  chef.call('alerts'); chef.call('settings');
  for (const [name, args] of [['openOrders'], ['setProductPrice', { id: 1, price: 1 }], ['pricingData'], ['saveProduct', {}], ['createRecipe', {}], ['payroll'], ['report', {}], ['drawer'], ['users'], ['saveSettings', {}]]) assert.throws(() => chef.call(name, args), undefined, name);
  chef.call('logout');
  // صاحب البيزنس يقفلها من الصلاحيات
  api.call('saveUser', { name: 'المالك', pin: '1234', role: 'owner' });
  api.call('login', { name: 'المالك', pin: '1234' });
  api.call('savePermissions', { closed: ['chef'] });
  chef.call('login', { name: 'شيف', pin: '1234' });
  assert.throws(() => chef.call('kitchenData'), /مسموح|مقفولة/);
});

test('the cashier sees each product ingredients before adding it, without cups, and it can be turned off', () => {
  const { api } = setup();
  const menu = api.call('menu');
  assert.equal(menu.showParts, true);
  assert.deepEqual(menu.products.find((p) => p.id === 1).parts.map((id) => menu.parts[id].name), ['بن']);
  api.call('saveSettings', { posParts: '0' });
  assert.equal(api.call('menu').showParts, false);
});

test('a recipe sets its own packaging for inside the cafe and for takeaway, and can go back to automatic', () => {
  const { db, api, stock, open, pay } = setup();
  db.exec("INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (4, 'كفر', 'قطعة', 1, 100), (5, 'كيس تغليف', 'قطعة', 1.5, 100)");
  api.call('savePackRules', { groups: [{ id: 'n', name: 'مشروبات', items: [{ id: 3, qty: 1 }] }], products: { 1: 'n' } });
  const used = () => [2, 3, 4, 5].map((id) => ({ 2: 100, 3: 50, 4: 100, 5: 100 })[id] - stock(id));
  const rows = [{ ingredientId: 1, qty: 10 }];
  const packs = { dine: [{ ingredientId: 4, qty: 1 }], away: [{ ingredientId: 2, qty: 1 }, { ingredientId: 4, qty: 2 }, { ingredientId: 5, qty: 1, once: true }] };
  assert.throws(() => api.call('saveRecipe', { productId: 1, rows, packs: { dine: [{ ingredientId: 1, qty: 1 }] } }), /اختار التغليف/);
  assert.throws(() => api.call('saveRecipe', { productId: 1, rows, packs: { away: [packs.dine[0], packs.dine[0]] } }), /مكرر/);
  api.call('saveRecipe', { productId: 1, rows, packs });
  // الكوب فاضل في الوصفة، فتكلفة المنتج في التسعير زي ما هي
  assert.deepEqual(api.call('kitchenData').recipes.filter((r) => r.id === 1).map((r) => [r.ingredientId, r.qty]), [[1, 10], [2, 1]]);
  assert.equal(pay(open('صالة', 1)).cost, 11);
  assert.deepEqual(used(), [0, 0, 1, 0]);
  // الترابيزة غيّرت رأيها: الكفر اتاخد خلاص، والباقي بيتقترح
  const table = open('صالة', 1);
  assert.deepEqual(api.call('packing', { orderId: table }).lines[0].packs.map((p) => p.id), [2, 5]);
  pay(table);
  const away = open('تيك أواي');
  api.call('addItem', { orderId: away, productId: 1 });
  pay(away, 100);
  assert.deepEqual(used(), [2, 0, 6, 1]);
  // صالة من غير كوباية داخلية: الخانة هي اللي بتمشي
  api.call('savePacking', { inside: false, ids: [2, 3, 4, 5] });
  pay(open('صالة', 1));
  assert.deepEqual(used(), [2, 0, 7, 1]);
  // حفظ المكونات لوحدها ميلمسش التغليف، والخانات الفاضية معناها من غير تغليف
  api.call('saveRecipe', { productId: 1, rows: [...rows, { ingredientId: 2, qty: 1 }] });
  assert.deepEqual(api.call('packingRecipes').own, [1]);
  api.call('saveRecipe', { productId: 1, rows, packs: { dine: [], away: [] } });
  pay(open('تيك أواي')); pay(open('صالة', 1));
  assert.deepEqual(used(), [2, 0, 7, 1]);
  // تلقائي من تاني
  api.call('saveRecipe', { productId: 1, rows, packs: null });
  assert.deepEqual(api.call('packingRecipes').own, []);
  pay(open('تيك أواي'));
  assert.deepEqual(used(), [2, 1, 7, 1]);
  const id = api.call('createRecipe', { name: 'موكا', nameEn: 'Mocha', category: 'قهوة', price: 60, rows, packs });
  assert.deepEqual(api.call('packingRecipes').own, [id]);
});
