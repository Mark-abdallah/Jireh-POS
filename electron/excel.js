// استيراد بيانات الشيت (xlsx) وتصدير التقارير
const ExcelJS = require('exceljs');
const { tx } = require('./db');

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
  const wb = new ExcelJS.Workbook();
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

    return { products: products.length, ingredients: ingredients.length, recipeLines: lines, missing: [...missing] };
  });
}

// صفحة التحضيرات فيها جدولين جنب بعض: النواتج (A,B) والمكونات (H,I,J)
async function importPreps(db, file) {
  const wb = new ExcelJS.Workbook();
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
  const wb = new ExcelJS.Workbook();
  const sheet = (name, headers, rows) => {
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true }] });
    ws.addRow(headers).font = { bold: true };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c) => { c.width = 20; });
  };
  sheet('الملخص', ['البند', 'القيمة'], [
    ['من', report.from], ['إلى', report.to], ['عدد الأوردرات', report.orders], ['إجمالي المبيعات', report.gross],
    ['الخصومات', report.discount], ['الضيافة', report.hospitality], ['صافي المبيعات', report.net], ['التكلفة', report.cost],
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
  await wb.xlsx.writeFile(file);
}

// ورقة الجرد: بتطلع بالخامات ورصيد البرنامج، وبتتملى في عمود "الرصيد الفعلي" وترجع تاني
async function exportCount(rows, file) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('الجرد', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.addRow(['الكود', 'الخامة', 'الوحدة', 'رصيد البرنامج', 'الرصيد الفعلي', 'ملاحظة']).font = { bold: true };
  rows.forEach((r) => ws.addRow([r.id, r.name, r.unit || '', r.stock, r.actual ?? '', '']));
  [8, 30, 10, 16, 16, 24].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.getColumn(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF6D5' } };
  await wb.xlsx.writeFile(file);
}

async function readCount(file) {
  const wb = new ExcelJS.Workbook();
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

module.exports = { importWorkbook, importPreps, exportReport, exportCount, readCount };
