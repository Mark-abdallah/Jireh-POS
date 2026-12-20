const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { openDb } = require('../electron/db');
const { importWorkbook } = require('../electron/excel');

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
