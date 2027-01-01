// درجات التحلية (سادة، مظبوط، زيادة…): كمية كل نوع تحلية في كل درجة
// كمية الدرجة الأساسية (مظبوط) هي sweetener_dose بتاعة الخامة نفسها
// نظامين: القهوة التركي (kind='turkish') وباقي المشروبات (kind=''). base: 1 أساسية باقي المشروبات، 2 اللي التركي بيبدأ بيها
const TURKISH = 'turkish';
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
  // products.sweet_kind فاضي = تلقائي: اسمه تركي، أو بنّه تركي ومن غير لبن (الدبل). الفرنساوي بلبن فمش منهم
  function kinds() {
    const auto = new Set(all(`SELECT r.product_id AS id FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id GROUP BY r.product_id
      HAVING SUM(i.name LIKE 'بن تركي%') > 0 AND SUM(i.name LIKE 'لبن%') = 0`).map((p) => p.id));
    return (p) => (p.sweet_kind ?? (/تركي/.test(p.name) || auto.has(p.id) ? TURKISH : '') ? TURKISH : '');
  }
  const hiddenIn = (kind) => new Set(all('SELECT ingredient_id AS id FROM sweet_hidden WHERE kind=?', kind).map((h) => h.id));
  // المشروب اللي وصفته مفيهاش تحلية: بينزل زي وصفته، ولو العميل اختار درجة بتتزود عليه. added بتفرقه عن تحلية الوصفة
  const added = () => { const s = get(`SELECT * FROM ingredients WHERE sweetener_dose > 0 ORDER BY name='${FIRST}' DESC, id`); return s ? { ...s, qty: s.sweetener_dose, added: true } : null; };
  const round = (n) => Math.round(n * 1e6) / 1e6;
  const levels = () => all('SELECT id, name, name_en AS nameEn, ratio, base, kind FROM sweet_levels ORDER BY sort, id');
  const typesOf = () => all('SELECT id, name, unit, sweetener_dose AS dose FROM ingredients WHERE sweetener_dose > 0 ORDER BY name');
  const amount = (level, type) => (level.base === 1 ? type.dose : get('SELECT qty FROM sweet_level_qty WHERE level_id=? AND ingredient_id=?', level.id, type.id)?.qty ?? round(type.dose * level.ratio));

  // للبيع ومنيو الزبون: من غير كميات. none = الدرجة دي من غير تحلية خالص
  const options = () => { const types = typesOf(); return levels().map((l) => ({ id: l.id, name: l.name, nameEn: l.nameEn, base: !!l.base, kind: l.kind, none: types.every((t) => !amount(l, t)) })); };
  // الدرجة على صنف: فاضية لو الصنف ملوش اختيار تحلية
  // شاشة لسه متحدثتش بتبعت درجة النظام التاني: بناخد اللي بنفس الاسم، أو الأساسية
  const pick = (id, kind = '') => {
    if (!id) return null;
    const list = options();
    const level = list.find((l) => l.id === Number(id)) || fail('درجة التحلية مش موجودة — حدّث الصفحة');
    const own = list.filter((l) => l.kind === kind);
    return level.kind === kind ? level : own.find((l) => l.name === level.name) || own.find((l) => (level.none ? l.none : l.base));
  };

  // الكمية زي الجدول. والمنتج اللي وصفته فيها أكتر من كمية «مظبوط» (عصير فيه 70 جرام عسل) بيزيد بنفس نسبته
  const qtyFor = (line, type, levelId) => {
    const level = levels().find((l) => l.id === levelId);
    if (!level) return (line.qty / line.sweetener_dose) * type.sweetener_dose;
    return round(Math.max(1, line.qty / line.sweetener_dose) * amount(level, { id: type.id, dose: type.sweetener_dose }));
  };

  return {
    options, pick, qtyFor, chooser, added, kinds, hiddenIn,
    handlers: {
      sweetness: ['accountant', () => {
        const types = typesOf();
        const chooses = chooser();
        const kindOf = kinds();
        const table = (kind) => levels().filter((l) => l.kind === kind).map((l) => ({ ...l, base: !!l.base, qty: Object.fromEntries(types.map((t) => [t.id, amount(l, t)])) }));
        return { types: types.map(({ id, name, unit }) => ({ id, name, unit })),
          levels: table(''), turkish: table(TURKISH), hidden: [...hiddenIn('')], turkishHidden: [...hiddenIn(TURKISH)],
          ingredients: all('SELECT id, name, unit FROM ingredients WHERE gone=0 ORDER BY name'),
          products: all('SELECT id, name, category, sweet_choice, sweet_kind, pack_group FROM products WHERE id NOT IN (SELECT product_id FROM addons) ORDER BY ' + require('./menu').MENU_ORDER)
            .map((p) => ({ id: p.id, name: p.name, category: p.category, choice: chooses(p), turkish: kindOf(p) === TURKISH })) };
      }],
      // levels بترتيب ظهورهم، وqty فيها كمية كل نوع، وturkish زيها للقهوة التركي. types: أرقام الخامات
      // hidden وturkishHidden: أنواع مش بتظهر للعميل. choice: { رقم المنتج: 0 أو 1 }، وkinds: { رقم المنتج: تركي ولا لأ }
      saveSweetness: ['accountant', ({ levels: rows = [], turkish, types = [], hidden, turkishHidden, choice = {}, kinds: moved = {} }) => tx(db, () => {
        const ids = [...new Set(types.map(Number))];
        const check = (list, kind) => {
          const base = levels().find((l) => l.kind === kind && l.base);
          const mine = list.find((l) => Number(l.id) === base.id) || fail(`درجة ${base.name} أساسية ومينفعش تتمسح`);
          const seen = new Set();
          for (const l of list) {
            const name = String(l.name || '').trim();
            if (!name) fail('اكتب اسم كل درجة تحلية');
            if (seen.has(name)) fail(`درجة ${name} مكررة`);
            seen.add(name);
          }
          return mine;
        };
        const mine = check(rows, '');
        if (turkish) check(turkish, TURKISH);
        run('UPDATE ingredients SET sweetener_dose=0 WHERE sweetener_dose<>0');
        const notes = [];
        for (const id of ids) {
          const i = get('SELECT name, unit FROM ingredients WHERE id=? AND gone=0', id) || fail('الخامة مش موجودة');
          const dose = Number(mine.qty?.[id]);
          if (!(dose > 0 && dose <= 100000)) fail(`اكتب كمية ${i.name} في درجة ${mine.name} برقم أكبر من صفر`);
          run('UPDATE ingredients SET sweetener_dose=? WHERE id=?', dose, id);
          notes.push(`${i.name} ${dose} ${i.unit || ''}`.trim());
        }
        const store = (list, kind) => {
          const old = levels().filter((l) => l.kind === kind);
          for (const l of old) {
            run('DELETE FROM sweet_level_qty WHERE level_id=?', l.id);
            if (!list.some((r) => Number(r.id) === l.id)) run('DELETE FROM sweet_levels WHERE id=?', l.id);
          }
          list.forEach((l, n) => {
            const name = String(l.name).trim().slice(0, 40);
            const nameEn = String(l.nameEn || '').trim().slice(0, 40);
            let id = Number(l.id) || 0;
            const was = old.find((x) => x.id === id);
            if (was) run('UPDATE sweet_levels SET name=?, name_en=?, sort=? WHERE id=?', name, nameEn, n + 1, id);
            else id = Number(run('INSERT INTO sweet_levels (name, name_en, sort, kind) VALUES (?,?,?,?)', name, nameEn, n + 1, kind).lastInsertRowid);
            if (was?.base === 1) return;
            for (const t of ids) {
              const v = l.qty?.[t];
              if (v === undefined || v === null || v === '') continue; // بتتحسب بنسبة الدرجة
              const q = Number(v);
              if (!(q >= 0 && q <= 100000)) fail(`راجع كميات درجة ${name}`);
              run('INSERT INTO sweet_level_qty VALUES (?,?,?)', id, t, q);
            }
          });
        };
        store(rows, '');
        if (turkish) store(turkish, TURKISH);
        for (const [kind, list] of [['', hidden], [TURKISH, turkishHidden]]) {
          if (!list) continue;
          run('DELETE FROM sweet_hidden WHERE kind=?', kind);
          for (const id of new Set(list.map(Number))) if (ids.includes(id)) run('INSERT INTO sweet_hidden VALUES (?,?)', kind, id);
        }
        for (const [id, on] of Object.entries(choice)) run('UPDATE products SET sweet_choice=? WHERE id=?', on ? 2 : 0, Number(id));
        for (const [id, on] of Object.entries(moved)) run('UPDATE products SET sweet_kind=? WHERE id=?', on ? TURKISH : '', Number(id));
        log('التحلية ودرجاتها', `${rows.map((l) => l.name).join('، ')}${turkish ? ` — التركي: ${turkish.map((l) => l.name).join('، ')}` : ''} — ${mine.name}: ${notes.join('، ')}`.slice(0, 400));
      })],
    },
  };
};
