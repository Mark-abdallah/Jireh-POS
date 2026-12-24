// أسعار المنيو المطبوع (فولدر «منيو»، ديسمبر 2026). بيحدّث الأسعار المختلفة ويضيف المنتجات الجديدة بس،
// وأي منتج في البرنامج مش مكتوب في المنيو سعره بيبقى صفر (يعني مش متاح للبيع لحد ما يتسعّر).
// الاستخدام (والبرنامج مقفول): node scripts/update-menu.js <ملف jireh.db>   أو   node scripts/update-menu.js --seed
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const m = (category, rows) => rows.map(([name, price, en]) => ({ category, name, price, en: en || '' }));
const pair = (name, hot, iced) => [[`${name} ساخن`, hot], [`${name} آيس`, iced]];
const MENU = [
  ...m('وافل', [['وافل شوكليت', 70, 'Chocolate Waffle'], ['وافل لوتس', 70, 'Lotus Waffle'], ['وافل كراميل', 70, 'Caramel Waffle'], ['وافل بلوبيري', 70, 'Blueberry Waffle'], ['وافل بيستاشيو', 80, 'Pistachio Waffle']]),
  ...m('سينابون', [['سينابون كلاسيك', 120, 'Classic Cinnabon'], ['سينابون شوكليت', 140, 'Chocolate Cinnabon'], ['سينابون لوتس', 140, 'Lotus Cinnabon'], ['سينابون كراميل', 140, 'Caramel Cinnabon'], ['سينابون بلوبيري', 140, 'Blueberry Cinnabon'], ['سينابون بيستاشيو', 150, 'Pistachio Cinnabon']]),
  ...m('إسبريسو', [['أفوجاتو', 70], ...pair('إسبريسو سنجل', 50, 60), ...pair('إسبريسو دبل', 70, 80), ...pair('أمريكانو', 50, 60), ...pair('ميكاتو', 60, 70), ...pair('كورتادو', 60, 70),
    ...pair('فلات وايت', 70, 80), ...pair('لاتيه', 90, 100), ...pair('كابتشينو', 100, 110), ...pair('موكا', 110, 120), ...pair('سبانيش لاتيه', 110, 120)]),
  ...m('ماتشا', [['أفوجاتو ماتشا', 80], ['شاي الماتشا', 60], ['ماتشا لاتيه', 80], ['ماتشا باور', 90], ['آيس ماتشا', 100], ['ماتشا أفوكادو', 140], ['شيك ماتشا باور', 120]]),
  ...m('قهوة', [...['فاتح', 'وسط', 'غامق', 'محوج'].flatMap((k) => [[`قهوة تركي ${k}`, 40], [`قهوة دبل ${k}`, 60]]), ['قهوة فرنساوي', 70], ['نسكافيه لاتيه', 70], ['نسكافيه بلاك', 40], ['آيس كوفي', 80]]),
  ...m('حلويات', [['بان كيك', 70], ['تشيز كيك لوز', 120], ['تشيز كيك شوفان', 100], ['براونيز', 70], ['بودينج', 70], ['كوكيز', 70], ['ميني شوكلت لوز', 15], ['ميني شوكلت شوفان', 15], ['ميني شوكلت سوداني', 15],
    ['تمر مكسرات', 15], ['بسكوت إسبريسو', 15], ['بار شوكلت شوفان', 50], ['بار شوكلت لوز', 50], ['بار شوكلت سوداني', 50]]),
  ...m('أعشاب وشاي', [['اخناسيا', 40], ['قرفة وجنزبيل', 40], ['تلطيف الكحة', 40], ['كركديه', 40], ['نعناع', 40], ['جينسنج كاي', 50], ['بقدونس وكرفس', 40], ['شاي أخضر', 40], ['القديس يوحنا', 40], ['ينسون', 40],
    ['هوت سيدر', 60], ['شاي بلبن', 50], ['شاي كرك', 60], ['قرفة بلبن', 50], ['آيس تي', 50]]),
  ...m('باور آند بالك', [['دايناميس', 120], ['جولدن بوست', 100], ['باور', 100], ['كاجوكا', 120], ['ليون', 200], ['إيجل', 140], ['إنرجي', 120]]),
  ...m('إضافات', [['إضافة مكسرات', 20], ...['كراميل', 'شوكلت', 'بيستاشيو', 'سينامون', 'فراولة', 'بلوبيري', 'لوتس'].map((s) => [`إضافة صوص ${s}`, 20]), ['إضافة واي بروتين', 50], ['إضافة بذور شيا', 20], ['إضافة شوت إسبريسو', 30], ['مياه صغيرة', 15]]),
  ...m('فرابيه', [['فرابيه لاتيه', 100], ['فرابيه كابتشينو', 110], ['فرابيه موكا', 130], ['فرابيه لوتس', 130], ['فرابيه بيستاشيو', 140], ['فرابيه سبانيش لاتيه', 140], ['فرابيه كراميل', 130], ['فرابيه سينامون', 130], ['فرابيه ماتشا', 130]]),
  ...m('شوكليت', [['آيس شوكليت', 110], ['آيس شوكليت بروتين', 120], ['هوت شوكليت', 90]]),
  ...m('كيدز', [['هيرو', 100], ['بليس', 100], ['جوي', 100]]),
  ...m('فواكه بلبن', [['موز لبن', 80], ['فراولة لبن', 80], ['أفوكادو لبن', 130], ['مانجا لبن', 90], ['بابايا لبن', 80]]),
  ...m('عصير فريش', [['عصير مانجا', 80], ['عصير برتقال', 70], ['عصير ليمون', 60], ['عصير فراولة', 70], ['عصير تفاح', 90]]),
  ...m('ميكس فواكه', [['أفوكادو مانجا', 130], ['فراولة مانجا', 80], ['بابايا مانجا', 70], ['برتقال فراولة', 80], ['برتقال ليمون', 80], ['بابايا موز', 80]]),
  ...m('ميلك شيك', [['ميلك شيك زبدة فول سوداني', 150], ['ميلك شيك موز', 150], ['ميلك شيك مانجا', 150], ['ميلك شيك فراولة', 150], ['ميلك شيك شوكليت', 160], ['ميلك شيك كراميل', 160], ['ميلك شيك سينامون', 160],
    ['ميلك شيك لوتس', 160, 'Lotus Milkshake'], ['ميلك شيك إسبريسو', 160], ['ميلك شيك ماتشا', 170, 'Matcha Milkshake'], ['ميلك شيك كوكيز', 170], ['ميلك شيك براونيز', 170], ['ميلك شيك بلوبيري', 170], ['ميلك شيك نوتيلا', 170],
    ['ميلك شيك بيستاشيو', 180], ['ميلك شيك تشيز كيك', 190]]),
];

function updateMenu(db) {
  const changed = []; const added = [];
  db.exec('BEGIN');
  try {
    for (const p of MENU) {
      const old = db.prepare('SELECT id, price FROM products WHERE name=?').get(p.name);
      if (!old) {
        db.prepare('INSERT INTO products (name, name_en, category, price) VALUES (?,?,?,?)').run(p.name, p.en, p.category, p.price);
        added.push(`${p.name}: ${p.price}`);
      } else if (old.price !== p.price) {
        db.prepare('UPDATE products SET price=? WHERE id=?').run(p.price, old.id);
        changed.push(`${p.name}: ${old.price} ← ${p.price}`);
      }
    }
    const names = new Set(MENU.map((p) => p.name));
    for (const p of db.prepare('SELECT id, name, price FROM products WHERE price > 0').all()) {
      if (names.has(p.name)) continue;
      db.prepare('UPDATE products SET price=0 WHERE id=?').run(p.id);
      changed.push(`${p.name}: ${p.price} ← 0 (مش في المنيو)`);
    }
    if (changed.length || added.length) {
      const at = new Date().toLocaleString('sv-SE');
      const log = db.prepare('INSERT INTO audit_log (at, user, action, details) VALUES (?,?,?,?)');
      for (const c of changed) log.run(at, 'تحديث المنيو', 'تسعير منتج', c);
      for (const a of added) log.run(at, 'تحديث المنيو', 'منتج جديد', a);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  const names = new Set(MENU.map((p) => p.name));
  const notInMenu = db.prepare('SELECT name, price FROM products WHERE active=1').all().filter((p) => !names.has(p.name));
  return { changed, added, notInMenu };
}

// ملف البداية اللي بيتركّب مع البرنامج على أي جهاز جديد
async function updateSeed() {
  const ExcelJS = require('exceljs');
  const file = path.join(__dirname, '..', 'seed', 'data.xlsx');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet('المنتجات');
  let head = 0; const col = {}; const rowOf = {}; let last = 0;
  ws.eachRow((row, i) => {
    const values = row.values.map((v) => String(v?.result ?? v ?? '').trim());
    if (!head && values[1] === 'المنتج') { head = i; values.forEach((v, c) => { if (v && !(v in col)) col[v] = c; }); return; }
    if (head && values[1]) { rowOf[values[1]] = i; last = i; }
  });
  for (const p of MENU) {
    const row = ws.getRow(rowOf[p.name] || (last += 1));
    if (!rowOf[p.name]) { row.getCell(col['المنتج']).value = p.name; row.getCell(col['القسم']).value = p.category; }
    row.getCell(col['سعر البيع']).value = p.price;
  }
  const names = new Set(MENU.map((p) => p.name));
  for (const [name, i] of Object.entries(rowOf)) if (!names.has(name)) ws.getRow(i).getCell(col['سعر البيع']).value = 0;
  await wb.xlsx.writeFile(file);
}

if (require.main === module) {
  const target = process.argv[2];
  if (target === '--seed') updateSeed().then(() => console.log('اتحدّث ملف البداية'));
  else if (!target || !require('fs').existsSync(target)) { console.error('اكتب مكان ملف jireh.db'); process.exit(1); } else {
    const r = updateMenu(new DatabaseSync(target));
    console.log(`اتغير سعرهم (${r.changed.length}):\n  ${r.changed.join('\n  ')}\nجداد (${r.added.length}):\n  ${r.added.join('\n  ')}\nمش في المنيو (${r.notInMenu.length}): ${r.notInMenu.map((p) => `${p.name}=${p.price}`).join('، ')}`);
  }
}
module.exports = { MENU, updateMenu };
