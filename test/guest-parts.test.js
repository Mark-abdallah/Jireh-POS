const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');

function setup() {
  const db = openDb(':memory:');
  for (const [k, v] of [['requirePhotos', '0'], ['strongPasswords', '0'], ['guestOrders', '1']]) db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(k, v);
  db.exec(`INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 90), (2, 'بان كيك', 50);
    INSERT INTO ingredients (id, name, unit, unit_cost, sweetener_dose) VALUES (1, 'لبن كامل الدسم', 'مل', 0.05, 0), (2, 'بن إسبريسو', 'جرام', 1, 0), (3, 'سكر بني', 'جرام', 0.1, 10), (4, 'كوب ساخن مقاس 8', 'قطعة', 3, 0), (5, 'بان كيك', 'قطعة', 9, 0), (6, 'لبن لوز', 'مل', 0.12, 0);
    INSERT INTO recipes VALUES (1, 2, 18), (1, 1, 200), (1, 3, 8), (1, 4, 1), (2, 5, 1);`);
  const api = createApi(db);
  api.call('setup', { name: 'مدير', pin: '1234' });
  api.call('login', { name: 'مدير', pin: '1234' });
  const { table, key } = api.call('tableKeys')[0];
  const menu = () => api.public.guestMenu({ table, key });
  const parts = (id) => { const m = menu(); return m.products.find((p) => p.id === id).parts.map((i) => m.parts[i].name); };
  return { api, menu, parts };
}

test('guests see ingredient names in recipe order, without cups, quantities or costs', () => {
  const { menu, parts } = setup();
  assert.deepEqual(parts(1), ['بن إسبريسو', 'لبن كامل الدسم', 'سكر بني']);
  assert.deepEqual(parts(2), []); // مكوّن واحد بنفس اسم الصنف
  const m = menu();
  assert.equal(m.milkBase, 1);
  assert.equal(m.parts[1].nameEn, 'Full-fat milk');
  assert.equal(m.parts[6].name, 'لبن لوز'); // علشان يتبدل لما العميل يختاره
  assert.deepEqual([...new Set(Object.values(m.parts).flatMap(Object.keys))].sort(), ['name', 'nameEn']);
});

test('the owner hides or renames an ingredient, or switches the whole thing off; a cashier cannot', () => {
  const { api, menu, parts } = setup();
  api.call('saveGuestParts', { on: true, rows: [{ id: 3, show: false }, { id: 2, show: true, guestName: 'قهوة مختصة', guestNameEn: 'Specialty coffee' }] });
  assert.deepEqual(parts(1), ['قهوة مختصة', 'لبن كامل الدسم']);
  assert.equal(menu().parts[2].nameEn, 'Specialty coffee');
  api.call('saveGuestParts', { on: false });
  assert.deepEqual([parts(1), menu().parts], [[], {}]);
  api.call('saveUser', { name: 'كاشير', pin: '5555', role: 'cashier' });
  api.call('login', { name: 'كاشير', pin: '5555' });
  assert.throws(() => api.call('saveGuestParts', { on: true }), /مش مسموح/);
});
