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
  // لبن الوصفة نفسها (product_milks): الأنواع المفتوحة فيها وكمية كل نوع. الوصفة اللي ملهاش سطور بتمشي على الأنواع كلها بكمية الأساسي.
  // النوع المكتوب في المكونات كميته من هناك دايماً، فالرقم مكتوب في مكان واحد
  const MILKS = `SELECT id FROM ingredients WHERE ${MILK_WHERE}`;
  const OWN = `SELECT m.product_id, m.ingredient_id, m.qty FROM product_milks m JOIN products p ON p.id=m.product_id JOIN ingredients i ON i.id=m.ingredient_id WHERE p.milk_choice IS NOT 0 AND m.ingredient_id IN (${MILKS})`;
  const LINES = `SELECT r.product_id, r.ingredient_id AS id, r.qty FROM recipes r WHERE r.ingredient_id IN (${MILKS})`;
  const lineFrom = (rows, main) => rows.find((r) => r.id === main) || rows[0] || null;
  function build(rows, lines, main) {
    const line = lineFrom(lines, main);
    const types = rows.map((r) => r.ingredient_id);
    const first = [line?.id, main, types[0]].find((id) => types.includes(id)); // اللي المشروب بينزل بيه لو العميل مختارش
    return { types, first, line, qty: (id) => (id === line?.id ? line.qty : rows.find((r) => r.ingredient_id === id)?.qty) };
  }
  const own = (productId) => {
    const rows = all(`${OWN} AND m.product_id=? ORDER BY i.name`, productId);
    return rows.length ? build(rows, all(`${LINES} AND r.product_id=? ORDER BY r.rowid`, productId), base()?.id) : null;
  };
  const ownAll = () => {
    const main = base()?.id;
    const group = (list) => { const by = new Map(); for (const r of list) by.set(r.product_id, [...(by.get(r.product_id) || []), r]); return by; };
    const mine = group(all(`${OWN} ORDER BY i.name`));
    const lines = mine.size ? group(all(`${LINES} ORDER BY r.rowid`)) : new Map();
    return new Map([...mine].map(([id, rows]) => [id, build(rows, lines.get(id) || [], main)]));
  };
  // شيل نوع من الوصفات اللي فاتحاه. الوصفة اللي مفضلش فيها نوع مفتوح اختيارها بيتقفل
  function drop(where, ...args) {
    const hit = all(`SELECT DISTINCT product_id AS id FROM product_milks WHERE ${where}`, ...args);
    run(`DELETE FROM product_milks WHERE ${where}`, ...args);
    for (const { id } of hit) if (!get('SELECT 1 FROM product_milks WHERE product_id=?', id)) run('UPDATE products SET milk_choice=0 WHERE id=?', id);
  }
  // types: الأنواع المفتوحة، وqty: { النوع: الكمية }. من غير أنواع = العميل مبيختارش، والمشروب بلبن المكونات. بيتنده بعد حفظ المكونات
  function save(productId, { types = [], qty = {} }) {
    run('DELETE FROM product_milks WHERE product_id=?', productId);
    run('UPDATE products SET milk_choice=? WHERE id=?', types.length ? 1 : 0, productId);
    const line = lineFrom(all(`${LINES} AND r.product_id=? ORDER BY r.rowid`, productId), base()?.id);
    for (const id of new Set(types.map(Number))) {
      const m = get(`SELECT id, name FROM ingredients WHERE id=? AND ${MILK_WHERE}`, id) || fail('نوع اللبن مش موجود — حدّث الصفحة');
      const v = id === line?.id ? line.qty : qty[id] === undefined ? line?.qty : qty[id];
      if (!(Number(v) > 0 && Number(v) <= 100000)) fail(`اكتب كمية ${m.name} في الوصفة دي`);
      run('INSERT INTO product_milks VALUES (?,?,?)', productId, id, Number(v));
    }
  }
  const copy = (from, to, factor) => run('INSERT INTO product_milks SELECT ?, ingredient_id, ROUND(qty*?, 4) FROM product_milks WHERE product_id=?', to, factor, from);
  // وصفة منسوخة بكميات مختلفة: باقي الأنواع بتزيد وتقل بنفس نسبة لبن المكونات. ولو اللبن اتشال من الوصفة، اختياره مبيتنقلش
  function copyLike(from, to) {
    const line = (id) => lineFrom(all(`${LINES} AND r.product_id=? ORDER BY r.rowid`, id), base()?.id);
    const [old, now] = [line(from), line(to)];
    if (!now) return;
    run('UPDATE products SET milk_choice=(SELECT milk_choice FROM products WHERE id=?) WHERE id=?', from, to);
    copy(from, to, old ? now.qty / old.qty : 1);
  }
  return {
    base, pin, own, ownAll, drop, save, copy, copyLike,
    handlers: {
      // قسم اللبن جوه الوصفة. mine: اللي متحدد للوصفة دي، وnull = لسه ماشية على كل الأنواع
      recipeMilk: ['accountant', ({ productId } = {}) => {
        const p = productId ? get('SELECT id, milk_choice FROM products WHERE id=?', Number(productId)) || fail('المنتج مش موجود') : null;
        const rows = p ? all(`SELECT ingredient_id AS id, qty FROM product_milks WHERE product_id=? AND ingredient_id IN (${MILKS})`, p.id) : [];
        return { types: all(`SELECT id, name, unit FROM ingredients WHERE ${MILK_WHERE} ORDER BY name`), base: base()?.id ?? null, closed: p?.milk_choice === 0,
          mine: rows.length ? rows.map((r) => r.id) : null, qty: Object.fromEntries(rows.map((r) => [r.id, r.qty])) };
      }],
      milkTypes: ['accountant', () => {
        const en = names();
        const main = base();
        const kinds = all(`SELECT id FROM ingredients WHERE ${MILK_WHERE}`).map((m) => m.id);
        return { base: main?.id ?? null, types: main && !kinds.includes(main.id) ? [main.id, ...kinds] : kinds,
          products: all(`SELECT id, name, category, milk_choice FROM products WHERE id IN (SELECT r.product_id FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE ${BASE_WHERE}) OR id IN (SELECT product_id FROM product_milks) ORDER BY ` + require('./menu').MENU_ORDER)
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
        drop(`ingredient_id NOT IN (${MILKS})`);
        for (const [id, on] of Object.entries(choice)) run('UPDATE products SET milk_choice=? WHERE id=?', on ? 1 : 0, Number(id));
        log('أنواع اللبن', list.length ? `الأساسي ${first.name}، ومعاه: ${list.filter((i) => i !== first).map((i) => `${i.name}${i.extra === undefined || i.extra === null || i.extra === '' ? '' : ` +${Number(i.extra)}`}`).join('، ') || '—'}` : 'من غير اختيار لبن');
      })],
    },
  };
};
module.exports.MILK_WHERE = MILK_WHERE;
module.exports.BASE_WHERE = BASE_WHERE;
