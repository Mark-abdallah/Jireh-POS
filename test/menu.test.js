const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  for (const k of ['requirePhotos', 'strongPasswords']) db.prepare("INSERT OR REPLACE INTO settings VALUES (?,'0')").run(k);
  db.exec(`INSERT INTO products (id, name, category, price) VALUES (1, 'أ', 'إسبريسو', 50), (2, 'ب', 'إسبريسو', 60), (3, 'ج', 'وافل', 70), (4, 'د', 'قهوة', 40)`);
  const api = createApi(db);
  api.call('setup', { name: 'مدير', pin: '1234' });
  api.call('login', { name: 'مدير', pin: '1234' });
  return { db, api, ids: () => api.call('menu').products.map((p) => p.id), names: () => api.call('menuLayout').sections.map((s) => s.name) };
}

test('menu keeps its old order until arranged, then POS and pricing follow the chosen order', () => {
  const { api, ids } = setup();
  assert.deepEqual(ids(), [1, 2, 4, 3]);
  api.call('saveMenuOrder', { sections: ['وافل', 'إسبريسو', 'قهوة'], products: [3, 2, 1, 4] });
  assert.deepEqual(ids(), [3, 2, 1, 4]);
  assert.deepEqual(api.call('kitchenData').products.map((p) => p.id), [3, 2, 1, 4]);
  assert.deepEqual(api.call('pricingData').rows.map((p) => p.id), [3, 2, 1, 4]);
  api.call('saveProduct', { name: 'جديد', category: 'اسبريسو', price: 10, active: 1 }); // من غير همزة = نفس القسم، وفي آخره
  assert.deepEqual(ids(), [3, 2, 1, 5, 4]);
  api.call('saveProduct', { id: 3, name: 'ج', category: 'قهوة', price: 70, active: 1 });
  assert.deepEqual(ids(), [2, 1, 5, 4, 3]);
});

test('a new section takes existing and new products, can be renamed with its price rise, and only an empty one is deleted', () => {
  const { db, api, names } = setup();
  api.call('saveSection', { name: 'فطار', nameEn: 'Breakfast', productIds: [4], items: [{ name: 'بيض', nameEn: 'Eggs', price: 90 }] });
  const menu = api.call('menu').products;
  assert.deepEqual(menu.filter((p) => p.category === 'فطار').map((p) => [p.name, p.price]), [['بيض', 90], ['د', 40]]);
  assert.ok(!names().includes('قهوة')); // فضي ومكانش ليه ترتيب
  api.call('saveRise', { category: 'فطار', percent: 10, reason: 'تجربة', active: true });
  api.call('saveSection', { was: 'فطار', name: 'الفطار', nameEn: 'Breakfast' });
  assert.equal(api.call('menu').products.find((p) => p.id === 4).shown, 44);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM menu_sections WHERE name=?').get('فطار').n, 0);
  assert.throws(() => api.call('deleteSection', { name: 'الفطار' }), /فيه منتجات/);
  api.call('saveSection', { name: 'فاضي', nameEn: '' });
  assert.ok(names().includes('فاضي'));
  api.call('deleteSection', { name: 'فاضي' });
  assert.ok(!names().includes('فاضي'));
});

test('duplicate names are refused with nothing half saved, and a cashier cannot arrange the menu', () => {
  const { api, names } = setup();
  assert.throws(() => api.call('saveSection', { name: 'اسبريسو' }), /في قسم اسمه/);
  assert.throws(() => api.call('saveSection', { name: 'فطار', productIds: [4], items: [{ name: 'ا', price: 5 }] }), /منتج تاني/);
  assert.ok(!names().includes('فطار'));
  assert.equal(api.call('menu').products.find((p) => p.id === 4).category, 'قهوة');
  api.call('saveSection', { was: 'إسبريسو', name: 'اسبريسو', nameEn: 'Espresso' });
  assert.ok(names().includes('إسبريسو'));
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('saveMenuOrder', { sections: [], products: [] }), /مش مسموح/);
});
