// فاتورة مشتريات فيها أكتر من صنف: كل خامة بوحدتها زي ما متكودة في الوصفات،
// والدفع كاش أو إلكتروني أو آجل أو جزء من ده وجزء من ده
const GENERAL = 'مورد عام';
// سعر الوحدة لو بعد عن آخر سعر بأكتر من كده يبقى غالباً الكمية أو المبلغ غلط

module.exports = ({ db, all, get, run, log, fail, amountOf, money, stamp, localDate, currentShift, moveStock, reverseMoves, tx, METHODS, user, isBoss, can, policy, setCost, proof, payProof }) => {
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

  function parseLines(lines) {
    const tolerance = policy.read().priceTolerance / 100;
    if (!Array.isArray(lines) || !lines.length) fail('ضيف صنف واحد على الأقل');
    if (lines.length > 60) fail('الفاتورة أكتر من 60 صنف — قسّمها');
    return lines.map((l, i) => {
      const n = `السطر ${i + 1}`;
      const total = amountOf(l.total, `سعر ${n}`);
      if (!total) fail(`اكتب سعر ${n}`);
      if (l.ingredientId) {
        const ing = get('SELECT * FROM ingredients WHERE id=? AND gone=0', Number(l.ingredientId)) || fail(`الخامة في ${n} مش موجودة`);
        const qty = amountOf(l.qty, `كمية ${ing.name}`);
        if (!qty) fail(`اكتب كمية ${ing.name} بالـ${ing.unit || 'وحدة'}`);
        // سعر الوحدة الجديد مقارنة بآخر سعر
        const unitPrice = total / qty;
        const unusual = ing.unit_cost > 0 && Math.abs(unitPrice - ing.unit_cost) > ing.unit_cost * tolerance;
        return { ing, item: ing.name, unit: ing.unit, qty, total, unitPrice, unusual };
      }
      const item = String(l.item || '').trim() || fail(`اكتب اسم الصنف في ${n}`);
      const qty = l.qty === '' || l.qty === undefined || l.qty === null ? null : amountOf(l.qty, `كمية ${item}`);
      return { ing: null, item, unit: String(l.unit || '').trim() || null, qty, total, unitPrice: null, unusual: false };
    });
  }

  // نفس الحسابات اللي بتظهر للكاشير قبل الحفظ علشان يراجعها
  function review({ supplierId, lines, payments, invoiceTotal, dueOn, discount: discountValue }) {
    const tolerance = policy.read().priceTolerance / 100;
    const general = !supplierId;
    const supplier = general ? null : get('SELECT * FROM suppliers WHERE id=?', Number(supplierId)) || fail('اختار المورد من القايمة الأول');
    const parsed = parseLines(lines);
    const gross = money(parsed.reduce((s, l) => s + l.total, 0));
    // خصم المورد على إجمالي الفاتورة: بيتوزع على الأصناف علشان سعر الوحدة يطلع بعد الخصم
    const discount = amountOf(discountValue || 0, 'الخصم');
    if (discount && discount >= gross) fail('الخصم أكبر من الفاتورة');
    const total = money(gross - discount);
    const factor = total / gross;
    for (const l of parsed) {
      if (!l.ing) continue;
      l.unitPrice = (l.total * factor) / l.qty;
      const prev = l.ing.unit_cost;
      l.unusual = prev > 0 && Math.abs(l.unitPrice - prev) > prev * tolerance;
      l.changed = prev > 0 && Math.abs(l.unitPrice - prev) > prev * 0.005;
    }
    // مراجعة الإجمالي: اللي مكتوب على الفاتورة الورق (بعد الخصم) لازم يساوي مجموع الأصناف ناقص الخصم
    const paper = amountOf(invoiceTotal, 'إجمالي الفاتورة');
    if (money(paper) !== total) fail(`إجمالي الفاتورة (${paper}) مش زي مجموع الأصناف${discount ? ` بعد الخصم (${total})` : ` (${total})`} — راجع الأسعار`);
    const paid = Object.entries(payments || {})
      .map(([method, amount]) => ({ method, amount: amountOf(amount || 0, `مبلغ ${method}`) }))
      .filter((p) => p.amount > 0);
    if (paid.some((p) => !METHODS.includes(p.method))) fail('طريقة دفع غير معروفة');
    const paidTotal = money(paid.reduce((s, p) => s + p.amount, 0));
    if (paidTotal > total) fail(`المدفوع (${paidTotal}) أكبر من الفاتورة (${total})`);
    const credit = money(total - paidTotal);
    if (credit > 0) {
      if (general) fail('المورد العام كاش بس — اختار المورد من القائمة علشان الآجل');
      if (!isDate(dueOn)) fail('اختار هتدفع الآجل امتى');
      if (dueOn < localDate()) fail('ميعاد السداد عدّى');
    }
    return { general, supplier, parsed, total, gross, discount, paid, paidTotal, credit };
  }

  function addPurchase(args) {
    const { general, supplier, parsed, total, gross, discount, paid, paidTotal, credit } = review(args);
    const photo = proof(args.photo, 'purchase');
    // صورة كل تحويل لوحدها، ولو هي نفس صورة الفاتورة مبتتحفظش مرتين
    const slip = (method) => (photo && args.proofs?.[method] === args.photo && method !== 'كاش' ? photo : payProof(args.proofs?.[method], method));
    const name = general ? (String(args.storeName || '').trim() ? `${GENERAL} — ${String(args.storeName).trim()}` : GENERAL) : supplier.name;
    const shift = currentShift();
    const note = String(args.note || '').trim();
    const due = credit > 0 ? args.dueOn : null;
    const id = Number(run('INSERT INTO purchases (supplier_id, supplier_name, total, paid, payments, due_on, note, shift_id, at, by, discount, photo) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      supplier?.id ?? null, name, total, paidTotal, JSON.stringify(paid), due, note, shift.id, stamp(), user().name, discount, photo).lastInsertRowid);
    const boss = isBoss();
    const unusual = [];
    for (const l of parsed) {
      // الكاشير بيدخل الفاتورة زي ما هي، وأي سعر اتغير عن آخر توريد بيستنى مراجعة المحاسب أو صاحب الكافيه
      const review = l.changed ? (boss ? 'approved' : 'pending') : null;
      run('INSERT INTO purchase_lines (purchase_id, ingredient_id, item, unit, qty, total, unusual, prev_cost, unit_price, changed, review, reviewed_by, reviewed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, l.ing?.id ?? null, l.item, l.unit, l.qty, l.total, l.unusual ? 1 : 0, l.ing?.unit_cost ?? null, l.unitPrice, l.changed ? 1 : 0, review, review === 'approved' ? user().name : null, review === 'approved' ? stamp() : null);
      if (!l.ing) continue;
      moveStock(l.ing.id, l.qty, { invoiceId: id });
      if (!l.changed || boss) setCost(l.ing.id, l.unitPrice, 'purchase', id);
      if (l.unusual) unusual.push(`${l.item}: ${money(l.unitPrice)} ج/${l.unit} بدل ${money(l.ing.unit_cost)}`);
    }
    // كل طريقة دفع بتتسجل مصروف لوحدها علشان الدرج والتقارير
    const fromDrawer = args.fromDrawer !== false;
    for (const p of paid) {
      run(`INSERT INTO expenses (category, kind, amount, method, supplier, note, is_purchase, shift_id, at, by, from_drawer, purchase_ref, photo)
        VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?)`, `فاتورة مشتريات #${id}`, 'مشتريات', p.amount, p.method, name, note, shift.id, stamp(), user().name,
      p.method === 'كاش' && fromDrawer ? 1 : 0, id, slip(p.method));
    }
    if (supplier) {
      run('INSERT INTO supplier_txns (supplier_id, item, qty, total, paid, method, note, at, by, due_on, purchase_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        supplier.id, `فاتورة #${id} (${parsed.length} صنف)`, null, total, paidTotal, paid.map((p) => `${p.method} ${p.amount}`).join(' + '), note, stamp(), user().name, due || '', id);
    }
    log('فاتورة مشتريات', `#${id} ${name}: ${total}${discount ? ` بعد خصم ${discount}` : ''} — مدفوع ${paidTotal}${credit ? ` وآجل ${credit} لحد ${due}` : ''}`);
    return { id, total, paid: paidTotal, credit, unusual, changed: parsed.filter((l) => l.changed).length };
  }

  function invoices() {
    const mine = !can('expenses');
    const where = mine ? 'WHERE p.shift_id=? AND p.by=?' : 'WHERE 1=1';
    const params = mine ? [currentShift().id, user().name] : [];
    return all(`SELECT p.*, s.closed_at FROM purchases p JOIN shifts s ON s.id=p.shift_id ${where} ORDER BY p.id DESC LIMIT 200`, ...params).map((p) => ({
      ...p,
      payments: JSON.parse(p.payments || '[]'),
      credit: money(p.total - p.paid),
      locked: !!p.closed_at,
      lines: all('SELECT id, item, unit, qty, total, unusual, prev_cost, unit_price, changed, review, reviewed_by, review_note FROM purchase_lines WHERE purchase_id=? ORDER BY id', p.id),
    }));
  }

  return {
    GENERAL,
    addPurchase,
    handlers: {
      purchaseLists: ['cashier', () => ({
        suppliers: all('SELECT id, name FROM suppliers ORDER BY name'),
        ingredients: all('SELECT id, name, unit, unit_cost FROM ingredients WHERE gone=0 ORDER BY name'),
        methods: METHODS,
        general: GENERAL,
       tolerance: policy.read().priceTolerance,
        canPickDrawer: can('expenses'),
        requirePhotos: get("SELECT value FROM settings WHERE key='requirePhotos'")?.value !== '0',
        invoices: invoices(),
      })],
      checkPurchase: ['cashier', (args) => {
        const r = review(args);
        return { total: r.total, gross: r.gross, discount: r.discount, paid: r.paidTotal, credit: r.credit, changed: r.parsed.filter((l) => l.changed).map((l) => `${l.item}: ${money(l.ing.unit_cost)} ← ${money(l.unitPrice)} ج/${l.unit}`), unusual: r.parsed.filter((l) => l.unusual).map((l) => `${l.item}: ${money(l.unitPrice)} ج/${l.unit} بدل ${money(l.ing.unit_cost)}`) };
      }],
      addPurchase: ['cashier', (args) => tx(db, () => addPurchase(args))],
      // المحاسب أو صاحب الكافيه: السعر الجديد يتضاف لتسعيرنا بعد الرجوع للمورد، أو يتسيب القديم
      reviewPriceLine: ['accountant', ({ lineId, approve, note }) => tx(db, () => {
        const l = get("SELECT l.*, p.supplier_name FROM purchase_lines l JOIN purchases p ON p.id=l.purchase_id WHERE l.id=? AND l.review='pending'", lineId) || fail('السطر ده اتراجع خلاص');
        run('UPDATE purchase_lines SET review=?, reviewed_by=?, reviewed_at=?, review_note=? WHERE id=?', approve ? 'approved' : 'rejected', user().name, stamp(), String(note || ''), l.id);
        if (approve) setCost(l.ingredient_id, l.unit_price, 'purchase', l.purchase_id, `اعتماد بعد المراجعة${note ? ` — ${note}` : ''}`);
        log(approve ? 'اعتماد سعر مورد' : 'رفض سعر مورد', `${l.item} (${l.supplier_name}): ${money(l.prev_cost)} ← ${money(l.unit_price)}${note ? ` — ${note}` : ''}`);
      })],
      voidPurchase: ['cashier', ({ id, reason }) => tx(db, () => {
        const p = get('SELECT * FROM purchases WHERE id=? AND voided=0', id) || fail('الفاتورة مش موجودة');
        if (get('SELECT closed_at FROM shifts WHERE id=?', p.shift_id).closed_at) fail('اليوم ده اتقفل');
        if (!can('expenses') && (p.by !== user().name || p.shift_id !== currentShift().id)) fail('تقدر تلغي فواتيرك النهارده بس');
        if (!String(reason || '').trim()) fail('اكتب سبب الإلغاء');
        reverseMoves('invoice_id', p.id);
        run('UPDATE expenses SET voided=1 WHERE purchase_ref=?', p.id);
        run('UPDATE supplier_txns SET voided=1 WHERE purchase_id=?', p.id);
        run('UPDATE purchases SET voided=1, note=? WHERE id=?', `${p.note ? `${p.note} — ` : ''}ملغية: ${reason}`, p.id);
        log('إلغاء فاتورة مشتريات', `#${p.id} ${p.supplier_name}: ${p.total} — ${reason}`);
      })],
    },
    pendingPriceReviews: () => get("SELECT COUNT(*) AS n FROM purchase_lines l JOIN purchases p ON p.id=l.purchase_id WHERE p.voided=0 AND l.review='pending'").n,
    // تنبيه لأسعار غريبة في فواتير الوردية
    unusualLines: (shiftId) => all(`SELECT l.id, l.item, l.unit, l.qty, l.total, p.id AS purchaseId FROM purchase_lines l JOIN purchases p ON p.id=l.purchase_id
      WHERE p.voided=0 AND p.shift_id=? AND l.unusual=1`, shiftId),
  };
};
