// أنواع اللبن. ingredients.milk: فاضي = تلقائي من الاسم، 2 = اللبن الأساسي في الوصفات، 1 = نوع بيتبدل بيه، 0 = مش من الاختيارات
const FIRST = 'لبن كامل الدسم';
const MILK_WHERE = "(milk > 0 OR (milk IS NULL AND name LIKE 'لبن %' AND name NOT LIKE '%مكثف%' AND name NOT LIKE '%بودر%'))";
const BASE_WHERE = `(milk = 2 OR (milk IS NULL AND name = '${FIRST}' AND NOT EXISTS (SELECT 1 FROM ingredients b WHERE b.milk = 2)))`;

// اللبن الجرام فيه زي المل تقريباً، والكيلو زي اللتر، فبيتبدلوا بنفس الكمية
const scale = (unit) => ({ جرام: 'مل', كيلو: 'لتر' })[unit] || unit;

module.exports = ({ db, all, get, run, log, fail, tx, names }) => {
  const base = () => get(`SELECT * FROM ingredients WHERE ${BASE_WHERE}`);
  // قبل تغيير اسم خامة: لو هي لبن بنثبّت إنها لبن، فالاسم الجديد ميبوظش الاختيار
  const pin = (id) => {
    const main = base();
    if (main?.id === id) run('UPDATE ingredients SET milk=2 WHERE id=?', id);
    else if (get(`SELECT 1 FROM ingredients WHERE id=? AND ${MILK_WHERE}`, id)) run('UPDATE ingredients SET milk=1 WHERE id=?', id);
  };
  return {
    base, pin,
    handlers: {
      milkTypes: ['accountant', () => {
        const en = names();
        const main = base();
        const kinds = all(`SELECT id FROM ingredients WHERE ${MILK_WHERE}`).map((m) => m.id);
        return { base: main?.id ?? null, types: main && !kinds.includes(main.id) ? [main.id, ...kinds] : kinds,
          products: all(`SELECT id, name, category, milk_choice FROM products WHERE id IN (SELECT r.product_id FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE ${BASE_WHERE}) ORDER BY ` + require('./menu').MENU_ORDER)
            .map((p) => ({ id: p.id, name: p.name, category: p.category, choice: p.milk_choice !== 0 })),
          ingredients: all('SELECT id, name, unit, unit_cost, milk_extra AS extra, (SELECT COUNT(DISTINCT product_id) FROM recipes WHERE ingredient_id=ingredients.id) AS used FROM ingredients WHERE gone=0 ORDER BY name').map((i) => ({ ...i, nameEn: en[i.name] || '' })) };
      }],
      // types: [{ id, nameEn, extra }]، وbase واحد منهم. extra: زيادة ثابتة على سعر المشروب، والفاضي = بتتحسب من فرق التكلفة
      // choice: { رقم المنتج: العميل يبدّل لبنه ولا لأ }
      saveMilkTypes: ['accountant', ({ base: main, types = [], choice = {} }) => tx(db, () => {
        const list = types.map((t) => ({ ...(get('SELECT id, name, unit FROM ingredients WHERE id=?', Number(t.id)) || fail('الخامة مش موجودة')), nameEn: String(t.nameEn || '').trim().slice(0, 60), extra: t.extra }));
        const first = list.find((i) => i.id === Number(main));
        if (list.length && !first) fail('اختار اللبن الأساسي اللي مكتوب في الوصفات');
        const other = list.find((i) => scale(i.unit) !== scale(first.unit));
        if (other) fail(`${other.name} وحدته ${other.unit} و${first.name} وحدته ${first.unit} — لازم نفس الوحدة علشان يتبدلوا بنفس الكمية`);
        const en = names();
        const picked = new Set(list.map((i) => i.id));
        for (const { id } of all(`SELECT id FROM ingredients WHERE ${MILK_WHERE} OR ${BASE_WHERE}`)) if (!picked.has(id)) run('UPDATE ingredients SET milk=0 WHERE id=?', id);
        for (const i of list) {
          run('UPDATE ingredients SET milk=? WHERE id=?', i.id === first.id ? 2 : 1, i.id);
          if (i.extra !== undefined) {
            const auto = i.extra === null || i.extra === '' || i.id === first.id;
            if (!auto && !(Number(i.extra) >= 0 && Number(i.extra) <= 100000)) fail(`راجع زيادة سعر ${i.name}`);
            run('UPDATE ingredients SET milk_extra=? WHERE id=?', auto ? null : Number(i.extra), i.id);
          }
          if (i.nameEn !== (en[i.name] || '')) run('UPDATE ingredients SET guest_name_en=? WHERE id=?', i.nameEn, i.id);
        }
        for (const [id, on] of Object.entries(choice)) run('UPDATE products SET milk_choice=? WHERE id=?', on ? 1 : 0, Number(id));
        log('أنواع اللبن', list.length ? `الأساسي ${first.name}، ومعاه: ${list.filter((i) => i !== first).map((i) => `${i.name}${i.extra === undefined || i.extra === null || i.extra === '' ? '' : ` +${Number(i.extra)}`}`).join('، ') || '—'}` : 'من غير اختيار لبن');
      })],
    },
  };
};
module.exports.MILK_WHERE = MILK_WHERE;
module.exports.BASE_WHERE = BASE_WHERE;
