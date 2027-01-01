// الهالك: أخطاء (على موظف) وانتهاء صلاحية. بينزّل المخزن، وممكن يتحمّل على الموظف بنسبة بتزيد كل مرة
module.exports = ({ db, all, get, run, log, fail, money, amountOf, stamp, localDate, tx, user, recipeOf, priceOf, moveStock, reverseMoves, currentShift, settings }) => {
  const r4 = (n) => Math.round(n * 10000) / 10000;
  const num = (v, d) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
  const rules = () => {
    const s = settings();
    return { on: s.wasteCharge === '1', basis: s.wasteBasis === 'cost' ? 'cost' : 'price', first: num(s.wasteFirstPct, 0), second: num(s.wasteSecondPct, 50), third: num(s.wasteThirdPct, 100), alertDays: num(s.expiryAlertDays, 7) };
  };
  const daysLeft = (on) => Math.round((new Date(`${on}T00:00:00`) - new Date(`${localDate()}T00:00:00`)) / 86400000);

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

  // plus: إضافات الصنف اللي اترمت معاه [{ productId, per }]
  function record({ kind, orderId, productId, ingredientId, special, qty, employeeId, note, lotId, plus = [] }) {
    // خطأ = غلط موظف، طبيعي = هالك من غير ذنب حد، صلاحية = خامة انتهت (للخامات بس)
    if (!['خطأ', 'طبيعي', 'صلاحية'].includes(kind)) fail('اختار نوع الهالك');
    if (kind === 'صلاحية' && productId) fail('هالك الصلاحية للخامات بس — المشروب اختار له غلط موظف أو هالك طبيعي');
    const quantity = amountOf(qty, 'الكمية');
    if (!quantity) fail('اكتب الكمية — رقم أكبر من صفر');
    const emp = employeeId ? get('SELECT id, name FROM employees WHERE id=? AND active=1', employeeId) || fail('الموظف مش موجود') : null;
    if (kind === 'خطأ' && !emp) fail(get('SELECT 1 FROM employees WHERE active=1') ? 'اختار الموظف اللي حصل منه الهالك' : 'مفيش موظفين متسجلين — سجّلهم من شؤون العاملين ← الموظفين والهيكل، أو اختار «هالك طبيعي»');
    if (!productId && !ingredientId && !special) fail('اختار الصنف من القايمة الأول');
    let item; let unit; let cost = 0; let sale = 0;
    const lines = [];
    if (special) {
      // منتج اسبيشيال: ملوش وصفة، فتكلفته سعر توريده
      if (!Number.isInteger(quantity)) fail('كمية المنتج رقم صحيح');
      item = special.name; unit = 'قطعة'; sale = money(special.price * quantity); cost = special.supply_cost * quantity;
    } else if (productId) {
      const p = get('SELECT * FROM products WHERE id=?', productId) || fail('المنتج مش موجود');
      if (!Number.isInteger(quantity)) fail('كمية المنتج رقم صحيح');
      item = p.name; unit = 'كوب'; sale = money(priceOf(p) * quantity);
      for (const ing of recipeOf({ product_id: p.id, order_id: orderId })) { cost += ing.qty * ing.unit_cost * quantity; lines.push([ing.id, ing.qty * quantity]); }
      for (const a of plus) {
        const extra = get('SELECT * FROM products WHERE id=?', a.productId);
        if (!extra) continue;
        const n = a.per * quantity;
        item += ` + ${extra.name}`; sale = money(sale + (extra.price > 0 ? priceOf(extra) : 0) * n);
        for (const ing of recipeOf({ product_id: extra.id, order_id: orderId, for_item: 1 })) { cost += ing.qty * ing.unit_cost * n; lines.push([ing.id, ing.qty * n]); }
      }
    } else {
      const ing = get('SELECT * FROM ingredients WHERE id=?', ingredientId) || fail('اختار الصنف');
      item = ing.name; unit = ing.unit; cost = ing.unit_cost * quantity; sale = 0; lines.push([ing.id, quantity]);
    }
    cost = money(cost);
    // نسبة التحميل: أول مرة / تاني مرة / تالت مرة وأكتر لنفس الموظف ونفس الصنف
    let nth = 0; let pct = 0; let charge = 0;
    if (kind === 'خطأ') {
      nth = get('SELECT COUNT(*) AS n FROM waste WHERE voided=0 AND kind=\'خطأ\' AND employee_id=? AND product_id IS ? AND ingredient_id IS ? AND (? = 0 OR item=?)', emp.id, productId || null, productId ? null : ingredientId || null, special ? 1 : 0, item).n + 1;
      const r = rules();
      pct = !r.on ? 0 : nth === 1 ? r.first : nth === 2 ? r.second : r.third;
      // التحميل على سعر البيع (أو التكلفة من الإعدادات). الخامات ملهاش سعر بيع فبتتحسب بالتكلفة
      charge = money((r.basis === 'price' && sale > 0 ? sale : cost) * pct / 100);
    }
    const res = run('INSERT INTO waste (at, shift_id, kind, product_id, ingredient_id, item, qty, unit, cost, sale, employee_id, employee_name, nth, pct, charge, note, by, lot_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      stamp(), currentShift().id, kind, productId || null, productId ? null : ingredientId || null, item, quantity, unit, cost, sale, emp?.id ?? null, emp?.name ?? null, nth, pct, charge, String(note || '').trim(), user().name, lotId || null);
    const id = Number(res.lastInsertRowid);
    for (const [ing, q] of lines) moveStock(ing, -q, { wasteId: id });
    log('هالك', `${kind}: ${item} × ${quantity}${emp ? ` — ${emp.name}` : ''} (قيمة ${cost}${charge ? `، تحميل ${charge}` : ''})`);
    return { id, cost, charge, pct, nth };
  }

  // خصم الهالك من مرتب الموظف: التحميل المقترح أو جزء منه أو أي مبلغ لحد قيمة الهالك
  const chargeRow = (w, amount) => {
    if (w.adjustment_id) fail('الهالك ده اتخصم قبل كده');
    if (!w.employee_id) fail('الهالك ده مش على موظف');
    const r = rules();
    const base = money(r.basis === 'price' && w.sale > 0 ? w.sale : w.cost);
    const value = amount === undefined || amount === null || amount === '' ? w.charge : amountOf(amount, 'مبلغ الخصم');
    if (!(value > 0)) fail('اكتب مبلغ الخصم');
    const max = Math.max(base, w.charge);
    if (value > max) fail(`مبلغ الخصم أكبر من قيمة الهالك (${max})`);
    const month = salaryMonth(w.employee_id);
    const ins = run("INSERT INTO adjustments (employee_id, month, kind, amount, note, at, by) VALUES (?,?,'خصم',?,?,?,?)", w.employee_id, month, value, `هالك: ${w.item} × ${w.qty}`, stamp(), user().name);
    run('UPDATE waste SET adjustment_id=?, charge=? WHERE id=?', Number(ins.lastInsertRowid), value, w.id);
    log('خصم هالك', `${w.employee_name}: ${value} من ${base} (${month})`);
  };

  return {
    rules, salaryMonth,
    record,
    expiringSoon: () => {
      const r = rules();
      return all("SELECT l.*, i.name FROM expiry_lots l JOIN ingredients i ON i.id=l.ingredient_id WHERE l.status='active'").filter((l) => daysLeft(l.expires_on) <= r.alertDays);
    },
    handlers: {
      wasteLists: ['cashier', () => ({
        employees: all('SELECT id, name FROM employees WHERE active=1 ORDER BY name'),
        products: all('SELECT id, name, name_en FROM products WHERE active=1 OR id IN (SELECT product_id FROM addons WHERE stopped=0) ORDER BY name'),
        ingredients: all('SELECT id, name, unit, stock FROM ingredients WHERE gone=0 ORDER BY name'),
        rules: rules(),
        mine: all('SELECT id, at, kind, item, qty, unit, employee_name, note FROM waste WHERE shift_id=? AND voided=0 AND by=? ORDER BY id DESC', currentShift().id, user().name),
      })],
      addWaste: ['cashier', (args) => tx(db, () => { if (!String(args.note || '').trim()) fail('اكتب سبب الهالك'); if (args.kind === 'صلاحية' && !args.employeeId) fail('اختار اسم الموظف'); return record(args); })],
      wasteReport: ['accountant', ({ from, to, kind }) => {
        const rows = all('SELECT * FROM waste WHERE voided=0 AND at BETWEEN ? AND ? || \'~\' AND (? IS NULL OR kind=? OR (?=\'خطأ\' AND kind=\'طبيعي\')) ORDER BY id DESC', from, to, kind || null, kind || null, kind || null);
        const byEmployee = {};
        for (const w of rows) {
          const e = (byEmployee[w.employee_name || 'هالك طبيعي'] ||= { name: w.employee_name || 'هالك طبيعي', count: 0, cost: 0, charge: 0, deducted: 0 });
          e.count += 1; e.cost = money(e.cost + w.cost); e.charge = money(e.charge + w.charge); if (w.adjustment_id) e.deducted = money(e.deducted + w.charge);
        }
        return { rows, byEmployee: Object.values(byEmployee).sort((a, b) => b.cost - a.cost), total: money(rows.reduce((s, w) => s + w.cost, 0)), charge: money(rows.reduce((s, w) => s + w.charge, 0)), rules: rules() };
      }],
      voidWaste: ['accountant', ({ id }) => tx(db, () => {
        const w = get('SELECT * FROM waste WHERE id=? AND voided=0', id) || fail('سجل الهالك ده مش موجود — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
        if (w.adjustment_id) {
          const a = get('SELECT * FROM adjustments WHERE id=? AND voided=0', w.adjustment_id);
          if (a && get('SELECT 1 FROM salaries s JOIN expenses e ON e.id=s.expense_id WHERE e.voided=0 AND s.employee_id=? AND s.month=?', a.employee_id, a.month)) fail('الخصم اتحسب في مرتب اتصرف');
          run('UPDATE adjustments SET voided=1 WHERE id=?', w.adjustment_id);
        }
        reverseMoves('waste_id', id);
        run('UPDATE waste SET voided=1 WHERE id=?', id);
        if (w.lot_id) run("UPDATE expiry_lots SET status='active', waste_id=NULL WHERE id=?", w.lot_id);
        log('إلغاء هالك', `${w.item} × ${w.qty}`);
      })],
      deductWaste: ['accountant', ({ id, amount }) => tx(db, () => chargeRow(get('SELECT * FROM waste WHERE id=? AND voided=0', id) || fail('سجل الهالك ده مش موجود — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني'), amount))],
      expiryLots: ['accountant', () => ({
        alertDays: rules().alertDays,
        lots: all("SELECT l.*, i.name, i.unit FROM expiry_lots l JOIN ingredients i ON i.id=l.ingredient_id WHERE l.status='active' ORDER BY l.expires_on").map((l) => ({ ...l, days: daysLeft(l.expires_on) })),
        ingredients: all('SELECT id, name, unit FROM ingredients WHERE gone=0 ORDER BY name'),
      })],
      addLot: ['accountant', ({ ingredientId, qty, expiresOn, note }) => {
        get('SELECT 1 FROM ingredients WHERE id=?', ingredientId) || fail('اختار الخامة');
        const q = amountOf(qty, 'الكمية');
        if (!q) fail('اكتب الكمية — رقم أكبر من صفر');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn || '')) fail('اختار تاريخ الانتهاء');
        run('INSERT INTO expiry_lots (ingredient_id, qty, expires_on, note, at, by) VALUES (?,?,?,?,?,?)', ingredientId, q, expiresOn, String(note || ''), stamp(), user().name);
        log('تاريخ انتهاء', `${get('SELECT name FROM ingredients WHERE id=?', ingredientId).name}: ${q} — ${expiresOn}`);
      }],
      removeLot: ['accountant', ({ id }) => { run("UPDATE expiry_lots SET status='removed' WHERE id=? AND status='active'", id); }],
      // الكمية انتهت: بتتحول لهالك صلاحية وبتنزل من المخزن
      expireLot: ['accountant', ({ id }) => tx(db, () => {
        const l = get("SELECT * FROM expiry_lots WHERE id=? AND status='active'", id) || fail('الدفعة مش موجودة');
        const w = record({ kind: 'صلاحية', ingredientId: l.ingredient_id, qty: l.qty, note: `انتهت ${l.expires_on}`, lotId: l.id });
        run("UPDATE expiry_lots SET status='wasted', waste_id=? WHERE id=?", w.id, id);
      })],
    },
  };
};
