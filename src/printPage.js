// طباعة أي صفحة A4: بنقرا اللي ظاهر في الصفحة (الأرقام والجداول) ونطلعه تقرير منظم
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// نص الخلية: القيمة المكتوبة في الخانات، والاختيار في القوايم، من غير الزراير
function cellText(cell) {
  const copy = cell.cloneNode(true);
  cell.querySelectorAll('input, select, textarea').forEach((el, i) => {
    const twin = copy.querySelectorAll('input, select, textarea')[i];
    let v = '';
    if (el.type === 'checkbox') v = el.checked ? '✔' : '';
    else if (el.tagName === 'SELECT') v = el.selectedOptions[0]?.text || '';
    else v = el.value;
    twin.replaceWith(document.createTextNode(v));
  });
  copy.querySelectorAll('button, .eye, img, svg').forEach((el) => el.remove());
  return clean(copy.textContent);
}

const isNum = (v) => /^-?[\d,]+(\.\d+)?%?( ج)?$/.test(v);

function tableOf(table) {
  const head = [...table.querySelectorAll('thead th')].map(cellText);
  const body = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map(cellText));
  const width = Math.max(head.length, ...body.map((r) => r.length), 0);
  if (!body.length || !width) return null;
  // عمود فاضي بالكامل (زراير بس) بيتشال
  const keep = Array.from({ length: width }, (_, j) => !!head[j] || body.some((r) => r[j]));
  const headers = (head.length ? head : Array(width).fill('')).map((h, j) => h || (j === 0 ? '' : '—')).filter((_, j) => keep[j]);
  const rows = body.map((r) => Array.from({ length: width }, (_, j) => r[j] ?? '').filter((_, j) => keep[j]));
  const nums = headers.map((_, j) => j).filter((j) => rows.filter((r) => r[j]).length && rows.filter((r) => r[j]).every((r) => isNum(r[j])));
  const totalsRow = table.querySelector('tfoot tr');
  const totals = totalsRow ? [...totalsRow.children].map(cellText).filter((_, j) => keep[j]) : undefined;
  return { headers, rows, nums, totals };
}

// عنوان الجدول: أقرب عنوان قبله في نفس الكارت
function titleOf(el, fallback) {
  const card = el.closest('.card, .modal') || el.parentElement;
  const heads = [...card.querySelectorAll('h2, h3')].filter((h) => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  return clean(heads.at(-1)?.textContent) || fallback;
}

export function pageDoc(root, title) {
  // لو في نافذة مفتوحة بنطبع اللي فوق خالص
  const scope = [...document.querySelectorAll('.overlay .modal')].at(-1) || root;
  const kpis = [...scope.querySelectorAll('.stat, .kpi')].map((k) => [clean(k.querySelector('small')?.textContent), clean(k.querySelector('b')?.textContent)]).filter(([l, v]) => l && v);
  const tables = [];
  scope.querySelectorAll('table').forEach((t, i) => {
    if (!t.offsetParent) return;
    const data = tableOf(t);
    if (data) tables.push({ title: titleOf(t, i ? `${title.split(' — ').at(-1)} (${i + 1})` : title.split(' — ').at(-1)), ...data });
  });
  // سطور الإجمالي والملاحظات اللي برّه الجداول
  const notes = [...scope.querySelectorAll('.total, .warn-line, .notice, .row > b')].map((e) => clean(e.textContent)).filter(Boolean);
  if (notes.length) tables.unshift({ title: 'ملخص', headers: ['البيان'], rows: [...new Set(notes)].map((n) => [n]), nums: [] });
  return { title, range: new Date().toLocaleString('ar-EG-u-nu-latn'), kpis, tables };
}
