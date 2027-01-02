// الوصفات: تطلع إكسيل وترجع، من غير ما حاجة تضيع أو تتسجل غلط
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { openDb } = require('../electron/db');
const { createApi } = require('../electron/api');
const { exportRecipes, readRecipes } = require('../electron/excel');

function setup(t) {
  const db = openDb(':memory:');
  db.exec(`INSERT OR REPLACE INTO settings VALUES ('strongPasswords','0');
    INSERT INTO ingredients (id, name, unit, unit_cost, stock) VALUES (1,'بن إسبريسو','جرام',1,1000),(2,'لبن كامل الدسم','مل',1,1000),(3,'أناناس','جرام',1,1000);
    INSERT INTO products (id, name, name_en, category, price) VALUES (1,'لاتيه آيس','Iced Latte','قهوة',100),(2,'شاي','Tea','شاي',50),(3,'إسبريسو','Espresso','قهوة',60);
    INSERT INTO recipes VALUES (1,1,18),(1,2,200.5),(3,1,18)`);
  const api = createApi(db);
  api.call('setup', { name: 'م', pin: '1234' });
  api.call('login', { name: 'م', pin: '1234' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recipes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a.xlsx');
  // يصدّر، يعدّل في الملف، ويقراه
  const edit = async (change = () => {}) => {
    await exportRecipes(api.call('recipeSheet'), file);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file);
    change(wb.worksheets[0]); await wb.xlsx.writeFile(file);
    return readRecipes(file);
  };
  const rows = (id) => db.prepare('SELECT ingredient_id AS i, qty FROM recipes WHERE product_id=? ORDER BY i').all(id).map((r) => [r.i, r.qty]);
  return { db, api, edit, rows, file };
}

test('an exported file comes back unchanged, hamzas included', async (t) => {
  const { api, edit } = setup(t);
  const recipes = await edit();
  assert.deepEqual(api.call('checkRecipes', { recipes }), { added: [], changed: [], same: 3, problems: [] });
  assert.throws(() => api.call('importRecipes', { recipes }), /مفيش حاجة جديدة/);
});

test('changed amounts, removed rows and new recipes are reviewed, then saved; price of an old product stays', async (t) => {
  const { db, api, edit, rows } = setup(t);
  const recipes = await edit((ws) => {
    ws.eachRow((r) => { if (r.getCell(2).value === 'شاي') { r.getCell(6).value = 'اناناس'; r.getCell(7).value = '٣٠'; } });
    ws.eachRow((r) => { if (r.getCell(6).value === 'بن اسبريسو' && r.getCell(1).value === 1) { r.getCell(7).value = 20; r.getCell(5).value = 999; } });
    // وصفة جديدة: الاسم في أول سطر بس
    ws.addRow(['', 'كولد برو', 'Cold Brew', 'قهوة', 120, 'بن إسبريسو', 30, '']);
    ws.addRow(['', '', '', '', '', 'لبن كامل الدسم', 50, 'مل']);
  });
  const check = api.call('checkRecipes', { recipes });
  assert.deepEqual(check.added, [{ name: 'كولد برو', category: 'قهوة', price: 120, count: 2 }]);
  assert.deepEqual(check.changed.map((c) => [c.id, c.plus, c.minus, c.qty]).sort(), [[1, 0, 0, 1], [2, 1, 0, 0]]);
  assert.deepEqual([check.same, check.problems], [1, []]);
  assert.deepEqual(rows(2), []); // المراجعة مسجلتش حاجة
  assert.deepEqual(api.call('importRecipes', { recipes }), { added: 1, changed: 2 });
  assert.deepEqual([rows(1), rows(2)], [[[1, 20], [2, 200.5]], [[3, 30]]]);
  const fresh = db.prepare("SELECT * FROM products WHERE name='كولد برو'").get();
  assert.deepEqual([fresh.price, fresh.name_en, rows(fresh.id)], [120, 'Cold Brew', [[1, 30], [2, 50]]]);
  assert.equal(db.prepare('SELECT price FROM products WHERE id=1').get().price, 100);
});

test('a recipe with a mistake is listed with its row and never half saved', async (t) => {
  const { api, edit, rows } = setup(t);
  const recipes = await edit((ws) => {
    ws.addRow(['', 'موكا', 'Mocha', 'قهوة', 90, 'بن إسبريسو', 18, 'كيلو']);
    ws.addRow(['', 'فرابيه', 'Frappe', 'قهوة', 90, 'شوكولاتة', 10, '']);
    ws.addRow(['', 'كورتادو', '', 'قهوة', '', 'بن إسبريسو', 'شوية', '']);
    ws.addRow([1, 'لاتيه جديد', 'New', 'قهوة', 90, 'بن إسبريسو', 5, '']);
    ws.addRow(['', 'فلات وايت', 'Flat White', 'قهوة', 90, 'بن إسبريسو', 18, '']);
    ws.addRow(['', 'فلات وايت', '', '', '', 'بن إسبريسو', 20, '']);
  });
  const { added, changed, problems } = api.call('checkRecipes', { recipes });
  assert.deepEqual([added, changed], [[], []]);
  const why = (n) => problems.filter((p) => p.name === n).map((p) => p.why).join(' | ');
  assert.match(why('موكا'), /وحدة بن إسبريسو في البرنامج جرام/);
  assert.match(why('فرابيه'), /شوكولاتة/);
  assert.match(why('كورتادو'), /رقم أكبر من صفر.*بالإنجليزي.*سعر/);
  assert.match(why('لاتيه جديد'), /الكود فاضية/);
  assert.match(why('فلات وايت'), /مرتين/);
  assert.equal(problems.find((p) => p.name === 'موكا').row, 6);
  assert.throws(() => api.call('importRecipes', { recipes }), /مفيش حاجة جديدة/);
  assert.deepEqual(rows(1), [[1, 18], [2, 200.5]]);
});

test('a file that is not the recipe sheet is refused', async (t) => {
  const { file } = setup(t);
  const wb = new ExcelJS.Workbook(); wb.addWorksheet('x').addRow(['الخامة', 'الرصيد']); await wb.xlsx.writeFile(file);
  await assert.rejects(() => readRecipes(file), (e) => /صدّر الوصفات/.test(e.userMessage));
});

test('one recipe goes out, is renamed and changed, and comes back as a new recipe; the original stays', async (t) => {
  const { db, api, rows, file } = setup(t);
  db.exec(`INSERT INTO ingredients (id, name, unit) VALUES (4,'لبن لوز','مل'),(5,'سكر','جرام');
    UPDATE products SET sweet_choice=0, milk_choice=1 WHERE id=1; INSERT INTO product_milks VALUES (1,2,200.5),(1,4,100.25)`);
  await exportRecipes(api.call('recipeSheet', { id: 1 }), file);
  const open = async (change) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file); change(wb.worksheets[0], wb); await wb.xlsx.writeFile(file); return readRecipes(file); };
  // من غير تغيير الاسم: مفيش حاجة بتتسجل، حتى لو الكميات اتغيرت
  let recipes = await open((ws, wb) => {
    assert.deepEqual([ws.rowCount, ws.getCell('B3').value], [3, '']);
    assert.match(ws.getCell('D2').dataValidation.formulae[0], /الاقسام/);
    assert.ok(wb.getWorksheet('الاقسام') && wb.getWorksheet('الخامات'));
    ws.getCell('G3').value = 401;
  });
  let check = api.call('checkRecipes', { recipes });
  assert.deepEqual([check.added, check.changed], [[], []]);
  assert.match(check.problems[0].why, /الأصلية/);
  recipes = await open((ws) => { ws.getCell('B2').value = 'لاتيه كبير'; ws.getCell('C2').value = 'Big Latte'; ws.getCell('D2').value = 'شاي'; ws.getCell('E2').value = 130; });
  check = api.call('checkRecipes', { recipes });
  assert.deepEqual([check.added, check.problems], [[{ name: 'لاتيه كبير', category: 'شاي', price: 130, count: 2 }], []]);
  assert.deepEqual(api.call('importRecipes', { recipes }), { added: 1, changed: 0 });
  const made = db.prepare("SELECT * FROM products WHERE name='لاتيه كبير'").get();
  assert.deepEqual([made.category, made.price, made.sweet_choice, made.milk_choice, rows(made.id)], ['شاي', 130, 0, 1, [[1, 18], [2, 401]]]);
  // باقي أنواع اللبن بنفس النسبة
  assert.deepEqual(db.prepare('SELECT ingredient_id AS i, qty FROM product_milks WHERE product_id=? ORDER BY i').all(made.id).map((r) => [r.i, r.qty]), [[2, 401], [4, 200.5]]);
  assert.deepEqual(rows(1), [[1, 18], [2, 200.5]]);
  // نفس الملف تاني: مبيتكررش ومبيعدّلش اللي نزلت
  assert.match(api.call('checkRecipes', { recipes }).problems[0].why, /بالاسم ده/);
});

test('the blank form lists the ingredients available now, and only adds new recipes', async (t) => {
  const { db, api, rows, file } = setup(t);
  api.call('addIngredient', { name: 'كراميل', unit: 'مل' }); // اتضافت دلوقتي
  db.exec('UPDATE ingredients SET gone=1 WHERE id=3'); // واتشالت
  await exportRecipes(api.call('recipeSheet', { form: true }), file);
  const fill = async (change) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file); change(wb.worksheets[0], wb); await wb.xlsx.writeFile(file); return readRecipes(file); };
  await assert.rejects(() => readRecipes(file), (e) => /فاضي/.test(e.userMessage));
  let recipes = await fill((ws, wb) => {
    const list = wb.getWorksheet('الخامات').getColumn(1).values.slice(2);
    assert.ok(list.includes('كراميل') && !list.includes('اناناس'));
    assert.match(ws.getCell('H2').value.formula, /VLOOKUP/);
    ['', 'لاتيه آيس', 'X', 'قهوة', 120, 'كراميل', 20].forEach((v, i) => { ws.getCell(2, i + 1).value = v; });
    ws.getCell('F3').value = 'بن اسبريسو'; ws.getCell('G3').value = 18;
  });
  // اسم موجود: الفورم مبتعدّلش وصفة قديمة
  assert.match(api.call('checkRecipes', { recipes }).problems[0].why, /بالاسم ده/);
  recipes = await fill((ws) => { ws.getCell('B2').value = 'كراميل لاتيه'; });
  assert.deepEqual(api.call('importRecipes', { recipes }), { added: 1, changed: 0 });
  const made = db.prepare("SELECT id, category, price FROM products WHERE name='كراميل لاتيه'").get();
  assert.deepEqual([made.category, made.price, rows(made.id).map((r) => r[1])], ['قهوة', 120, [18, 20]]);
  assert.deepEqual(rows(1), [[1, 18], [2, 200.5]]);
});
