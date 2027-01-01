// الجرد وأسعار الخامات: السعر الحالي والسابق وآخر شراء، وتغيير السعر بإيد المحاسب مع تسجيل السبب
module.exports = ({ db, all, get, run, log, fail, money, amountOf, stamp, localDate, tx, user, setCost, photos }) => {
  // الشهر اللي الخصم هيتحسب فيه: الحالي، ولو مرتبه اتصرف فالجاي
  const salaryMonth = (employeeId) => {
    const d = new Date(`${localDate()}T00:00:00`);
    for (let i = 0; i < 2; i += 1) {
      const month = d.toLocaleDateString('en-CA').slice(0, 7);
      if (!get('SELECT 1 FROM salaries s JOIN expenses e ON e.id=s.expense_id WHERE e.voided=0 AND s.employee_id=? AND s.month=?', employeeId, month)) return month;
      d.setMonth(d.getMonth() + 1, 1);
    }
    return d.toLocaleDateString('en-CA').slice(0, 7);
  };
  // عجز الجرد بيتقسم بالتساوي على الباريستا اللي حضروا النهارده (ولو محدش سجّل حضور: كل الباريستا)
  function chargeShortage(value, at) {
    if (!(value > 0) || get("SELECT value FROM settings WHERE key='countCharge'")?.value === '0') return [];
    const baristas = all("SELECT id, name FROM employees WHERE active=1 AND job LIKE '%باريستا%' ORDER BY id");
    const present = baristas.filter((b) => get('SELECT 1 FROM attendance WHERE employee_id=? AND day=?', b.id, localDate()));
    const who = present.length ? present : baristas;
    if (!who.length) return [];
    const share = Math.floor((value / who.length) * 100) / 100;
    return who.map((b, i) => {
      const amount = i === who.length - 1 ? money(value - share * (who.length - 1)) : share;
      run("INSERT INTO adjustments (employee_id, month, kind, amount, note, at, by) VALUES (?,?,'خصم',?,?,?,?)", b.id, salaryMonth(b.id), amount, `عجز جرد ${at.slice(0, 16)}`, stamp(), user().name);
      return { name: b.name, amount };
    });
  }

  const r4 = (n) => Math.round(n * 10000) / 10000;
  // آخر عمليتين شراء للخامة (فاتورة مشتريات أو مصروف مشتريات)
  const purchasesOf = (id) => all(`SELECT at, price FROM (
      SELECT p.at AS at, COALESCE(l.unit_price, l.total / NULLIF(l.qty, 0)) AS price FROM purchase_lines l JOIN purchases p ON p.id=l.purchase_id WHERE p.voided=0 AND l.ingredient_id=? AND l.qty > 0
      UNION ALL
      SELECT e.at, e.amount / NULLIF(e.qty, 0) FROM expenses e WHERE e.voided=0 AND e.is_purchase=1 AND e.ingredient_id=? AND e.qty > 0
    ) ORDER BY at DESC LIMIT 2`, id, id);

  return {
    handlers: {
      ingredientPrices: ['accountant', () => all('SELECT id, name, unit, unit_cost FROM ingredients WHERE gone=0 ORDER BY name').map((i) => {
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
        rows: all('SELECT id, name, unit, stock, unit_cost FROM ingredients WHERE gone=0 ORDER BY name'),
        history: all(`SELECT at, by, COUNT(*) AS items, SUM((actual_qty - system_qty) * unit_cost) AS value FROM stock_counts GROUP BY at, by ORDER BY at DESC LIMIT 20`),
      })],
      // الجرد: الرصيد الفعلي اللي اتعد بيحل محل رصيد البرنامج، والفرق بيتسجل بقيمته
      applyCount: ['accountant', ({ rows }) => tx(db, () => {
        if (!Array.isArray(rows)) fail('مفيش كميات في الجرد — اكتب الكميات الأول');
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
        // العجز بس (الناقص) هو اللي بيتحمّل، والزيادة بتتسجل من غير تحميل
        const shortage = money(get('SELECT COALESCE(SUM((system_qty - actual_qty) * unit_cost),0) AS v FROM stock_counts WHERE at=? AND actual_qty < system_qty', at).v);
        const charges = chargeShortage(shortage, at);
        log('جرد', `${n} خامة — فرق القيمة ${money(v)} ج${charges.length ? ` — العجز ${shortage} على: ${charges.map((c) => `${c.name} ${c.amount}`).join('، ')}` : ''}`);
        return { items: n, value: money(v), shortage, charges };
      })],
      // رصيد أول المدة: أول جرد بعد فتح البرنامج جديد، هو الرصيد اللي البرنامج بيبدأ بيه (مش فرق جرد ومش مكسب)
      applyOpening: ['accountant', ({ rows }) => tx(db, () => {
        if (get("SELECT 1 FROM settings WHERE key='openingAt'")) fail('رصيد أول المدة اتسجل قبل كده — أي تعديل بعد كده بيبقى جرد عادي');
        if (!Array.isArray(rows)) fail('مفيش كميات في الجرد — اكتب الكميات الأول');
        const given = new Map(rows.map((r) => [Number(r.id), r.actual]));
        const list = all('SELECT * FROM ingredients WHERE gone=0 ORDER BY name');
        const missing = list.filter((i) => given.get(i.id) === undefined || given.get(i.id) === null || given.get(i.id) === '');
        if (missing.length) fail(`لازم تكتب رصيد كل الخامات (اكتب 0 للي مش موجود) — ناقص ${missing.length}: ${missing.slice(0, 5).map((i) => i.name).join('، ')}`);
        const at = stamp();
        let value = 0;
        for (const ing of list) {
          const qty = Number(given.get(ing.id));
          if (!Number.isFinite(qty) || qty < 0 || qty > 9999999) fail(`رصيد ${ing.name} لازم يكون رقم من 0 لـ 9,999,999`);
          run('UPDATE ingredients SET stock=? WHERE id=?', qty, ing.id);
          if (qty) run('INSERT INTO stock_moves (ingredient_id, qty, at) VALUES (?,?,?)', ing.id, qty, at);
          value += qty * ing.unit_cost;
        }
        value = money(value);
        run("INSERT OR REPLACE INTO settings VALUES ('openingAt', ?)", at);
        run("INSERT OR REPLACE INTO settings VALUES ('openingValue', ?)", String(value));
        run("INSERT OR REPLACE INTO settings VALUES ('openingBy', ?)", user().name);
        log('رصيد أول المدة', `${list.length} خامة — القيمة ${value} ج`);
        return { items: list.length, value, at };
      })],
      proofPhoto: ['cashier', ({ file }) => (file ? photos.read(String(file)) : null)],
    },
  };
};
