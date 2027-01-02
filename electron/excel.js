// استيراد بيانات الشيت (xlsx) وتصدير التقارير
// مكتبة الإكسيل تقيلة في الفتح، فبتتحمل أول ما حد يحتاجها بس
const workbook = () => new (require('exceljs').Workbook)();
const { tx, readyPacking } = require('./db');

const { simple } = require('./plain-text');
// كل ملف بيطلع من البرنامج: نفس كلام الشاشة، من غير همزات
async function save(wb, file) {
  wb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((cell) => { if (typeof cell.value === 'string') cell.value = simple(cell.value); })));
  // من غير مسار: المحتوى نفسه بيرجع (للموبايل والمتصفح)
  if (!file) return Buffer.from(await wb.xlsx.writeBuffer());
  return wb.xlsx.writeFile(file);
}

function valueOf(cell) {
  let v = cell.value;
  if (v && typeof v === 'object') {
    if ('result' in v) v = v.result;
    else if (v.richText) v = v.richText.map((t) => t.text).join('');
    else if ('formula' in v || 'sharedFormula' in v || 'error' in v) v = '';
  }
  return v ?? '';
}
const text = (v) => String(v).trim();
const num = (v) => {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

// بيرجع الصفوف اللي تحت سطر العناوين، كل صف object بأسماء الأعمدة (أول عمود بالاسم لو اتكرر)
function table(wb, sheetName, firstHeader) {
  const ws = wb.getWorksheet(sheetName);
  if (!ws) throw Object.assign(new Error(), { userMessage: `صفحة "${sheetName}" مش موجودة في الملف` });
  let headers = null;
  const rows = [];
  ws.eachRow((row) => {
    const cells = [];
    for (let c = 1; c <= ws.columnCount; c++) cells.push(valueOf(row.getCell(c)));
    if (!headers) {
      if (text(cells[0]) === firstHeader) headers = cells.map(text);
      return;
    }
    const record = {};
    headers.forEach((h, i) => { if (h && !(h in record)) record[h] = cells[i]; });
    if (text(record[firstHeader])) rows.push(record);
  });
  if (!headers) throw Object.assign(new Error(), { userMessage: `مش لاقي عناوين صفحة "${sheetName}"` });
  return rows;
}

async function importWorkbook(db, file) {
  const wb = workbook();
  await wb.xlsx.readFile(file);
  const products = table(wb, 'المنتجات', 'المنتج');
  const ingredients = table(wb, 'الخامات', 'اسم الخامة');
  const recipes = table(wb, 'الوصفات', 'المنتج');
  const types = table(wb, 'بنود المصروفات', 'البند');
  const assets = wb.getWorksheet('الأصول الثابتة') ? table(wb, 'الأصول الثابتة', 'الأصل') : [];

  return tx(db, () => {
    const hasSales = db.prepare('SELECT 1 FROM stock_moves LIMIT 1').get();
    const upProduct = db.prepare(`INSERT INTO products (name, category, price) VALUES (?,?,?)
      ON CONFLICT(name) DO UPDATE SET category=excluded.category, price=excluded.price`);
    for (const p of products) upProduct.run(text(p['المنتج']), text(p['القسم']) || 'أخرى', num(p['سعر البيع']));

    // بعد أول بيع، الاستيراد ميلمسش الرصيد اللي التطبيق حسبه
    const upIng = db.prepare(`INSERT INTO ingredients (name, unit, unit_cost, stock, reorder_level, sweetener_dose) VALUES (?,?,?,?,?,?)
      ON CONFLICT(name) DO UPDATE SET unit=excluded.unit, unit_cost=excluded.unit_cost, reorder_level=excluded.reorder_level,
      sweetener_dose=excluded.sweetener_dose ${hasSales ? '' : ', stock=excluded.stock'}`);
    for (const i of ingredients) {
      const pack = num(i['كمية العبوة (بنفس الوحدة)']);
      const unitCost = pack > 0 && num(i['سعر العبوة']) > 0 ? num(i['سعر العبوة']) / pack : num(i['سعر الوحدة']);
      upIng.run(text(i['اسم الخامة']), text(i['الوحدة']), unitCost, num(i['رصيد أول المدة']), num(i['حد الطلب']), num(i['جرعة التحلية للكوباية']));
    }

    const productId = db.prepare('SELECT id FROM products WHERE name=?');
    const ingredientId = db.prepare('SELECT id FROM ingredients WHERE name=?');
    const clear = db.prepare('DELETE FROM recipes WHERE product_id=?');
    const insert = db.prepare('INSERT INTO recipes VALUES (?,?,?)');
    const cleared = new Set();
    const missing = new Set();
    let lines = 0;
    for (const r of recipes) {
      const p = productId.get(text(r['المنتج']));
      const i = ingredientId.get(text(r['الخامة']));
      if (!p || !i) { missing.add(text(!p ? r['المنتج'] : r['الخامة'])); continue; }
      if (!cleared.has(p.id)) { clear.run(p.id); cleared.add(p.id); }
      insert.run(p.id, i.id, num(r['الكمية للوحدة']));
      lines++;
    }

    const upType = db.prepare('INSERT INTO expense_types VALUES (?,?) ON CONFLICT(name) DO UPDATE SET kind=excluded.kind');
    for (const t of types) upType.run(text(t['البند']), text(t['النوع']) || 'متغير');

    // الأصول بتتستورد مرة واحدة بس علشان متتكررش
    if (!db.prepare('SELECT 1 FROM assets LIMIT 1').get()) {
      const addAsset = db.prepare('INSERT INTO assets (name, category, bought_on, cost, life_years, note) VALUES (?,?,?,?,?,?)');
      for (const a of assets) {
        const date = a['تاريخ الشراء'];
        if (!(date instanceof Date) || !num(a['التكلفة'])) continue;
        addAsset.run(text(a['الأصل']), text(a['الفئة']), date.toISOString().slice(0, 10), num(a['التكلفة']), num(a['العمر الافتراضي (سنين)']), text(a['المورد / ملاحظات'] ?? ''));
      }
    }

    readyPacking(db);
    return { products: products.length, ingredients: ingredients.length, recipeLines: lines, missing: [...missing] };
  });
}

// صفحة التحضيرات فيها جدولين جنب بعض: النواتج (A,B) والمكونات (H,I,J)
async function importPreps(db, file) {
  const wb = workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet('التحضيرات');
  if (!ws) return 0;
  const id = db.prepare('SELECT id FROM ingredients WHERE name=?');
  return tx(db, () => {
    const preps = new Set();
    let started = false;
    ws.eachRow((row) => {
      const cell = (c) => valueOf(row.getCell(c));
      if (!started) { started = text(cell(1)) === 'الصنف المحضّر'; return; }
      const output = id.get(text(cell(1)));
      if (output) db.prepare('INSERT OR IGNORE INTO preps VALUES (?,?)').run(output.id, num(cell(2)));
    });
    started = false;
    ws.eachRow((row) => {
      const cell = (c) => valueOf(row.getCell(c));
      if (!started) { started = text(cell(8)) === 'الصنف المحضّر'; return; }
      const output = id.get(text(cell(8)));
      const part = id.get(text(cell(9)));
      if (!output || !part) return;
      db.prepare('INSERT OR IGNORE INTO preps VALUES (?,0)').run(output.id);
      db.prepare('INSERT INTO prep_items VALUES (?,?,?)').run(output.id, part.id, num(cell(10)));
      preps.add(output.id);
    });
    return preps.size;
  });
}

async function exportReport(report, file) {
  const wb = workbook();
  const sheet = (name, headers, rows) => {
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true }] });
    ws.addRow(headers).font = { bold: true };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c) => { c.width = 20; });
  };
  sheet('الملخص', ['البند', 'القيمة'], [
    ['من', report.from], ['إلى', report.to], ['عدد الأوردرات', report.orders], ['إجمالي المبيعات', report.gross],
    ['الخصومات', report.discount], ['الضيافة', report.hospitality], ['رسوم حجز ومناسبات', report.events || 0], ['صافي المبيعات', report.net], ['التكلفة', report.cost], ['مشتريات المناسبات', report.eventCost || 0], ['ديبوزيت حجوزات (صافي اللي دخل)', report.deposits || 0],
    ['آجل على العملاء في الفترة', report.creditGiven || 0], ['آجل اتحصّل من العملاء', report.creditCollected || 0], ['باقي على العملاء دلوقتي', report.creditOwed || 0],
    ['المصروفات', report.expenses], ['المشتريات', report.purchases], ['صافي الربح', report.profit],
    ['فرق الكاش', report.cashDiff], ['فرق الإلكتروني', report.electronicDiff],
    ...report.byMethod.map((m) => [`محصّل ${m.method}`, m.amount]),
  ]);
  sheet('الأيام', ['اليوم', 'الأوردرات', 'صافي المبيعات', 'التكلفة'], report.days.map((d) => [d.day, d.orders, d.net, d.cost]));
  sheet('المنتجات', ['المنتج', 'الكمية', 'المبيعات', 'الربح'], report.products.map((p) => [p.name, p.qty, p.sales, p.profit]));
  sheet('المصروفات', ['الوقت', 'البند', 'المبلغ', 'الدفع', 'المورد', 'ملاحظة', 'النوع', 'بواسطة'],
    report.expenseRows.map((e) => [e.at, e.category, e.amount, e.method, e.supplier, e.note, e.is_purchase ? 'مشتريات' : 'مصروف', e.by]));
  sheet('المرتبات', ['الشهر', 'الموظف', 'الوظيفة', 'الأساسي', 'الإضافي', 'الخصومات', 'السلف', 'الصافي', 'الدفع', 'تاريخ الصرف', 'ملاحظة'],
    (report.salaries ?? []).map((s) => [s.month, s.name, s.job, s.base, s.bonus, s.deductions, s.advance, s.net, s.method, s.at, s.note]));
  sheet('الإيجارات', ['الشهر', 'البيان', 'المؤجر', 'المبلغ', 'الدفع', 'تاريخ الدفع', 'ملاحظة'],
    (report.rents ?? []).map((r) => [r.month, r.title, r.landlord, r.amount, r.method, r.at, r.note]));
  await save(wb, file);
}

// ورقة الجرد: بتطلع بالخامات ورصيد البرنامج، وبتتملى في عمود "الرصيد الفعلي" وترجع تاني
async function exportCount(rows, file) {
  const wb = workbook();
  const ws = wb.addWorksheet('الجرد', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.addRow(['الكود', 'الخامة', 'الوحدة', 'رصيد البرنامج', 'الرصيد الفعلي', 'ملاحظة']).font = { bold: true };
  rows.forEach((r) => ws.addRow([r.id, r.name, r.unit || '', r.stock, r.actual ?? '', '']));
  [8, 30, 10, 16, 16, 24].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.getColumn(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF6D5' } };
  await save(wb, file);
}

async function readCount(file) {
  const wb = workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  if (!ws) throw Object.assign(new Error(), { userMessage: 'الملف فاضي' });
  const head = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { head[i] = text(valueOf(c)); });
  const col = (names) => head.findIndex((h) => names.includes(h));
  const id = col(['الكود', 'كود', 'id']);
  const name = col(['الخامة', 'الصنف', 'الاسم']);
  const actual = col(['الرصيد الفعلي', 'الفعلي', 'العدد']);
  if (actual < 0 || (id < 0 && name < 0)) throw Object.assign(new Error(), { userMessage: 'الملف لازم يكون فيه عمود "الرصيد الفعلي" وعمود "الكود" أو "الخامة" — صدّر ورقة الجرد من البرنامج واملاها' });
  const out = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const v = valueOf(row.getCell(actual));
    if (v === '' || v === null) return;
    out.push({ id: id > 0 ? num(valueOf(row.getCell(id))) || null : null, name: name > 0 ? text(valueOf(row.getCell(name))) : '', actual: num(v) });
  });
  return out;
}

// شيت الوصفات: كل خامة في سطر، وصفحة تانية فيها أسماء الخامات ووحداتها
const RECIPE_HEADS = ['الكود', 'المنتج', 'الاسم بالإنجليزي', 'القسم', 'سعر البيع', 'الخامة', 'الكمية', 'الوحدة'];
const FORM = 'فورم وصفة'; // اسم صفحة الفورم الفاضية: اللي فيها وصفات جديدة بس
const LIKE = 'منسوخة من'; // في ملف الوصفة الواحدة بس
async function exportRecipes({ recipes, ingredients, categories = [], copy = false, form = false }, file) {
  const wb = workbook();
  const sheet = (name, heads, widths) => {
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
    const head = ws.addRow(heads);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF97432A' } };
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    return ws;
  };
  const ws = sheet(form ? FORM : 'الوصفات', copy ? [...RECIPE_HEADS, LIKE] : RECIPE_HEADS, [8, 30, 28, 20, 12, 30, 12, 10, 26]);
  if (copy) {
    // وصفة واحدة تتعدل وترجع وصفة جديدة: من غير كود، والاسم في أول سطر بس علشان يتغير مرة واحدة
    const r = recipes[0];
    (r.items.length ? r.items : [['', '', '']]).forEach((item, i) => ws.addRow(i ? ['', '', '', '', '', ...item] : ['', r.name, r.nameEn, r.category, r.price, ...item, r.name]));
    for (const c of ['B2', 'C2', 'D2', 'E2']) ws.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
  } else for (const r of recipes) for (const [name, qty, unit] of r.items.length ? r.items : [['', '', '']]) ws.addRow([r.id, r.name, r.nameEn, r.category, r.price, name, qty, unit]);
  if (!copy && !form) ws.autoFilter = { from: 'A1', to: 'H1' };
  if (form) {
    // الوحدة بتتكتب لوحدها لما الخامة تتختار
    for (let n = 2; n <= 61; n++) ws.getCell(`H${n}`).value = { formula: `IF(F${n}="","",IFERROR(VLOOKUP(F${n},'الخامات'!$A$2:$B$${ingredients.length + 1},2,FALSE),""))`, result: '' };
    for (const c of ['B2', 'C2', 'D2', 'E2', 'F2', 'G2']) ws.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
    ws.getColumn(1).hidden = true; // الكود مالوش لازمة هنا
  }
  const list = sheet('الخامات', ['الخامة', 'الوحدة'], [34, 12]);
  ingredients.forEach((i) => list.addRow([i.name, i.unit]));
  const groups = sheet('الاقسام', ['القسم'], [30]);
  categories.forEach((c) => groups.addRow([c]));
  // القسم والخامة بيتختاروا من قايمة، وممكن يتكتبوا باليد
  // على العمود كله مرة واحدة، علشان الملف ميبقاش فيه سطور فاضية
  const choose = (col, name, n, only = false) => { if (n) ws.dataValidations.add(`${col}2:${col}5000`, { type: 'list', allowBlank: true, showErrorMessage: only, errorTitle: 'اختار من القايمة', error: 'الخامة دي مش في قايمة الخامات المتاحة', formulae: [`'${name}'!$A$2:$A$${n + 1}`] }); };
  choose('D', 'الاقسام', categories.length);
  choose('F', 'الخامات', ingredients.length, form);
  const help = sheet('طريقة الاستخدام', ['الشرح'], [110]);
  (form ? [
    'اكتب اسم الوصفة بالعربي وبالإنجليزي والقسم وسعر البيع في أول سطر.',
    'الخامة: اختارها من القايمة، واكتب الكمية. الوحدة بتتكتب لوحدها.',
    'كل خامة في سطر لوحدها، وسيب خانة الاسم فاضية في السطور اللي تحت.',
    'وصفة تانية في نفس الفورم: اكتب اسمها في أول سطر فاضي وكمّل بنفس الطريقة.',
    'احفظ الملف، وبعدين من شاشة الوصفات دوس «استيراد إكسيل».',
  ] : copy ? [
    'الملف ده نسخة من وصفة، علشان تعمل منها وصفة جديدة. الوصفة الأصلية مش هتتغير.',
    'غيّر الخانات الصفرا: الاسم بالعربي وبالإنجليزي، والقسم من القايمة، وسعر البيع.',
    'غيّر الكميات، أو زوّد سطر بخامة، أو امسح سطر خامة. كل خامة في سطر لوحدها.',
    'اسم الخامة من القايمة، والكمية بنفس وحدتها.',
    'الوصفة الجديدة بتاخد نفس اختيارات التحلية واللبن والتغليف بتاعة الأصلية، وتقدر تغيرها بعد كده من البرنامج.',
    'عايز كذا وصفة؟ انسخ السطور كلها تحت بعض، وغيّر الاسم في كل نسخة.',
    'احفظ الملف، وبعدين من شاشة الوصفات دوس «استيراد إكسيل».',
  ] : ['كل خامة في سطر لوحدها.',
    'وصفة جديدة: اكتبها تحت آخر سطر، وسيب خانة الكود فاضية، واكتب الاسم بالعربي وبالإنجليزي والقسم وسعر البيع والخامات.',
    'لو الوصفة فيها كذا خامة، اكتب اسم المنتج في أول سطر، وممكن تسيبه فاضي في اللي تحته.',
    'تعديل وصفة موجودة: غيّر الكمية، أو زوّد سطر بخامة، أو امسح سطر الخامة. الوصفة بتتسجل بالخامات اللي في الملف بالظبط.',
    'الوصفة اللي تمسحها كلها من الملف مبتتمسحش من البرنامج، بتفضل زي ما هي.',
    'اسم وقسم وسعر المنتج الموجود مبيتغيروش من هنا، بيتغيروا من البرنامج.',
    'اسم الخامة لازم يكون من صفحة «الخامات»، والكمية بنفس وحدتها.',
  ]).forEach((line) => help.addRow([line]));
  return save(wb, file);
}

// file: مسار، أو محتوى الملف نفسه
async function readRecipes(file) {
  const refuse = (userMessage) => { throw Object.assign(new Error(), { userMessage }); };
  const wb = workbook();
  try { await (Buffer.isBuffer(file) ? wb.xlsx.load(file) : wb.xlsx.readFile(file)); } catch { refuse('الملف مش بيتفتح — لازم يكون إكسيل بصيغة xlsx'); }
  const ws = wb.worksheets.find((s) => simple(s.name).trim() === simple('الوصفات')) || wb.worksheets[0];
  const at = {};
  ws?.getRow(1).eachCell((c, i) => { at[simple(text(valueOf(c)))] ??= i; });
  const col = Object.fromEntries(['id', 'name', 'nameEn', 'category', 'price', 'ingredient', 'qty', 'unit'].map((k, i) => [k, at[simple(RECIPE_HEADS[i])]]));
  if (!col.name || !col.ingredient || !col.qty) refuse('الملف لازم يكون فيه أعمدة «المنتج» و«الخامة» و«الكمية» — صدّر الوصفات من البرنامج واكتب في نفس الملف');
  const form = simple(ws.name).trim() === simple(FORM);
  const likeAt = at[simple(LIKE)];
  const recipes = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const v = (k) => (col[k] ? text(valueOf(row.getCell(col[k]))) : '');
    const [id, name, ingredient, qty, unit] = ['id', 'name', 'ingredient', 'qty', 'unit'].map(v);
    if (!id && !name && !ingredient && !qty) return;
    let r = recipes.at(-1);
    // الاسم فاضي = لسه في نفس الوصفة اللي فوق. والوصفة ممكن سطورها تكون متفرقة في الملف
    if (id || name || !r) {
      const same = recipes.find((x) => x.id === id && x.name === name);
      if (same) r = same;
      else recipes.push(r = { row: n, id, name, nameEn: v('nameEn'), category: v('category'), price: v('price'), ...(form ? { form } : {}), ...(likeAt && text(valueOf(row.getCell(likeAt))) ? { like: text(valueOf(row.getCell(likeAt))) } : {}), items: [] });
    }
    if (ingredient || qty) r.items.push([ingredient, qty, unit, n]);
  });
  if (!recipes.length) refuse('الملف فاضي');
  return recipes;
}

// شيت المبيعات: كل أوردر في سطر، وعمود لكل طريقة دفع، وصورة الدفع جنبه. والمصروفات والمشتريات بصورها
async function exportSales(data, file, readPhoto) {
  const wb = workbook();
  const sheet = (name, headers, widths) => {
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
    const head = ws.addRow(headers);
    head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF97432A' } };
    widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
    return ws;
  };
  const picture = (ws, file, row, col) => {
    const src = file && readPhoto(file);
    if (!src) return false;
    const id = wb.addImage({ base64: src.split(',')[1], extension: 'jpeg' });
    ws.addImage(id, { tl: { col: col - 1 + 0.1, row: row - 1 + 0.1 }, ext: { width: 110, height: 80 }, editAs: 'oneCell' });
    ws.getRow(row).height = 66;
    return true;
  };
  const sum = (ws, from, to, cols, label) => {
    const row = ws.addRow([]);
    row.getCell(1).value = label;
    for (const c of cols) {
      const letter = ws.getColumn(c).letter;
      row.getCell(c).value = { formula: `SUM(${letter}${from}:${letter}${to})` };
    }
    row.font = { bold: true };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3E6D8' } };
  };
  const methods = data.methods;
  const base = ['رقم الأوردر', 'اليوم', 'الوقت', 'النوع', 'الترابيزة', 'الويتر', 'الكاشير', 'الأصناف', 'الإجمالي', 'خصم', 'سبب الخصم', 'ضيافة', 'رسوم حجز', 'خدمة', 'ضريبة', 'إجمالي الحساب', 'منه ديبوزيت', 'منه آجل', 'عميل الآجل'];
  const ws = sheet('المبيعات', [...base, ...methods, 'صور الدفع'], [10, 12, 8, 10, 9, 12, 12, 40, 11, 9, 18, 9, 10, 9, 9, 11, 11, 11, 16, ...methods.map(() => 12), 18]);
  const photoCol = base.length + methods.length + 1;
  data.orders.forEach((o) => {
    const by = (m) => o.payments.filter((p) => p.method === m).reduce((s, p) => s + p.amount, 0) || null;
    const row = ws.addRow([o.id, o.business_date, String(o.paid_at || '').slice(11, 16), o.type, o.table_no || '', o.waiter || '', o.paid_by || '', o.items,
      o.subtotal, o.discount || null, [o.discount_pct ? `${o.discount_pct}%` : '', o.discount_reason].filter(Boolean).join(' — '), o.hospitality || null, o.event_fee || null, o.service || null, o.tax || null, o.total, o.deposit || null, o.credit || null, o.customer || '', ...methods.map(by)]);
    // أكتر من صورة: الأولى جوه الخلية والباقي في الأعمدة اللي بعدها
    o.payments.filter((p) => p.photo).forEach((p, i) => picture(ws, p.photo, row.number, photoCol + i));
  });
  if (data.orders.length) sum(ws, 2, data.orders.length + 1, [9, 10, ...Array.from({ length: 7 }, (_, i) => 12 + i), ...methods.map((_, i) => base.length + 1 + i)], 'الإجمالي');

  // طرق الدفع لكل يوم
  const deposits = data.deposits || [];
  const collections = data.collections || [];
  const entered = [...deposits, ...collections]; // فلوس دخلت من غير أوردر في نفس اليوم
  const days = [...new Set([...data.orders, ...entered].map((o) => o.business_date))].sort();
  const wm = sheet('طرق الدفع', ['اليوم', 'عدد الأوردرات', ...methods, 'الإجمالي'], [12, 14, ...methods.map(() => 14), 14]);
  days.forEach((d) => {
    const list = data.orders.filter((o) => o.business_date === d);
    const per = methods.map((m) => list.reduce((s, o) => s + o.payments.filter((p) => p.method === m).reduce((t, p) => t + p.amount, 0), 0) + entered.filter((x) => x.business_date === d && x.method === m).reduce((s, x) => s + x.amount, 0));
    wm.addRow([d, list.length, ...per, per.reduce((s, v) => s + v, 0)]);
  });
  if (days.length) sum(wm, 2, days.length + 1, Array.from({ length: methods.length + 2 }, (_, i) => 2 + i), 'الإجمالي');

  const wp = sheet('الأصناف', ['الصنف', 'الكمية', 'المبيعات'], [30, 10, 14]);
  data.products.forEach((p) => wp.addRow([p.name, p.qty, p.sales]));
  if (data.products.length) sum(wp, 2, data.products.length + 1, [2, 3], 'الإجمالي');

  const we = sheet('المصروفات والمشتريات', ['الوقت', 'النوع', 'البند', 'المبلغ', 'الدفع', 'من الدرج', 'المورد', 'ملاحظة', 'بواسطة', 'الصورة'], [17, 10, 22, 11, 11, 9, 16, 24, 12, 18]);
  data.expenses.forEach((e) => {
    const row = we.addRow([e.at, e.is_purchase ? 'مشتريات' : 'مصروف', e.category, e.amount, e.method, e.from_drawer ? 'أيوه' : '', e.supplier || '', e.note || '', e.by || '']);
    picture(we, e.photo, row.number, 10);
    picture(we, e.invoice, row.number, 11);
  });
  if (data.expenses.length) sum(we, 2, data.expenses.length + 1, [4], 'الإجمالي');
  const wd = sheet('ديبوزيت الحجوزات', ['الوقت', 'رقم الحجز', 'المناسبة', 'صاحب الحجز', 'المبلغ (بالسالب = اترد)', 'الدفع', 'بواسطة', 'ملاحظة', 'الصورة'], [17, 10, 16, 20, 16, 12, 12, 28, 18]);
  deposits.forEach((x) => {
    const row = wd.addRow([x.at, x.event_id, x.kind, x.customer, x.amount, x.method, x.by || '', x.note || '']);
    picture(wd, x.photo, row.number, 9);
  });
  if (deposits.length) sum(wd, 2, deposits.length + 1, [5], 'الإجمالي');
  const wc = sheet('تحصيل الآجل', ['الوقت', 'العميل', 'التليفون', 'المبلغ', 'الدفع', 'بواسطة', 'ملاحظة', 'الصورة'], [17, 20, 16, 14, 12, 12, 28, 18]);
  collections.forEach((x) => {
    const row = wc.addRow([x.at, x.customer, x.phone || '', x.amount, x.method, x.by || '', x.note || '']);
    picture(wc, x.photo, row.number, 8);
  });
  if (collections.length) sum(wc, 2, collections.length + 1, [4], 'الإجمالي');
  for (const w of [ws, wm, wp, we, wd, wc]) w.eachRow((r) => { r.alignment = { vertical: 'middle', wrapText: true }; });
  await save(wb, file);
}

// أي جدول (زي سجل العمليات) لملف Excel: ورقة لكل جدول
async function exportTables(doc, file) {
  const wb = workbook();
  for (const t of doc.tables) {
    const ws = wb.addWorksheet(String(t.title || 'تقرير').replace(/[\\/*?:[\]]/g, ' ').slice(0, 31), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
    ws.addRow(t.headers).font = { bold: true };
    t.rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c, i) => { c.width = Math.min(70, Math.max(12, ...[t.headers[i], ...t.rows.slice(0, 300).map((r) => r[i])].map((v) => String(v ?? '').length + 3))); });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.headers.length } };
  }
  await save(wb, file);
}

// اسم ملف الوصفات: كلها، أو نسخة من وصفة واحدة
const recipeFile = (data, day) => (data.form ? `فورم-وصفة-${day}.xlsx` : data.copy ? `وصفة-${data.recipes[0].name.replace(/[\\/:*?"<>|]/g, ' ')}.xlsx` : `الوصفات-${day}.xlsx`);

module.exports = { recipeFile, exportTables, importWorkbook, importPreps, exportReport, exportCount, readCount, exportSales, exportRecipes, readRecipes };
