// درجات التحلية (سادة، مظبوط، زيادة…): كمية كل نوع تحلية في كل درجة
// كمية الدرجة الأساسية (مظبوط) هي sweetener_dose بتاعة الخامة نفسها
const plain = (v) => String(v ?? '').replace(/[أإآ]/g, 'ا');
// بيتاكل مش بيتشرب، أو مياه: مفيش اختيار تحلية غير لو حد فتحه بنفسه
const EATEN = /حلويات|الحلو|سينابون|وافل|كيك|دونات|كرواسون|كوكيز|اضافات|مخبوزات|ماكولات|ساندوتش|فطار|سناك/;
const NEVER = /افوجاتو|مياه/;
const FIRST = 'سكر بني';

module.exports = ({ db, all, get, run, log, fail, tx }) => {
  // products.sweet_choice: 0 مقفول بإيد حد، 2 مفتوح بإيد حد، 1 تلقائي = كل اللي بيتشرب
  function chooser() {
    const food = new Set(all('SELECT id FROM pack_groups WHERE cups=0').map((g) => g.id));
    const extra = new Set(all('SELECT product_id FROM addons').map((a) => a.product_id));
    return (p) => p.sweet_choice === 2 || (p.sweet_choice !== 0 && !extra.has(p.id) && !food.has(p.pack_group) && !EATEN.test(plain(p.category)) && !NEVER.test(plain(p.name)));
  }
  // المشروب اللي وصفته مفيهاش تحلية: بينزل زي وصفته، ولو العميل اختار درجة بتتزود عليه. added بتفرقه عن تحلية الوصفة
  const added = () => { const s = get(`SELECT * FROM ingredients WHERE sweetener_dose > 0 ORDER BY name='${FIRST}' DESC, id`); return s ? { ...s, qty: s.sweetener_dose, added: true } : null; };
  const round = (n) => Math.round(n * 1e6) / 1e6;
  const levels = () => all('SELECT id, name, name_en AS nameEn, ratio, base FROM sweet_levels ORDER BY sort, id');
  const typesOf = () => all('SELECT id, name, unit, sweetener_dose AS dose FROM ingredients WHERE sweetener_dose > 0 ORDER BY name');
  const amount = (level, type) => (level.base ? type.dose : get('SELECT qty FROM sweet_level_qty WHERE level_id=? AND ingredient_id=?', level.id, type.id)?.qty ?? round(type.dose * level.ratio));

  // للبيع ومنيو الزبون: من غير كميات. none = الدرجة دي من غير تحلية خالص
  const options = () => { const types = typesOf(); return levels().map((l) => ({ id: l.id, name: l.name, nameEn: l.nameEn, base: !!l.base, none: types.every((t) => !amount(l, t)) })); };
  // الدرجة على صنف: فاضية لو الصنف ملوش اختيار تحلية
  const pick = (id) => (id ? options().find((l) => l.id === Number(id)) || fail('درجة التحلية مش موجودة — حدّث الصفحة') : null);

  // الكمية زي الجدول. والمنتج اللي وصفته فيها أكتر من كمية «مظبوط» (عصير فيه 70 جرام عسل) بيزيد بنفس نسبته
  const qtyFor = (line, type, levelId) => {
    const level = levels().find((l) => l.id === levelId);
    if (!level) return (line.qty / line.sweetener_dose) * type.sweetener_dose;
    return round(Math.max(1, line.qty / line.sweetener_dose) * amount(level, { id: type.id, dose: type.sweetener_dose }));
  };

  return {
    options, pick, qtyFor, chooser, added,
    handlers: {
      sweetness: ['accountant', () => {
        const types = typesOf();
        const chooses = chooser();
        return { types: types.map(({ id, name, unit }) => ({ id, name, unit })),
          levels: levels().map((l) => ({ ...l, base: !!l.base, qty: Object.fromEntries(types.map((t) => [t.id, amount(l, t)])) })),
          ingredients: all('SELECT id, name, unit FROM ingredients WHERE gone=0 ORDER BY name'),
          products: all('SELECT id, name, category, sweet_choice, pack_group FROM products WHERE id NOT IN (SELECT product_id FROM addons) ORDER BY ' + require('./menu').MENU_ORDER)
            .map((p) => ({ id: p.id, name: p.name, category: p.category, choice: chooses(p) })) };
      }],
      // levels بترتيب ظهورهم، وqty فيها كمية كل نوع. types: أرقام الخامات. choice: { رقم المنتج: 0 أو 1 }
      saveSweetness: ['accountant', ({ levels: rows = [], types = [], choice = {} }) => tx(db, () => {
        const old = levels();
        const base = old.find((l) => l.base);
        const mine = rows.find((l) => Number(l.id) === base.id) || fail(`درجة ${base.name} أساسية ومينفعش تتمسح`);
        const ids = [...new Set(types.map(Number))];
        const seen = new Set();
        for (const l of rows) {
          const name = String(l.name || '').trim();
          if (!name) fail('اكتب اسم كل درجة تحلية');
          if (seen.has(name)) fail(`درجة ${name} مكررة`);
          seen.add(name);
        }
        run('UPDATE ingredients SET sweetener_dose=0 WHERE sweetener_dose<>0');
        const notes = [];
        for (const id of ids) {
          const i = get('SELECT name, unit FROM ingredients WHERE id=?', id) || fail('الخامة مش موجودة');
          const dose = Number(mine.qty?.[id]);
          if (!(dose > 0 && dose <= 100000)) fail(`اكتب كمية ${i.name} في درجة ${mine.name} برقم أكبر من صفر`);
          run('UPDATE ingredients SET sweetener_dose=? WHERE id=?', dose, id);
          notes.push(`${i.name} ${dose} ${i.unit || ''}`.trim());
        }
        for (const l of old) if (!rows.some((r) => Number(r.id) === l.id)) run('DELETE FROM sweet_levels WHERE id=?', l.id);
        run('DELETE FROM sweet_level_qty');
        rows.forEach((l, n) => {
          const name = String(l.name).trim().slice(0, 40);
          const nameEn = String(l.nameEn || '').trim().slice(0, 40);
          let id = Number(l.id) || 0;
          if (old.some((x) => x.id === id)) run('UPDATE sweet_levels SET name=?, name_en=?, sort=? WHERE id=?', name, nameEn, n + 1, id);
          else id = Number(run('INSERT INTO sweet_levels (name, name_en, sort) VALUES (?,?,?)', name, nameEn, n + 1).lastInsertRowid);
          if (id === base.id) return;
          for (const t of ids) {
            const v = l.qty?.[t];
            if (v === undefined || v === null || v === '') continue; // بتتحسب بنسبة الدرجة
            const q = Number(v);
            if (!(q >= 0 && q <= 100000)) fail(`راجع كميات درجة ${name}`);
            run('INSERT INTO sweet_level_qty VALUES (?,?,?)', id, t, q);
          }
        });
        for (const [id, on] of Object.entries(choice)) run('UPDATE products SET sweet_choice=? WHERE id=?', on ? 2 : 0, Number(id));
        log('التحلية ودرجاتها', `${[...seen].join('، ')} — ${mine.name}: ${notes.join('، ')}`.slice(0, 400));
      })],
    },
  };
};
