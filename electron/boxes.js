// إجمالي الخزن: كل خزنة فيها كام دلوقتي. الخزن هي طرق الدفع، والكاش خزنتين: الدرج، وكاش بره الدرج (اللي اتقفل عليه في الأيام اللي فاتت)
const CASH = 'كاش';
const DRAWER = 'drawer';
const SAFE = 'safe';

// كل حركة فلوس في البرنامج: خزنة، مبلغ (بالسالب لو خارج)، وقت، إيه، تفاصيل، مين، واليوم
const MOVES = `
  SELECT CASE p.method WHEN '${CASH}' THEN 'drawer' ELSE p.method END AS box, p.amount AS amount, o.paid_at AS at, 'مبيعات' AS what, 'أوردر #' || o.id AS note, o.paid_by AS by, o.shift_id AS day
    FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.status='paid'
  UNION ALL SELECT CASE d.method WHEN '${CASH}' THEN 'drawer' ELSE d.method END, d.amount, d.at, CASE WHEN d.amount<0 THEN 'ديبوزيت مردود' ELSE 'ديبوزيت حجز' END, e.customer, d.by, d.shift_id
    FROM event_deposits d JOIN events e ON e.id=d.event_id WHERE d.voided=0
  UNION ALL SELECT CASE c.method WHEN '${CASH}' THEN 'drawer' ELSE c.method END, c.amount, c.at, 'تحصيل آجل', u.name, c.by, c.shift_id
    FROM customer_payments c JOIN customers u ON u.id=c.customer_id WHERE c.voided=0
  UNION ALL SELECT CASE method WHEN '${CASH}' THEN 'drawer' ELSE method END, -amount, at, 'تحويل لخزنة تانية', to_method || ' — ' || reason, by, shift_id FROM transfers WHERE voided=0
  UNION ALL SELECT CASE to_method WHEN '${CASH}' THEN 'drawer' ELSE to_method END, amount, at, 'تحويل من خزنة تانية', method || ' — ' || reason, by, shift_id FROM transfers WHERE voided=0
  UNION ALL SELECT CASE WHEN method<>'${CASH}' THEN method WHEN from_drawer=1 THEN 'drawer' ELSE 'safe' END, -amount, at, CASE WHEN is_purchase=1 THEN 'مشتريات' ELSE 'مصروف' END, category || CASE WHEN COALESCE(supplier,'')<>'' THEN ' — ' || supplier ELSE '' END, by, shift_id
    FROM expenses WHERE voided=0
  UNION ALL SELECT 'drawer', -amount, at, 'مسحوبات صاحب الكافيه', details, by, shift_id FROM owner_draws WHERE voided=0 AND kind='مسحوبات شخصية'
  UNION ALL SELECT 'drawer', opening_cash, opened_at, 'عهدة أول اليوم', business_date, opened_by, id FROM shifts WHERE opening_cash<>0
  UNION ALL SELECT 'safe', -opening_cash, opened_at, 'عهدة راحت للدرج', business_date, opened_by, id FROM shifts WHERE opening_cash<>0
  UNION ALL SELECT 'safe', actual_cash, closed_at, 'كاش التقفيل', business_date, closed_by, id FROM shifts WHERE closed_at IS NOT NULL AND actual_cash<>0`;

module.exports = ({ db, all, get, run, log, fail, money, stamp, amountOf, tx, currentShift, user, methodsWithin }) => {
  const sumOf = (box) => money(get(`SELECT SUM(amount) AS v FROM (${MOVES}) WHERE box=?`, box).v);
  const lastSet = (box) => get('SELECT amount, diff, at, by FROM box_counts WHERE method=? ORDER BY id DESC LIMIT 1', box) || null;
  const electronic = () => methodsWithin(all('SELECT DISTINCT method FROM box_counts UNION SELECT DISTINCT method FROM payments')).filter((m) => m !== CASH);
  const known = (box) => (box === DRAWER || box === SAFE || electronic().includes(box) ? box : fail('الخزنة دي مش موجودة — حدّث الصفحة'));
  function boxes() {
    const shift = currentShift();
    const sums = new Map(all(`SELECT box, SUM(amount) AS total, SUM(CASE WHEN day=? THEN amount END) AS today,
      SUM(CASE WHEN day=? AND amount>0 THEN amount END) AS came, SUM(CASE WHEN day=? AND amount<0 THEN -amount END) AS went FROM (${MOVES}) GROUP BY box`, shift.id, shift.id, shift.id).map((r) => [r.box, r]));
    const rows = [DRAWER, SAFE, ...electronic()].map((box) => {
      const s = sums.get(box) || {};
      const set = box === DRAWER ? null : lastSet(box);
      // الدرج بيبدأ من جديد كل يوم بالعهدة، والباقي رصيده مستمر
      return { box, balance: money(box === DRAWER ? s.today : (s.total || 0) + (set?.diff || 0)), came: money(s.came), went: money(s.went), set };
    });
    return { day: shift.business_date, total: money(rows.reduce((t, r) => t + r.balance, 0)), rows };
  }
  return {
    handlers: {
      boxes: ['accountant', boxes],
      boxMoves: ['accountant', ({ box }) => {
        const shift = known(box) === DRAWER ? currentShift().id : null;
        const moves = all(`SELECT amount, at, what, note, by FROM (${MOVES}) WHERE box=? ${shift ? 'AND day=?' : ''} ORDER BY at DESC LIMIT 60`, box, ...(shift ? [shift] : []));
        const sets = all("SELECT diff - COALESCE((SELECT b.diff FROM box_counts b WHERE b.method=c.method AND b.id<c.id ORDER BY b.id DESC LIMIT 1), 0) AS amount, at, 'ظبط الرصيد' AS what, note, by FROM box_counts c WHERE method=? ORDER BY id DESC LIMIT 60", box);
        return [...moves, ...sets].map((m) => ({ ...m, amount: money(m.amount) })).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 60);
      }],
      // الرصيد الفعلي اللي في الخزنة دلوقتي: الحركات بعده بتزود وتنقص عليه
      setBox: ['accountant', ({ box, amount, note }) => tx(db, () => {
        if (known(box) === DRAWER) fail('الدرج بيتجرد وقت التقفيل، والعهدة من شاشة الدرج');
        if (String(amount ?? '').trim() === '') fail('اكتب الرصيد الفعلي');
        const value = amountOf(amount, 'الرصيد الفعلي');
        const before = money(sumOf(box) + (lastSet(box)?.diff || 0));
        run('INSERT INTO box_counts (method, amount, diff, note, at, by) VALUES (?,?,?,?,?,?)', box, value, money(value - sumOf(box)), String(note || '').trim().slice(0, 200), stamp(), user().name);
        log('ظبط رصيد خزنة', `${box === SAFE ? 'كاش بره الدرج' : box}: ${before} ← ${value}${note ? ` — ${String(note).trim().slice(0, 200)}` : ''}`);
      })],
    },
  };
};
