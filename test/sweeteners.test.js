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
  const save = (types, qty) => { const d = api.call('sweetness'); return api.call('saveSweetness', { types, levels: d.levels.map((l) => (l.base ? { ...l, qty } : { ...l, qty: {} })) }); };
  save([1, 2], { 1: 10, 2: 20 });
  assert.deepEqual(api.call('menu').sweeteners.map((s) => s.id), [1, 2]);
  assert.throws(() => sell({ productId: 1, sweetenerId: 3 }), /التحلية مش موجودة/);
  assert.throws(() => save([1], { 1: 0 }), /كمية سكر بني/);
  assert.equal(api.call('menu').sweeteners.length, 2);
  api.call('saveProduct', { id: 1, name: 'نعناع', category: 'أخرى', price: 40, active: 1, sweet_choice: 0 });
  assert.equal(product(1).sweet, null);
  sell({ productId: 1, sweetenerId: 1 });
  assert.deepEqual([stock(1), stock(2)], [1000, 970]);
  api.call('saveProduct', { id: 1, name: 'نعناع', category: 'أخرى', price: 45, active: 1 });
  assert.equal(product(1).sweet, null); // تعديل السعر مبيرجعش الاختيار
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('saveSweetness', {}), /مش مسموح/);
});

test('each level takes the amount from the table for the chosen type; plain takes none', () => {
  const { api, sell, stock, product } = setup();
  const [plain, medium, sweet, extra] = api.call('menu').levels;
  assert.deepEqual([plain.none, medium.base, sweet.name, extra.name], [true, true, 'زيادة', 'فوق الزيادة']);
  assert.ok(!('qty' in plain) && product(2).sweet);
  const used = (id, item) => { const before = stock(id); const i = sell(item); return [before - stock(id), i.options, i.price]; };
  assert.deepEqual(used(1, { productId: 2, sweetLevel: plain.id, sweetenerId: 2 }), [0, 'سادة', 50]);
  assert.equal(stock(2), 1000);
  assert.deepEqual(used(1, { productId: 2, sweetLevel: medium.id }), [10, 'مظبوط', 50]);
  assert.deepEqual(used(1, { productId: 2, sweetLevel: sweet.id }), [15, 'زيادة', 50]);
  assert.deepEqual(used(2, { productId: 2, sweetLevel: extra.id, sweetenerId: 2 }), [30, 'فوق الزيادة، عسل نحل', 50]);
  // وصفة فيها ضعف الكمية الأساسية بتفضل بنسبتها
  assert.deepEqual(used(2, { productId: 1, sweetLevel: medium.id }), [30, 'مظبوط', 40]);
  assert.deepEqual(used(2, { productId: 1, sweetLevel: sweet.id }), [45, 'زيادة', 40]);
  assert.equal(sell({ productId: 3, sweetLevel: sweet.id }).options, '');
  assert.throws(() => sell({ productId: 2, sweetLevel: 999 }), /درجة التحلية/);
});

test('the owner sets own amounts, adds and renames levels, and a unit change converts them', () => {
  const { db, api, sell, stock } = setup();
  const d = api.call('sweetness');
  const levels = d.levels.map((l) => (l.name === 'زيادة' ? { ...l, name: 'سكر زيادة', qty: { ...l.qty, 1: 18 } } : l));
  api.call('saveSweetness', { types: d.types.map((t) => t.id), levels: [...levels, { name: 'ع الريحة', nameEn: 'Hint', qty: { 1: 3, 2: 4, 3: 0.5 } }], choice: { 1: 0 } });
  const menu = api.call('menu');
  assert.deepEqual(menu.levels.map((l) => l.name), ['سادة', 'مظبوط', 'سكر زيادة', 'فوق الزيادة', 'ع الريحة']);
  assert.equal(menu.products.find((p) => p.id === 1).sweet, null);
  sell({ productId: 2, sweetLevel: menu.levels[2].id });
  sell({ productId: 2, sweetLevel: menu.levels[4].id });
  assert.equal(stock(1), 1000 - 18 - 3);
  api.call('changeUnit', { id: 1, unit: 'كيلو', factor: 0.001 });
  const item = sell({ productId: 2, sweetLevel: menu.levels[2].id });
  assert.ok(Math.abs(stock(1) - 0.961) < 1e-9);
  assert.equal(item.ticket[0].qty, 18);
  const next = api.call('sweetness');
  assert.throws(() => api.call('saveSweetness', { types: [1], levels: next.levels.filter((l) => !l.base) }), /أساسية/);
  api.call('saveSweetness', { types: next.types.map((t) => t.id), levels: next.levels.filter((l) => l.name !== 'ع الريحة') });
  assert.equal(api.call('menu').levels.length, 4);
});

test('a guest order carries the level to the cashier, the kitchen and the stock', () => {
  const { db, api, stock } = setup();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('guestOrders','1')").run();
  const { table, key } = api.call('tableKeys')[0];
  const menu = api.public.guestMenu({ table, key });
  const sweet = menu.levels.find((l) => l.name === 'زيادة');
  assert.deepEqual(Object.keys(sweet).sort(), ['base', 'id', 'kind', 'name', 'nameEn', 'none']);
  api.public.guestRequest({ table, key, items: [{ productId: 2, qty: 2, sweetLevel: sweet.id }] });
  for (const r of api.call('guestRequests')) api.call('decideGuest', { id: r.id, ok: true });
  const row = db.prepare('SELECT options, sweet_level, order_id, qty FROM order_items WHERE product_id=2').get();
  assert.deepEqual([row.options, row.sweet_level, row.qty], ['زيادة', sweet.id, 2]);
  api.call('pay', { orderId: row.order_id, payments: [{ method: 'كاش', amount: 100 }] });
  assert.equal(stock(1), 970);
});

test('every drink offers the sweetness, a plain recipe stays as it is until a level is picked; desserts, extras and water do not', () => {
  const { db, api, sell, product } = setup();
  db.exec(`INSERT INTO products (id, name, category, price) VALUES (10, 'ميلك شيك فراولة', 'ميلك شيك', 90), (11, 'تشيز كيك', 'حلويات', 80), (12, 'وافل عسل', 'وافل', 80), (13, 'أفوجاتو', 'إسبريسو', 80);
    INSERT INTO recipes VALUES (10, 4, 2), (11, 4, 2), (12, 2, 15)`);
  const shake = product(10);
  assert.deepEqual([shake.sweet.name, shake.sweet.added, shake.shown], ['سكر بني', true, 90]);
  for (const id of [3, 11, 12, 13]) assert.equal(product(id).sweet, null, product(id).name);
  const [plain, medium, more] = api.call('menu').levels;
  const names = (item) => item.ticket.map((g) => `${g.name} ${g.qty}`);
  // من غير اختيار أو سادة: زي الوصفة بالظبط، ومفيش كلمة زيادة على التيكت
  for (const pick of [{}, { sweetLevel: plain.id }, { sweetLevel: plain.id, sweetenerId: 2 }]) {
    const item = sell({ productId: 10, ...pick });
    assert.deepEqual([item.options, item.price, names(item)], ['', 90, ['ورق نعناع 2']]);
  }
  const was = db.prepare('SELECT stock FROM ingredients WHERE id=1').get().stock;
  const item = sell({ productId: 10, sweetLevel: medium.id });
  assert.deepEqual([item.options, item.price, names(item)], ['مظبوط', 90, ['ورق نعناع 2', 'سكر بني 10']]);
  assert.equal(db.prepare('SELECT stock FROM ingredients WHERE id=1').get().stock, was - 10);
  const honey = sell({ productId: 10, sweetLevel: more.id, sweetenerId: 2 });
  assert.deepEqual([honey.options, names(honey)], ['زيادة، عسل نحل', ['ورق نعناع 2', 'عسل نحل 22.5']]);
  // صاحب الكافيه بيفتح لحلو بعينه ويقفل لمشروب
  const d = api.call('sweetness');
  assert.deepEqual(d.products.filter((p) => p.choice).map((p) => p.id).sort((a, b) => a - b), [1, 2, 10]);
  api.call('saveSweetness', { types: d.types.map((t) => t.id), levels: d.levels, choice: { 11: true, 10: false } });
  assert.ok(product(11).sweet);
  assert.equal(product(10).sweet, null);
  assert.equal(api.call('menuLayout').products.find((p) => p.id === 11).sweetened, true);
  api.call('saveProduct', api.call('menuLayout').products.find((p) => p.id === 11));
  assert.ok(product(11).sweet); // حفظ المنتج مبيضيعش الاختيار
});

test('Turkish coffee has its own levels, amounts and sweeteners; every other drink keeps the general ones', () => {
  const { db, api, sell, product } = setup();
  db.exec(`INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (20, 'بن تركي وسط', 'جرام', 1, 1000), (21, 'لبن كامل الدسم', 'مل', 1, 1000);
    INSERT INTO products (id, name, category, price) VALUES (20, 'قهوة تركي وسط', 'قهوة', 40), (21, 'قهوة دبل وسط', 'قهوة', 60), (22, 'قهوة فرنساوي', 'قهوة', 70);
    INSERT INTO recipes VALUES (20, 20, 10), (20, 1, 7.5), (21, 20, 15), (21, 1, 7.5), (22, 20, 10), (22, 21, 100), (22, 1, 7.5)`);
  const menu = api.call('menu');
  assert.deepEqual(menu.turkish.map((l) => l.name), ['سادة', 'ع الريحة', 'مانو', 'مظبوط', 'زيادة']);
  assert.deepEqual([20, 21, 22, 1].map((id) => product(id).sweet.kind), ['turkish', 'turkish', '', '']);
  const of = (list, name) => list.find((l) => l.name === name).id;
  const sugar = (item) => item.ticket.find((g) => g.name === 'سكر بني')?.qty;
  assert.equal(sugar(sell({ productId: 20, sweetLevel: of(menu.turkish, 'ع الريحة') })), 5);
  // شاشة قديمة بتبعت درجة النظام التاني: بنفس الاسم، أو الأساسية
  assert.equal(sell({ productId: 20, sweetLevel: of(menu.levels, 'زيادة') }).sweet_level, of(menu.turkish, 'زيادة'));
  assert.equal(sell({ productId: 20, sweetLevel: of(menu.levels, 'فوق الزيادة') }).sweet_level, of(menu.turkish, 'مظبوط'));

  const d = api.call('sweetness');
  const save = (more) => api.call('saveSweetness', { levels: d.levels, turkish: d.turkish, types: d.types.map((t) => t.id), ...more });
  const turkish = d.turkish.map((l) => (l.name === 'مظبوط' ? { ...l, qty: { ...l.qty, 1: 6 } } : l)).concat({ name: 'سكر زيادة خالص', qty: { 1: 30 } });
  save({ turkish, turkishHidden: [2], kinds: { 21: false, 1: true } });
  assert.deepEqual([20, 21, 1].map((id) => product(id).sweet.kind), ['turkish', '', 'turkish']);
  assert.equal(sugar(sell({ productId: 20, sweetLevel: of(api.call('menu').turkish, 'مظبوط') })), 6);
  assert.equal(sugar(sell({ productId: 22, sweetLevel: of(menu.levels, 'مظبوط') })), 10); // الباقي متأثرش
  assert.ok(!product(20).sweet.types.includes(2) && product(22).sweet.types.includes(2));
  assert.throws(() => sell({ productId: 20, sweetLevel: of(menu.turkish, 'مظبوط'), sweetenerId: 2 }), /مش متاح/);
  assert.equal(api.call('menu').levels.length, menu.levels.length);
  // حفظ من شاشة قديمة مبتعرفش التركي مبيمسحوش
  api.call('saveSweetness', { levels: d.levels, types: d.types.map((t) => t.id) });
  assert.equal(api.call('menu').turkish.length, 6);
  assert.throws(() => save({ turkish: d.turkish.filter((l) => !l.base) }), /أساسية/);
});

test('the owner sets how much each milk adds to the price, and which products can change their milk', () => {
  const { db, api, sell, product } = setup();
  db.exec(`INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (30, 'لبن كامل الدسم', 'مل', 0.05, 9000), (31, 'لبن لوز', 'مل', 0.12, 9000), (32, 'لبن شوفان', 'مل', 0.2, 9000);
    INSERT INTO products (id, name, category, price) VALUES (30, 'لاتيه', 'قهوة', 100), (31, 'كابتشينو', 'قهوة', 90); INSERT INTO recipes VALUES (30, 30, 200), (31, 30, 200)`);
  const price = (id, milk) => product(id).prices[`${milk}-0`];
  assert.equal(price(30, 31), 120); // تلقائي: 200 × 0.07 × 1.5 = 21 لأقرب 5
  const m = api.call('milkTypes');
  const types = m.types.map((id) => ({ id, nameEn: '', extra: { 31: 17, 32: 0 }[id] ?? '' }));
  api.call('saveMilkTypes', { base: 30, types, choice: { 31: false } });
  assert.deepEqual([price(30, 0), price(30, 31), price(30, 32)], [100, 117, 100]);
  const item = sell({ productId: 30, milkId: 31 });
  assert.deepEqual([item.price, item.options], [117, 'لبن لوز']);
  assert.equal(product(31).hasMilk, false);
  assert.throws(() => sell({ productId: 31, milkId: 31 }), /مبيتغيرش/);
  api.call('saveMilkTypes', { base: 30, types: types.map(({ id }) => ({ id, nameEn: '' })) }); // نسخة قديمة مبتمسحش السعر
  assert.equal(price(30, 31), 117);
  assert.throws(() => api.call('saveMilkTypes', { base: 30, types: [{ id: 30 }, { id: 31, extra: -5 }] }), /راجع/);
  api.call('saveMilkTypes', { base: 30, types: [{ id: 30 }, { id: 31, extra: '' }], choice: { 31: true } });
  assert.deepEqual([price(30, 31), price(31, 31)], [120, 110]);
});

test('each recipe has its own sweetness: opened types and levels with their grams reach the menu, the ticket and the stock', () => {
  const { db, api, sell, stock, product } = setup();
  const rows = [{ ingredientId: 1, qty: 10 }, { ingredientId: 4, qty: 3 }];
  const save = (productId, sweet) => api.call('saveRecipe', { productId, rows, sweet });
  const was = api.call('recipeSweet', { productId: 2 });
  assert.deepEqual(was.on.sort(), [1, 2, 3]); // بيفتح على اللي شغال دلوقتي
  const of = (kind, name) => was.all.find((l) => l.kind === kind && l.name === name).id;
  const [hint, mano, medium, sada] = ['ع الريحة', 'مانو', 'مظبوط', 'سادة'].map((n) => of('turkish', n));
  // حفظ الوصفة من غير لمس التحلية مبيغيرهاش
  save(2, undefined);
  assert.equal(api.call('sweetness').products.find((p) => p.id === 2).own, false);

  save(2, { kind: 'turkish', types: [1, 2], levels: [sada, hint, mano, medium], qty: { 1: { [sada]: 0, [hint]: 3, [mano]: 6, [medium]: 9 }, 2: { [sada]: 0, [hint]: 4, [mano]: 8, [medium]: 12 } } });
  const p = product(2);
  assert.deepEqual([p.sweet.name, p.sweet.types, p.sweet.levels.map((l) => l.name)], ['سكر بني', [1, 2], ['سادة', 'ع الريحة', 'مانو', 'مظبوط']]);
  assert.equal(JSON.stringify(p.sweet).includes('qty'), false);
  const before = stock(1);
  const item = sell({ productId: 2, sweetLevel: mano });
  assert.deepEqual([item.options, item.ticket.map((g) => `${g.name} ${g.qty}`)], ['مانو', ['سكر بني 6', 'ورق نعناع 3']]);
  assert.equal(stock(1), before - 6);
  const honey = sell({ productId: 2, sweetLevel: hint, sweetenerId: 2 });
  assert.deepEqual(honey.ticket.map((g) => `${g.name} ${g.qty}`), ['عسل نحل 4', 'ورق نعناع 3']);
  assert.equal(honey.price, p.prices['0-2']);
  assert.deepEqual(sell({ productId: 2, sweetLevel: sada }).ticket.map((g) => g.name), ['ورق نعناع']);
  assert.throws(() => sell({ productId: 2, sweetLevel: hint, sweetenerId: 3 }), /مش متاح/);
  // الجدول العام مبيأثرش على وصفة متحددة
  const d = api.call('sweetness');
  api.call('saveSweetness', { levels: d.levels, turkish: d.turkish.map((l) => ({ ...l, qty: { 1: 50, 2: 50, 3: 50 } })), types: [1, 2, 3], kinds: { 2: false } });
  assert.equal(sell({ productId: 2, sweetLevel: mano }).ticket[0].qty, 6);
  const again = api.call('recipeSweet', { productId: 2 });
  assert.deepEqual([again.kind, again.on, again.qty[1][mano]], ['turkish', [1, 2], 6]);

  // العسل بس مفتوح والوصفة مكتوب فيها سكر: بيبدأ بالعسل، بسعره العادي
  save(2, { kind: 'turkish', types: [2], levels: [medium], qty: { 2: { [medium]: 12 } } });
  const only = product(2);
  assert.deepEqual([only.sweet.name, only.prices['0-0'], only.prices['0-2']], ['عسل نحل', only.price, only.price]);
  const sold = sell({ productId: 2, sweetLevel: medium });
  assert.deepEqual([sold.price, sold.ticket.map((g) => `${g.name} ${g.qty}`)], [only.price, ['عسل نحل 12', 'ورق نعناع 3']]);

  // مقفول: مبيظهرش للعميل، والمكونات زي ما هي مكتوبة
  save(2, { types: [] });
  assert.equal(product(2).sweet, null);
  assert.deepEqual(sell({ productId: 2, sweetLevel: medium }).ticket.map((g) => `${g.name} ${g.qty}`), ['سكر بني 10', 'ورق نعناع 3']);
  assert.throws(() => save(2, { types: [1], levels: [] }), /درجة/);
  assert.throws(() => save(2, { kind: 'turkish', types: [1], levels: [hint], qty: {} }), /اكتب كمية/);

  // وصفة جديدة، وحجم منها، ومسح نوع التحلية الوحيد بيقفل تحليتها
  const general = of('', 'مظبوط');
  const id = api.call('createRecipe', { name: 'آيس تي', nameEn: 'Iced tea', category: 'مشروبات', price: 50, rows: [{ ingredientId: 4, qty: 1 }], sweet: { kind: '', types: [3], levels: [general], qty: { 3: { [general]: 2 } } } });
  assert.deepEqual(sell({ productId: id, sweetLevel: general }).ticket.map((g) => `${g.name} ${g.qty}`), ['ورق نعناع 1', 'سكر استيفيا 2']);
  api.call('deleteIngredient', { id: 3, seen: api.call('ingredientUse', { id: 3 }).products.length + api.call('ingredientUse', { id: 3 }).preps.length });
  assert.equal(product(id).sweet, null);
  const shut = api.call('createRecipe', { name: 'ليمون', nameEn: 'Lemon', category: 'مشروبات', price: 50, rows: [{ ingredientId: 4, qty: 1 }], sweet: { types: [] } });
  assert.equal(product(shut).sweet, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM product_sweets').get().n, 0);
});
