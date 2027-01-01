const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { openDb } = require('../electron/db');
const { importWorkbook, importPreps } = require('../electron/excel');

test('imports the sheet layout (title rows above headers, formula cells)', async () => {
  const wb = new ExcelJS.Workbook();
  const add = (name, rows) => wb.addWorksheet(name).addRows([['عنوان'], ['شرح'], [], ...rows]);
  add('المنتجات', [['المنتج', 'سعر البيع', 'تكلفة الوحدة', 'القسم'], ['هيرو', 100, 42.9, 'كيدز']]);
  add('الخامات', [['اسم الخامة', 'الوحدة', 'رصيد أول المدة', 'حد الطلب', 'كمية العبوة (بنفس الوحدة)', 'سعر العبوة', 'سعر الوحدة', 'جرعة التحلية للكوباية'],
    ['موز', 'جرام', '', '', 1000, 35, { formula: 'F5/E5', result: 0.035 }, '']]);
  add('الوصفات', [['المنتج', 'الخامة', 'الكمية للوحدة'], ['هيرو', 'موز', 50], ['هيرو', 'مش موجودة', 1]]);
  add('بنود المصروفات', [['البند', 'النوع'], ['إيجار', 'ثابت']]);
  const file = path.join(os.tmpdir(), `jireh-import-${process.pid}.xlsx`);
  await wb.xlsx.writeFile(file);

  const db = openDb(':memory:');
  const result = await importWorkbook(db, file);
  assert.deepEqual(result, { products: 1, ingredients: 1, recipeLines: 1, missing: ['مش موجودة'] });
  assert.equal(db.prepare('SELECT price FROM products').get().price, 100);
  assert.equal(db.prepare('SELECT unit_cost FROM ingredients').get().unit_cost, 0.035);
});

test('a new computer has its packaging on the first opening, and the second opening changes nothing', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'first-'));
  const file = path.join(dir, 'a.db');
  const menu = path.join(__dirname, '..', 'seed', 'data.xlsx');
  let db = openDb(file);
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const groups = () => db.prepare('SELECT g.name AS grp, i.name, p.qty, p.once, p.dine FROM pack_group_items p JOIN pack_groups g ON g.id=p.group_id JOIN ingredients i ON i.id=p.ingredient_id ORDER BY p.rowid').all().map((r) => [r.grp, r.name, r.qty, r.once, r.dine]);
  const state = () => ['ingredients', 'products', 'settings', 'pack_groups', 'pack_group_items'].map((name) => JSON.stringify(db.prepare(`SELECT * FROM ${name}`).all()));
  assert.deepEqual(groups(), []);
  await importWorkbook(db, menu);
  await importPreps(db, menu);
  // كيس واحد لكل مشروبات الأوردر، وكيس لكل قطعة حلويات، والكفر بس اللي للصالة
  assert.deepEqual(groups(), [['المشروبات', 'كب هولدر', 1, 0, 0], ['المشروبات', 'كيس تغليف', 1, 1, 0], ['الحلويات', 'طبق تغليف', 1, 0, 0], ['الحلويات', 'كفر', 1, 0, 1], ['الحلويات', 'كيس تغليف', 1, 0, 0]]);
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM products WHERE pack_group=(SELECT id FROM pack_groups WHERE name='الحلويات')").get().n > 0);
  const first = state();
  db.close(); db = openDb(file);
  assert.deepEqual(state(), first);
  // اللي صاحب الكافيه مسحه مبيرجعش مع استيراد جديد
  db.exec("DELETE FROM pack_group_items; DELETE FROM pack_groups; DELETE FROM ingredients WHERE name='كب هولدر'");
  await importWorkbook(db, menu);
  assert.deepEqual(groups(), []);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ingredients WHERE name='كب هولدر'").get().n, 0);
});

test('stock count sheet: export, fill the actual column, read it back', async () => {
  const { exportCount, readCount } = require('../electron/excel');
  const file = path.join(os.tmpdir(), `jireh-count-${process.pid}.xlsx`);
  await exportCount([{ id: 1, name: 'بن', unit: 'جم', stock: 1000 }, { id: 2, name: 'لبن', unit: 'مل', stock: 500 }], file);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  assert.deepEqual(ws.getRow(1).values.slice(1, 6), ['الكود', 'الخامة', 'الوحدة', 'رصيد البرنامج', 'الرصيد الفعلي']);
  ws.getRow(2).getCell(5).value = 950;
  await wb.xlsx.writeFile(file);
  assert.deepEqual(await readCount(file), [{ id: 1, name: 'بن', actual: 950 }]);
});

test('sales sheet: a row per order, a column per payment method, receipt photos embedded, totals', async () => {
  const { exportSales } = require('../electron/excel');
  const { createApi } = require('../electron/api');
  const db = openDb(':memory:');
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('requirePhotos','0')").run();
  db.prepare("INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0')").run();
  db.exec("INSERT INTO products (id, name, price) VALUES (1, 'لاتيه', 100)");
  // صورة jpeg صغيرة حقيقية علشان تتحط جوه الشيت
  const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
  const api = createApi(db, { save: () => 'proofs/x.jpg', read: () => jpeg });
  api.call('setup', { name: 'م', pin: '1234' });
  api.call('login', { name: 'م', pin: '1234' });
  for (const pay of [[{ method: 'كاش', amount: 100 }], [{ method: 'إنستاباي', amount: 60, photo: jpeg }, { method: 'فيزا', amount: 40 }]]) {
    const o = api.call('newOrder', { type: 'تيك أواي' });
    api.call('addItem', { orderId: o.id, productId: 1 });
    api.call('pay', { orderId: o.id, payments: pay });
  }
  const soon = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  api.call('saveEvent', { kind: 'عيد ميلاد', customer: 'منى', day: soon, time: '18:00', hours: 3, tables: [1], guests: 5, fee: 400, deposit: { amount: 200, method: 'كاش' } });
  const day = db.prepare('SELECT business_date AS d FROM shifts').get().d;
  const data = api.call('salesSheet', { from: day, to: day });
  assert.equal(data.orders.length, 2);
  const file = path.join(os.tmpdir(), `jireh-sales-${process.pid}.xlsx`);
  await exportSales(data, file, () => jpeg);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['المبيعات', 'طرق الدفع', 'الأصناف', 'المصروفات والمشتريات', 'ديبوزيت الحجوزات', 'تحصيل الآجل']);
  const ws = wb.getWorksheet('المبيعات');
  const head = ws.getRow(1).values.slice(1);
  for (const m of ['كاش', 'فيزا', 'انستاباي', 'فودافون كاش', 'صور الدفع']) assert.ok(head.includes(m), m);
  const col = (name) => head.indexOf(name) + 1;
  assert.equal(ws.getRow(3).getCell(col('انستاباي')).value, 60);
  assert.equal(ws.getRow(2).getCell(col('كاش')).value, 100);
  assert.match(ws.getRow(4).getCell(col('اجمالي الحساب')).value.formula, /^SUM/);
  assert.equal(ws.getImages().length, 1);
  assert.equal(wb.getWorksheet('ديبوزيت الحجوزات').getRow(2).getCell(5).value, 200);
});
