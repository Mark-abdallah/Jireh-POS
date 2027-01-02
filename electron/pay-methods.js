// طرق الدفع: بتتضاف وتتسمى وتتقفل من الإعدادات. الكاش ثابت علشان الدرج بيتحسب بيه
const CASH = 'كاش';
const START = [{ name: CASH, nameEn: 'Cash' }, { name: 'فيزا', nameEn: 'Visa' }, { name: 'إنستاباي', nameEn: 'InstaPay' }, { name: 'فودافون كاش', nameEn: 'Vodafone Cash' }];
const RESERVED = ['آجل', CASH];
const flat = (v) => String(v ?? '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase();

module.exports = ({ db, all, get, run, log, fail, tx }) => {
  function list() {
    let saved = null;
    try { saved = JSON.parse(get("SELECT value FROM settings WHERE key='payMethods'")?.value || 'null'); } catch { saved = null; }
    const rows = Array.isArray(saved) && saved.length ? saved : START;
    return rows.map((m) => ({ name: m.name, nameEn: m.nameEn || '', active: m.active !== false }));
  }
  // كل جدول فيه خانة method (والتحويل فيه كمان to_method): علشان تغيير الاسم يمشي على القديم كله، والمستخدمة متتمسحش
  const tables = () => all("SELECT name FROM sqlite_master WHERE type='table'").flatMap((t) => all(`PRAGMA table_info(${t.name})`).filter((c) => ['method', 'to_method'].includes(c.name)).map((c) => [t.name, c.name]));
  const used = (name) => tables().some(([t, c]) => get(`SELECT 1 FROM ${t} WHERE ${c}=? LIMIT 1`, name));
  // نفس القايمة بتتشارك مع باقي البرنامج، فبتتحدث مكانها. المقفولة مش فيها
  const METHODS = [];
  const refresh = () => METHODS.splice(0, METHODS.length, ...list().filter((m) => m.active).map((m) => m.name));
  refresh();
  // للتقارير: الشغالة، ومعاها أي مقفولة ليها فلوس في الفترة
  const within = (rows) => [...METHODS, ...list().filter((m) => !m.active && rows.some((r) => r.method === m.name)).map((m) => m.name)];

  // rows: [{ was, name, nameEn, active }] بالترتيب. was = الاسم الحالي، وفاضي للجديدة. اللي مش موجودة بتتمسح
  const save = ({ rows = [] }) => tx(db, () => {
    const old = list();
    if (!Array.isArray(rows) || rows.length > 15) fail('طرق الدفع 15 بالكتير');
    const seen = new Set();
    const next = rows.map((r) => {
      const name = String(r.name || '').replace(/\s+/g, ' ').trim();
      if (!name) fail('اكتب اسم كل طريقة دفع');
      if (name.length > 30) fail('اسم طريقة الدفع 30 حرف بالكتير');
      const was = r.was ? (old.find((m) => m.name === r.was) || fail('طرق الدفع اتغيرت من جهاز تاني — حدّث الصفحة')).name : null;
      if (was === CASH ? name !== CASH || r.active === false : RESERVED.some((x) => flat(x) === flat(name))) fail(was === CASH ? 'الكاش أساسي: مبيتقفلش واسمه مبيتغيرش' : `«${name}» اسم محجوز للبرنامج`);
      if (seen.has(flat(name))) fail(`طريقة الدفع ${name} مكررة`);
      seen.add(flat(name));
      return { was, name, nameEn: String(r.nameEn || '').trim().slice(0, 30), active: r.active !== false };
    });
    if (!next.some((r) => r.was === CASH)) fail('الكاش أساسي ومينفعش يتشال');
    const gone = old.filter((m) => !next.some((r) => r.was === m.name));
    for (const m of gone) if (used(m.name)) fail(`${m.name} متسجل بيها فلوس قبل كده — اقفلها بدل ما تمسحها`);
    for (const r of next) if (!r.was && used(r.name)) fail(`«${r.name}» اسم متسجل بيه فلوس قبل كده — اختار اسم تاني`);
    // على مرحلتين علشان لو اتنين بدلوا أسمائهم مع بعض
    const renamed = next.filter((r) => r.was && r.was !== r.name);
    for (const [t, c] of renamed.length ? tables() : []) {
      renamed.forEach((r, i) => run(`UPDATE ${t} SET ${c}=? WHERE ${c}=?`, `~${i}~`, r.was));
      renamed.forEach((r, i) => run(`UPDATE ${t} SET ${c}=? WHERE ${c}=?`, r.name, `~${i}~`));
    }
    run("INSERT INTO settings VALUES ('payMethods',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(next.map(({ was, ...m }) => m)));
    refresh();
    const said = [
      ...next.filter((r) => !r.was).map((r) => `جديدة: ${r.name}`), ...renamed.map((r) => `${r.was} ← ${r.name}`), ...gone.map((m) => `اتمسحت: ${m.name}`),
      ...next.filter((r) => r.was && old.find((m) => m.name === r.was).active !== r.active).map((r) => `${r.active ? 'اتفتحت' : 'اتقفلت'}: ${r.name}`),
    ];
    log('طرق الدفع', said.join('، ') || 'تعديل الترتيب أو الاسم الإنجليزي');
  });
  return { METHODS, within, english: () => Object.fromEntries(list().filter((m) => m.nameEn).map((m) => [m.name, m.nameEn])),
    handlers: { payMethods: ['accountant', () => list().map((m) => ({ ...m, used: used(m.name), fixed: m.name === CASH }))], savePayMethods: ['accountant', (a) => { save(a); }] } };
};
