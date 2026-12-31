// الموبايل: كل صف في الجدول بيبقى كارت، وكل خانة جنبها اسم عمودها. الشكل نفسه في phone.css، والديسكتوب مبيتلمسش
export const PHONE = '(max-width: 700px)';

// الجدول اللي أعمدته ناس أو درجات (زي الصلاحيات والتحلية) بيفضل جدول وبيتسحب بالعرض
const isGrid = (table) => !!table.querySelector('thead input, thead select, thead button, th[colspan]') || table.classList.contains('perms');

function label(table) {
  const heads = [...(table.tHead?.rows[table.tHead.rows.length - 1]?.cells || [])];
  const kind = !heads.length ? 'plain' : isGrid(table) ? 'grid' : 'cards';
  if (table.dataset.phone !== kind) table.dataset.phone = kind;
  if (kind !== 'cards') return;
  const names = heads.map((th) => th.textContent.trim());
  for (const row of table.rows) {
    if (row.parentNode === table.tHead) continue;
    [...row.cells].forEach((cell, i) => {
      const name = cell.colSpan > 1 ? '' : names[i] || '';
      if (cell.dataset.label !== name) cell.dataset.label = name;
      cell.toggleAttribute('data-long', name.length > 16);
    });
  }
}

export function phoneTables() {
  document.documentElement.dataset.app = '1';
  const phone = window.matchMedia(PHONE);
  const all = () => { if (phone.matches) document.querySelectorAll('table').forEach(label); };
  const waiting = new Set();
  new MutationObserver((changes) => {
    if (!phone.matches) return;
    if (!waiting.size) requestAnimationFrame(() => { const list = [...waiting]; waiting.clear(); list.forEach((t) => { if (t.isConnected) label(t); }); });
    for (const { target } of changes) {
      const el = target.nodeType === 1 ? target : target.parentElement;
      const table = el?.closest('table');
      if (table) waiting.add(table);
      else el?.querySelectorAll('table').forEach((t) => waiting.add(t));
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  // addListener: الآيفون القديم معندوش addEventListener هنا
  if (phone.addEventListener) phone.addEventListener('change', all); else phone.addListener(all);
  all();
}
