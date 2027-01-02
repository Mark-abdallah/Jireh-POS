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

  // للبيع ومنيو العميل: من غير كميات. none = الدرجة دي من غير تحلية خالص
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

  // تحلية الوصفة نفسها (product_sweets): الأنواع والدرجات اللي متفتحة فيها، وكمية كل نوع في كل درجة.
  // المنتج اللي ملوش سطور هنا بيمشي على الجداول العامة
  const OWN = `SELECT s.product_id, s.ingredient_id, s.level_id, s.qty, l.name, l.name_en, l.base, l.kind FROM product_sweets s
    JOIN sweet_levels l ON l.id=s.level_id JOIN ingredients i ON i.id=s.ingredient_id WHERE i.sweetener_dose > 0`;
  const OWN_ORDER = `ORDER BY i.name='${FIRST}' DESC, i.name, l.sort, l.id`;
  function build(rows) {
    if (!rows.length) return null;
    const qty = new Map(rows.map((r) => [`${r.ingredient_id}-${r.level_id}`, r.qty]));
    const types = [...new Set(rows.map((r) => r.ingredient_id))];
    const list = [...new Map(rows.map((r) => [r.level_id, r])).values()]
      .map((l) => ({ id: l.level_id, name: l.name, nameEn: l.name_en, base: !!l.base, kind: l.kind, none: types.every((t) => !qty.get(`${t}-${l.level_id}`)) }));
    const first = (lineId) => (types.includes(lineId) ? lineId : types[0]); // النوع اللي بيبدأ بيه: بتاع الوصفة لو متفتح
    const ref = list.find((l) => l.base && !l.none) || list.filter((l) => !l.none).at(-1); // الدرجة اللي فرق السعر بيتحسب عليها
    return { types, levels: list, first, qty: (type, level) => qty.get(`${type}-${level}`), worth: (type) => (ref ? qty.get(`${type}-${ref.id}`) || 0 : 0),
      pick: (id) => {
        const mine = list.find((l) => l.id === Number(id));
        if (mine) return mine;
        const other = options().find((l) => l.id === Number(id)) || fail('درجة التحلية مش موجودة — حدّث الصفحة');
        return list.find((l) => l.name === other.name) || (other.none && list.find((l) => l.none)) || list.find((l) => l.base) || list[0];
      } };
  }
  const own = (productId) => build(all(`${OWN} AND s.product_id=? ${OWN_ORDER}`, productId));
  const ownAll = () => {
    const by = new Map();
    for (const r of all(`${OWN} ${OWN_ORDER}`)) by.set(r.product_id, [...(by.get(r.product_id) || []), r]);
    return new Map([...by].map(([id, rows]) => [id, build(rows)]));
  };
  // الكمية اللي المطبخ يحطها: من الوصفة، ولو ملهاش فمن الجدول العام
  const amountFor = (productId, line, type, levelId) => (levelId ? get('SELECT qty FROM product_sweets WHERE product_id=? AND ingredient_id=? AND level_id=?', productId, type.id, levelId)?.qty : undefined) ?? qtyFor(line, type, levelId);
  const lineIn = (productId) => get(`SELECT r.qty AS line_qty, i.* FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=? AND i.sweetener_dose > 0 ORDER BY i.name='${FIRST}' DESC, r.rowid`, productId);

  // شيل نوع أو درجة من الوصفات اللي فاتحاها. الوصفة اللي مفضلش فيها حاجة مفتوحة تحليتها بتتقفل
  function drop(where, ...args) {
    const hit = all(`SELECT DISTINCT product_id AS id FROM product_sweets WHERE ${where}`, ...args);
    run(`DELETE FROM product_sweets WHERE ${where}`, ...args);
    for (const { id } of hit) if (!get('SELECT 1 FROM product_sweets WHERE product_id=?', id)) run('UPDATE products SET sweet_choice=0 WHERE id=?', id);
  }
  // types: الأنواع المفتوحة، وlevels: الدرجات اللي بتظهر، وqty: { النوع: { الدرجة: الكمية } }. من غير أنواع = التحلية مقفولة ومبتظهرش للعميل
  function save(productId, { kind, types = [], levels: shown = [], qty = {} }) {
    const set = kind ? TURKISH : '';
    run('DELETE FROM product_sweets WHERE product_id=?', productId);
    if (!types.length) { run('UPDATE products SET sweet_choice=0, sweet_kind=? WHERE id=?', set, productId); return; }
    const picked = levels().filter((l) => l.kind === set && shown.map(Number).includes(l.id));
    if (!picked.length) fail('اختار درجة تحلية واحدة على الأقل، أو اقفل أنواع التحلية كلها');
    const known = typesOf();
    for (const id of new Set(types.map(Number))) {
      const type = known.find((t) => t.id === id) || fail('نوع التحلية مش موجود — حدّث الصفحة');
      for (const l of picked) {
        const v = qty[id]?.[l.id];
        const q = Number(v);
        if (v === '' || v === null || v === undefined || !(q >= 0 && q <= 100000)) fail(`اكتب كمية ${type.name} في درجة ${l.name} (0 لو من غير)`);
        run('INSERT INTO product_sweets VALUES (?,?,?,?)', productId, id, l.id, q);
      }
    }
    run('UPDATE products SET sweet_choice=2, sweet_kind=? WHERE id=?', set, productId);
  }
  // حجم جديد من منتج: نفس الدرجات، والكميات بنسبة الحجم
  const copy = (from, to, factor) => run('INSERT INTO product_sweets SELECT ?, ingredient_id, level_id, ROUND(qty*?, 4) FROM product_sweets WHERE product_id=?', to, factor, from);

  return {
    save, copy, drop, own, ownAll, amountFor,
    options, pick, qtyFor, chooser, added, kinds, hiddenIn,
    handlers: {
      // قسم التحلية جوه الوصفة. الوصفة اللي لسه متحددتش بتفتح بكمياتها الحالية من الجداول العامة. من غير productId = وصفة جديدة ومقفولة
      recipeSweet: ['accountant', ({ productId } = {}) => {
        const p = productId ? get('SELECT * FROM products WHERE id=?', Number(productId)) || fail('المنتج مش موجود') : null;
        const kind = p ? kinds()(p) : '';
        const mine = p && own(p.id);
        const types = typesOf();
        const inside = p && lineIn(p.id);
        const line = inside ? { qty: inside.line_qty, sweetener_dose: inside.sweetener_dose } : { qty: 1, sweetener_dose: 1 };
        const all_ = levels();
        const open = p ? chooser()(p) : false;
        const hidden = hiddenIn(kind);
        const short = (n) => Math.round(n * 100) / 100;
        return {
          kind, line: inside ? { name: inside.name, qty: inside.line_qty, unit: inside.unit } : null,
          types: types.map(({ id, name, unit }) => ({ id, name, unit })),
          all: all_.map(({ id, name, kind: k }) => ({ id, name, kind: k })),
          on: !open ? [] : mine ? mine.types : types.filter((t) => !hidden.has(t.id) || t.id === inside?.id).map((t) => t.id),
          levels: all_.filter((l) => (mine && l.kind === kind ? mine.levels.some((m) => m.id === l.id) : true)).map((l) => l.id),
          qty: Object.fromEntries(types.map((t) => [t.id, Object.fromEntries(all_.map((l) => [l.id, short(mine?.qty(t.id, l.id) ?? qtyFor(line, { id: t.id, sweetener_dose: t.dose }, l.id))]))])),
        };
      }],
      sweetness: ['accountant', () => {
        const types = typesOf();
        const chooses = chooser();
        const kindOf = kinds();
        const mine = ownAll();
        const table = (kind) => levels().filter((l) => l.kind === kind).map((l) => ({ ...l, base: !!l.base, qty: Object.fromEntries(types.map((t) => [t.id, amount(l, t)])) }));
        return { types: types.map(({ id, name, unit }) => ({ id, name, unit })),
          levels: table(''), turkish: table(TURKISH), hidden: [...hiddenIn('')], turkishHidden: [...hiddenIn(TURKISH)],
          ingredients: all('SELECT id, name, unit FROM ingredients WHERE gone=0 ORDER BY name'),
          products: all('SELECT id, name, category, sweet_choice, sweet_kind, pack_group FROM products WHERE id NOT IN (SELECT product_id FROM addons) ORDER BY ' + require('./menu').MENU_ORDER)
            .map((p) => ({ id: p.id, name: p.name, category: p.category, choice: chooses(p), turkish: kindOf(p) === TURKISH, own: mine.has(p.id) })) };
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
            if (!list.some((r) => Number(r.id) === l.id)) { drop('level_id=?', l.id); run('DELETE FROM sweet_levels WHERE id=?', l.id); }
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
        drop('ingredient_id NOT IN (SELECT id FROM ingredients WHERE sweetener_dose > 0)');
        for (const [kind, list] of [['', hidden], [TURKISH, turkishHidden]]) {
          if (!list) continue;
          run('DELETE FROM sweet_hidden WHERE kind=?', kind);
          for (const id of new Set(list.map(Number))) if (ids.includes(id)) run('INSERT INTO sweet_hidden VALUES (?,?)', kind, id);
        }
        for (const [id, on] of Object.entries(choice)) run('UPDATE products SET sweet_choice=? WHERE id=?', on ? 2 : 0, Number(id));
        for (const [id, on] of Object.entries(moved)) run('UPDATE products SET sweet_kind=? WHERE id=? AND id NOT IN (SELECT product_id FROM product_sweets)', on ? TURKISH : '', Number(id));
        log('التحلية ودرجاتها', `${rows.map((l) => l.name).join('، ')}${turkish ? ` — التركي: ${turkish.map((l) => l.name).join('، ')}` : ''} — ${mine.name}: ${notes.join('، ')}`.slice(0, 400));
      })],
    },
  };
};
