// الجرد وأسعار الخامات: السعر الحالي والسابق وآخر شراء، وتغيير السعر بإيد المحاسب مع تسجيل السبب
module.exports = ({ db, all, get, run, log, fail, money, amountOf, stamp, tx, user, setCost, photos }) => {
  const r4 = (n) => Math.round(n * 10000) / 10000;
  // آخر عمليتين شراء للخامة (فاتورة مشتريات أو مصروف مشتريات)
  const purchasesOf = (id) => all(`SELECT at, price FROM (
      SELECT p.at AS at, COALESCE(l.unit_price, l.total / NULLIF(l.qty, 0)) AS price FROM purchase_lines l JOIN purchases p ON p.id=l.purchase_id WHERE p.voided=0 AND l.ingredient_id=? AND l.qty > 0
      UNION ALL
      SELECT e.at, e.amount / NULLIF(e.qty, 0) FROM expenses e WHERE e.voided=0 AND e.is_purchase=1 AND e.ingredient_id=? AND e.qty > 0
    ) ORDER BY at DESC LIMIT 2`, id, id);

  return {
    handlers: {
      ingredientPrices: ['accountant', () => all('SELECT id, name, unit, unit_cost FROM ingredients ORDER BY name').map((i) => {
        const last = get('SELECT prev_price, at, by, source FROM price_history WHERE ingredient_id=? ORDER BY id DESC LIMIT 1', i.id);
        const [latest, before] = purchasesOf(i.id);
        return {
          ...i,
          prevPrice: last ? last.prev_price : null,
          changedAt: last?.at ?? null,
          changedBy: last?.by ?? null,
          lastPurchaseAt: latest?.at ?? null,
          lastPurchasePrice: latest ? r4(latest.price) : null,
          prevPurchasePrice: before ? r4(before.price) : null,
        };
      })],
      setIngredientPrice: ['accountant', ({ id, price, note }) => tx(db, () => {
        const ing = get('SELECT * FROM ingredients WHERE id=?', id) || fail('الخامة مش موجودة');
        const value = Number(price);
        if (!Number.isFinite(value) || value < 0 || value > 9999999) fail('السعر لازم يكون رقم من 0 لـ 9,999,999');
        if (value === ing.unit_cost) fail('ده نفس السعر الحالي');
        setCost(id, value, 'manual', null, String(note || ''));
        log('تغيير سعر خامة', `${ing.name}: ${money(ing.unit_cost)} ← ${value}${note ? ` — ${note}` : ''}`);
      })],
      priceHistory: ['accountant', ({ id }) => all('SELECT at, by, price, prev_price, source, note FROM price_history WHERE ingredient_id=? ORDER BY id DESC LIMIT 50', id)],
      stockCountData: ['accountant', () => ({
        rows: all('SELECT id, name, unit, stock, unit_cost FROM ingredients ORDER BY name'),
        history: all(`SELECT at, by, COUNT(*) AS items, SUM((actual_qty - system_qty) * unit_cost) AS value FROM stock_counts GROUP BY at, by ORDER BY at DESC LIMIT 20`),
      })],
      // الجرد: الرصيد الفعلي اللي اتعد بيحل محل رصيد البرنامج، والفرق بيتسجل بقيمته
      applyCount: ['accountant', ({ rows }) => tx(db, () => {
        if (!Array.isArray(rows)) fail('مفيش جرد');
        const at = stamp();
        let n = 0;
        for (const r of rows) {
          if (r.actual === '' || r.actual === null || r.actual === undefined) continue;
          const ing = get('SELECT * FROM ingredients WHERE id=?', r.id) || fail('خامة مش موجودة');
          const actual = Number(r.actual);
          if (!Number.isFinite(actual) || actual < 0 || actual > 9999999) fail(`رصيد ${ing.name} لازم يكون رقم من 0 لـ 9,999,999`);
          if (Math.abs(actual - ing.stock) < 1e-9) continue;
          run('INSERT INTO stock_counts (at, by, ingredient_id, system_qty, actual_qty, unit_cost) VALUES (?,?,?,?,?,?)', at, user().name, ing.id, ing.stock, actual, ing.unit_cost);
          run('UPDATE ingredients SET stock=? WHERE id=?', actual, ing.id);
          n += 1;
        }
        if (!n) fail('مفيش فرق في أي خامة — اكتب الرصيد الفعلي للي اتعد');
        const v = get('SELECT COALESCE(SUM((actual_qty - system_qty) * unit_cost),0) AS v FROM stock_counts WHERE at=?', at).v;
        log('جرد', `${n} خامة — فرق القيمة ${money(v)} ج`);
        return { items: n, value: money(v) };
      })],
      proofPhoto: ['cashier', ({ file }) => (file ? photos.read(String(file)) : null)],
    },
  };
};
