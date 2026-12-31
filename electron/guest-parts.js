// مكونات كل صنف زي ما الزبون يشوفها في المنيو: أسماء بس، من غير كميات ولا تكلفة
// guest_show فاضي = تلقائي: الأكواب والتغليف مستخبية، والباقي ظاهر
const PACKING = /^(كوب|أكواب|اكواب|شاليمو|غطا|مناديل|كيس|أكياس|طبق|شوكة|معلقة|علبة|ستيكر|حامل)/;
const flat = (v) => String(v ?? '').replace(/[أإآ]/g, 'ا').replace(/\s+/g, ' ').trim();

module.exports = ({ db, all, get, run, log, fail, tx, names, BASE_MILK }) => {
  const on = () => (get("SELECT value FROM settings WHERE key='guestIngredients'")?.value ?? '1') === '1';
  const list = () => {
    const en = names();
    return all('SELECT id, name, guest_show, guest_name, guest_name_en, sweetener_dose, (SELECT COUNT(DISTINCT product_id) FROM recipes WHERE ingredient_id=ingredients.id) AS used FROM ingredients ORDER BY name')
      .map((i) => ({ id: i.id, name: i.name, used: i.used, show: i.guest_show === null ? !PACKING.test(i.name) : !!i.guest_show, guestName: i.guest_name || '', guestNameEn: i.guest_name_en || '', autoEn: en[i.name] || '' }));
  };

  // parts: الأسماء بالرقم، وof: أرقام مكونات كل منتج بترتيب وصفته
  // staff: للكاشير — باسم الخامة الأصلي، وبتظهر حتى لو مقفولة عند الزبون
  const forGuest = (products, staff = false) => {
    if (!staff && !on()) return { parts: {}, of: () => [], milkBase: null };
    const shown = new Map(list().filter((i) => i.show).map((i) => [i.id, { name: (!staff && i.guestName) || i.name, nameEn: i.guestNameEn || i.autoEn }]));
    const lines = new Map();
    for (const r of all('SELECT product_id, ingredient_id FROM recipes ORDER BY rowid')) if (shown.has(r.ingredient_id)) lines.set(r.product_id, [...new Set([...(lines.get(r.product_id) || []), r.ingredient_id])]);
    // «بان كيك: بان كيك» مش معلومة
    if (!staff) for (const p of products) { const ids = lines.get(p.id); if (ids?.length === 1 && flat(shown.get(ids[0]).name) === flat(p.name)) lines.delete(p.id); }
    return { parts: Object.fromEntries(shown), of: (id) => lines.get(id) || [], milkBase: get('SELECT id FROM ingredients WHERE name=?', BASE_MILK)?.id ?? null };
  };

  return {
    forGuest,
    handlers: {
      guestParts: ['accountant', () => ({ on: on(), rows: list().filter((i) => i.used) })],
      saveGuestParts: ['accountant', ({ on: active, rows = [] }) => tx(db, () => {
        run("INSERT INTO settings VALUES ('guestIngredients',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", active ? '1' : '0');
        for (const r of rows) {
          get('SELECT 1 FROM ingredients WHERE id=?', Number(r.id)) || fail('الخامة مش موجودة');
          run('UPDATE ingredients SET guest_show=?, guest_name=?, guest_name_en=? WHERE id=?', r.show ? 1 : 0, String(r.guestName || '').trim().slice(0, 60), String(r.guestNameEn || '').trim().slice(0, 60), Number(r.id));
        }
        log('المكونات في منيو الزبون', `${active ? 'ظاهرة' : 'مخفية'}${rows.length ? `، اتعدل ${rows.length} مكوّن` : ''}`);
      })],
    },
  };
};
