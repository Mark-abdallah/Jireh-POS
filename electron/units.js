// تغيير وحدة الخامة. factor = الوحدة القديمة الواحدة بتساوي كام من الجديدة (جرام ← كيلو = 0.001)
// كل كمية متسجلة للخامة بتتضرب فيه، وكل سعر وحدة بيتقسم عليه: القيمة والتكلفة بيفضلوا زي ما هم
const QTY = [
  ['ingredients', 'id', ['stock', 'reorder_level', 'min_order', 'sweetener_dose']],
  ['recipes', 'ingredient_id', ['qty']], ['prep_items', 'ingredient_id', ['qty']], ['preps', 'ingredient_id', ['yield_qty']],
  ['batches', 'prep_id', ['produced']], ['stock_moves', 'ingredient_id', ['qty']], ['stock_counts', 'ingredient_id', ['system_qty', 'actual_qty']],
  ['expenses', 'ingredient_id', ['qty']], ['purchase_lines', 'ingredient_id', ['qty']], ['supply_lines', 'ingredient_id', ['qty', 'received']],
  ['waste', 'ingredient_id', ['qty']], ['expiry_lots', 'ingredient_id', ['qty']], ['sweet_level_qty', 'ingredient_id', ['qty']], ['product_sweets', 'ingredient_id', ['qty']], ['product_milks', 'ingredient_id', ['qty']], ['pack_group_items', 'ingredient_id', ['qty']], ['product_packs', 'ingredient_id', ['qty']],
];
const PRICE = [['ingredients', 'id', ['unit_cost']], ['stock_counts', 'ingredient_id', ['unit_cost']], ['purchase_lines', 'ingredient_id', ['unit_price', 'prev_cost']], ['price_history', 'ingredient_id', ['price', 'prev_price']]];
const NAMES = [['ingredients', 'id'], ['purchase_lines', 'ingredient_id'], ['supply_lines', 'ingredient_id'], ['waste', 'ingredient_id']];

module.exports = ({ db, all, get, run, log, fail, tx, MILK_WHERE }) => {
  const scale = (list, id, sign, factor) => {
    for (const [table, key, cols] of list) run(`UPDATE ${table} SET ${cols.map((c) => `${c}=ROUND(${c}${sign}?,10)`).join(', ')} WHERE ${key}=?`, ...cols.map(() => factor), id);
  };
  const find = (id) => get('SELECT id, name, unit, unit_cost, stock FROM ingredients WHERE id=?', Number(id)) || fail('الخامة مش موجودة');
  // أنواع اللبن بتتبدل مكان بعض في الأوردر بنفس الكمية، فلازم يفضلوا كلهم على نفس المقياس
  const partners = (id) => (get(`SELECT 1 FROM ingredients WHERE id=? AND ${MILK_WHERE}`, id) ? all(`SELECT id, name FROM ingredients WHERE id<>? AND ${MILK_WHERE}`, id) : []);

  return {
    unitPlan: ['accountant', ({ id }) => {
      const i = find(id);
      return { ...i, together: partners(i.id).map((p) => p.name),
        recipes: get('SELECT COUNT(DISTINCT product_id) AS n FROM recipes WHERE ingredient_id=?', i.id).n,
        sample: get('SELECT p.name, r.qty FROM recipes r JOIN products p ON p.id=r.product_id WHERE r.ingredient_id=? ORDER BY r.rowid LIMIT 1', i.id) || null };
    }],
    changeUnit: ['accountant', ({ id, unit, factor = 1 }) => tx(db, () => {
      const i = find(id);
      const to = String(unit || '').trim().slice(0, 20) || fail('اختار الوحدة الجديدة');
      const f = Number(factor);
      if (!(f >= 1e-6 && f <= 1e6)) fail('اكتب التحويل برقم أكبر من صفر');
      if (to === i.unit) fail('دي نفس الوحدة الحالية');
      const rows = [i, ...(f === 1 ? [] : partners(i.id))];
      for (const r of rows) {
        if (f !== 1) { scale(QTY, r.id, '*', f); scale(PRICE, r.id, '/', f); }
        for (const [table, key] of NAMES) run(`UPDATE ${table} SET unit=? WHERE ${key}=?`, to, r.id);
      }
      const rate = f === 1 ? 'من غير تغيير الأرقام' : f < 1 ? `1 ${to} = ${Number((1 / f).toPrecision(8))} ${i.unit}` : `1 ${i.unit} = ${Number(f.toPrecision(8))} ${to}`;
      log('تغيير وحدة خامة', `${rows.map((r) => r.name).join('، ')}: ${i.unit} ← ${to} (${rate})`);
      return { changed: rows.length };
    })],
  };
};
