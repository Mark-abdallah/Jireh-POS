// بيعمل seed/template.xlsx: نفس شكل شيت المنيو بس من غير بيانات Jireh، علشان المحلات الجديدة تملاه
// التشغيل: node tools/make-template.js
const path = require('node:path');
const ExcelJS = require('exceljs');

// كل صفحة وأول عنوان فيها. بنود المصروفات بتفضل لأنها عامة لأي محل
const SHEETS = { 'المنتجات': 'المنتج', 'الخامات': 'اسم الخامة', 'الوصفات': 'المنتج', 'الأصول الثابتة': 'الأصل', 'التحضيرات': 'الصنف المحضّر' };

(async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(__dirname, '..', 'seed', 'data.xlsx'));
  for (const [name, first] of Object.entries(SHEETS)) {
    const ws = wb.getWorksheet(name);
    if (!ws) continue;
    let header = 0;
    ws.eachRow((row, n) => { if (!header && String(row.getCell(1).text).trim() === first) header = n; });
    if (!header) throw new Error(`no header in ${name}`);
    // مسح القيم بس (spliceRows في exceljs مبيتحفظش مع الشيت ده)
    ws.eachRow((row, n) => { if (n > header) row.eachCell({ includeEmpty: true }, (cell) => { cell.value = null; }); });
    console.log(name, 'header row', header);
  }
  await wb.xlsx.writeFile(path.join(__dirname, '..', 'seed', 'template.xlsx'));
})();
