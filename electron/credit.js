// آجل العملاء: فاتورة (أو جزء منها) على اسم عميل، وبتتحصّل بعدين مرة واحدة أو على دفعات.
// البيع بيتحسب يوم الفاتورة، والفلوس بتدخل درج اليوم اللي اتحصّلت فيه — زي ديبوزيت الحجوزات
const CREDIT = 'آجل';

module.exports = ({ db, all, get, run, log, fail, money, amountOf, stamp, tx, currentShift, user, on, METHODS, payProof }) => {
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  const PAID = 'FROM customer_payments c JOIN customers u ON u.id=c.customer_id JOIN shifts s ON s.id=c.shift_id WHERE c.voided=0';
  const BILLS = "FROM orders o JOIN customers u ON u.id=o.customer_id JOIN shifts s ON s.id=o.shift_id WHERE o.status='paid' AND o.credit>0";
  const total = (rows) => money(rows.reduce((t, r) => t + r.amount, 0));
  const find = (id) => get('SELECT * FROM customers WHERE id=?', Number(id) || 0) || fail('العميل مش موجود — حدّث الصفحة واختاره تاني');
  const balanceOf = (id) => money(get(`SELECT (SELECT COALESCE(SUM(credit),0) FROM orders WHERE customer_id=? AND status='paid') - (SELECT COALESCE(SUM(amount),0) FROM customer_payments WHERE customer_id=? AND voided=0) AS v`, id, id).v);
  const list = () => {
    const sums = (sql) => new Map(all(sql).map((r) => [r.id, r]));
    const bills = sums("SELECT customer_id AS id, SUM(credit) AS v, COUNT(*) AS n, MAX(paid_at) AS last FROM orders WHERE customer_id IS NOT NULL AND credit>0 AND status='paid' GROUP BY customer_id");
    const paid = sums('SELECT customer_id AS id, SUM(amount) AS v FROM customer_payments WHERE voided=0 GROUP BY customer_id');
    return all('SELECT id, name, phone, note FROM customers ORDER BY name').map((c) => {
      const b = bills.get(c.id);
      return { ...c, bills: b?.n || 0, last: b?.last || '', total: money(b?.v || 0), paid: money(paid.get(c.id)?.v || 0), balance: money((b?.v || 0) - (paid.get(c.id)?.v || 0)) };
    });
  };
  const owing = () => list().filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance);

  function save({ id, name, phone, note }) {
    const title = clean(name) || fail('اكتب اسم العميل');
    if (title.length > 60) fail('الاسم طويل');
    const tel = clean(phone).slice(0, 30);
    const twin = get('SELECT id FROM customers WHERE name=? AND id<>?', title, Number(id) || 0);
    if (twin) fail(`في عميل مسجل باسم ${title} — اختاره من القايمة، أو زوّد حاجة تفرّق الاسمين`);
    if (id) {
      const old = find(id);
      run('UPDATE customers SET name=?, phone=?, note=? WHERE id=?', title, tel, clean(note).slice(0, 200), old.id);
      log('تعديل عميل', `${old.name}${old.name !== title ? ` ← ${title}` : ''}${tel ? ` — ${tel}` : ''}`);
      return { id: old.id, name: title };
    }
    const r = run('INSERT INTO customers (name, phone, note, at, by) VALUES (?,?,?,?,?)', title, tel, clean(note).slice(0, 200), stamp(), user().name);
    log('عميل جديد', `${title}${tel ? ` — ${tel}` : ''}`);
    return { id: Number(r.lastInsertRowid), name: title };
  }

  return {
    CREDIT, PAID, BILLS, total, owing, balanceOf,
    nameOf: (id) => (id ? get('SELECT name FROM customers WHERE id=?', id)?.name || '' : ''),
    // المبلغ اللي هيتكتب على العميل وقت الدفع
    part(customerId, credit) {
      const amount = amountOf(credit || 0, 'الآجل');
      if (!amount) return { amount: 0, customer: null };
      if (!on('credit')) fail('مش مسموح لك تسجل حساب آجل — الأدمن يقدر يفتحها من الصلاحيات');
      if (!customerId) fail('اختار اسم العميل اللي الحساب هيتكتب عليه');
      return { amount, customer: find(customerId) };
    },
    // أوردر آجل بيتلغي: لو العميل دفع منه خلاص، التحصيل يتلغي الأول علشان ميبقاش له فلوس ضايعة
    beforeCancel(order) {
      if (order.status === 'paid' && order.credit > 0 && balanceOf(order.customer_id) < order.credit) fail('العميل دفع من حساب الأوردر ده — الغي التحصيل الأول من «حسابات العملاء»');
    },
    collectionsOf: (shiftId) => all(`SELECT c.id, c.customer_id, u.name AS customer, c.amount, c.method, c.at, c.by, c.photo ${PAID} AND c.shift_id=? ORDER BY c.id DESC`, shiftId),
    billsOf: (shiftId) => all(`SELECT o.id, u.name AS customer, o.credit AS amount, o.paid_at AS at, o.paid_by AS by ${BILLS} AND o.shift_id=? ORDER BY o.paid_at DESC, o.id DESC`, shiftId),
    collectedBy: (from, to) => all(`SELECT c.method, SUM(c.amount) AS amount ${PAID} AND s.business_date BETWEEN ? AND ? GROUP BY c.method`, from, to),
    given: (from, to) => money(get(`SELECT COALESCE(SUM(o.credit),0) AS v ${BILLS} AND s.business_date BETWEEN ? AND ?`, from, to).v),
    handlers: {
      customers: ['cashier', ({ id } = {}) => {
        const customers = list();
        const out = { customers, owed: money(customers.reduce((t, c) => t + c.balance, 0)), methods: [...METHODS] };
        if (!id) return out;
        find(id);
        let balance = 0;
        const rows = [
          ...all("SELECT id AS orderId, credit AS bill, 0 AS paid, paid_at AS at, paid_by AS by, total, table_no FROM orders WHERE customer_id=? AND credit>0 AND status='paid'", id),
          ...all('SELECT c.id, 0 AS bill, c.amount AS paid, c.at, c.by, c.method, c.photo, c.note, s.closed_at FROM customer_payments c JOIN shifts s ON s.id=c.shift_id WHERE c.customer_id=? AND c.voided=0', id),
        ].sort((a, b) => a.at.localeCompare(b.at) || (a.id || 0) - (b.id || 0))
          .map(({ closed_at, ...r }) => { balance = money(balance + r.bill - r.paid); return { ...r, balance, open: r.id ? !closed_at : false }; }).reverse();
        return { ...out, rows };
      }],
      saveCustomer: ['cashier', (a) => tx(db, () => save(a || {}))],
      deleteCustomer: ['cashier', ({ id }) => tx(db, () => {
        const c = find(id);
        if (get('SELECT 1 FROM orders WHERE customer_id=?', c.id) || get('SELECT 1 FROM customer_payments WHERE customer_id=?', c.id)) fail('العميل ده عليه حسابات متسجلة، فمينفعش يتمسح');
        run('DELETE FROM customers WHERE id=?', c.id);
        log('مسح عميل', c.name);
      })],
      // تحصيل: كل اللي عليه أو جزء منه، وبيدخل درج النهارده
      collectCredit: ['cashier', ({ id, amount, method, photo, note }) => tx(db, () => {
        const c = find(id);
        const value = amountOf(amount, 'المبلغ');
        if (!value) fail('اكتب المبلغ اللي العميل دفعه');
        if (!METHODS.includes(method)) fail('اختار طريقة الدفع');
        const balance = balanceOf(c.id);
        if (value > balance) fail(`المبلغ أكتر من اللي على ${c.name} (${balance})`);
        run('INSERT INTO customer_payments (customer_id, amount, method, shift_id, at, by, photo, note) VALUES (?,?,?,?,?,?,?,?)', c.id, value, method, currentShift().id, stamp(), user().name, payProof(photo, method, 'credit'), clean(note).slice(0, 200));
        log('تحصيل آجل', `${c.name}: ${value} ${method} — الباقي عليه ${money(balance - value)}`);
        return { balance: money(balance - value) };
      })],
      voidCollection: ['cashier', ({ id }) => tx(db, () => {
        const p = get('SELECT c.*, u.name, s.closed_at FROM customer_payments c JOIN customers u ON u.id=c.customer_id JOIN shifts s ON s.id=c.shift_id WHERE c.id=? AND c.voided=0', Number(id) || 0) || fail('التحصيل ده مش موجود أو اتلغى');
        if (p.closed_at) fail('اليوم ده اتقفل، مينفعش يتلغي');
        run('UPDATE customer_payments SET voided=1 WHERE id=?', p.id);
        log('إلغاء تحصيل آجل', `${p.name}: ${p.amount} ${p.method}`);
      })],
    },
  };
};
