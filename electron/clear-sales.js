// مسح عمليات البيع بس: الأوردرات بخصوماتها وضيافتها والملغي والمرتجع منها، وطلبات العملاء وتقييماتهم، وآجل العملاء وتحصيله.
// المشتريات والمصروفات والمرتبات والحضور والهالك والجرد والحجوزات وسجل العمليات مبيتلمسوش
const { tx } = require('./db');

const money = (n) => Math.round(n * 100) / 100;

module.exports = (db) => {
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const get = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const count = (sql) => get(`SELECT COUNT(*) AS n FROM ${sql}`).n;

  const summary = () => ({
    orders: count('orders'), paid: count("orders WHERE status='paid'"), open: count("orders WHERE status IN ('open','hosp') AND (event_main=1 OR EXISTS (SELECT 1 FROM order_items WHERE order_id=orders.id))"),
    cancelled: count("orders WHERE status='cancelled'"), total: money(get("SELECT COALESCE(SUM(total),0) AS v FROM orders WHERE status='paid'").v),
    discount: money(get("SELECT COALESCE(SUM(discount),0) AS v FROM orders WHERE status='paid'").v),
    owed: money(get("SELECT (SELECT COALESCE(SUM(credit),0) FROM orders WHERE status='paid') - (SELECT COALESCE(SUM(amount),0) FROM customer_payments WHERE voided=0) AS v").v),
    reviews: count('reviews'), from: get('SELECT MIN(created_at) AS v FROM orders').v, to: get('SELECT MAX(created_at) AS v FROM orders').v,
  });

  const clear = () => tx(db, () => {
    const was = summary();
    // الخامات ترجع للمخزن. اللي اتباع قبل آخر جرد للخامة مبيرجعش: الجرد كتب الرصيد الفعلي خلاص
    run(`UPDATE ingredients SET stock = ROUND(stock - (SELECT COALESCE(SUM(m.qty),0) FROM stock_moves m WHERE m.ingredient_id=ingredients.id AND m.order_id IS NOT NULL
      AND m.at > COALESCE((SELECT MAX(c.at) FROM stock_counts c WHERE c.ingredient_id=ingredients.id), '')), 6)
      WHERE id IN (SELECT ingredient_id FROM stock_moves WHERE order_id IS NOT NULL)`);
    run('DELETE FROM stock_moves WHERE order_id IS NOT NULL');
    // الأيام المقفولة: فلوس البيع بتطلع من المفروض والفعلي مع بعض، فالعجز والزيادة بيفضلوا زي ما اتسجلوا
    const took = (shift, cash) => get(`SELECT (SELECT COALESCE(SUM(p.amount),0) FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.shift_id=? AND o.status='paid' AND (p.method='كاش')=?)
      + (SELECT COALESCE(SUM(amount),0) FROM customer_payments WHERE shift_id=? AND voided=0 AND (method='كاش')=?) AS v`, shift, cash, shift, cash).v;
    for (const s of all('SELECT * FROM shifts WHERE closed_at IS NOT NULL')) {
      const cash = took(s.id, 1); const electronic = took(s.id, 0);
      if (cash || electronic) run("UPDATE shifts SET expected_cash=ROUND(expected_cash-?,2), actual_cash=ROUND(actual_cash-?,2), expected_electronic=ROUND(expected_electronic-?,2), actual_electronic=ROUND(actual_electronic-?,2), cash_count='[]' WHERE id=?", cash, cash, electronic, electronic, s.id);
    }
    for (const t of ['order_items', 'payments', 'customer_payments', 'guest_requests', 'review_scores', 'reviews', 'orders']) run(`DELETE FROM ${t}`);
    // يوم مقفول مكانش فيه غير بيع: بيتشال. أي يوم عليه حاجة تانية بيفضل
    const tables = all("SELECT name FROM sqlite_master WHERE type='table'").map((t) => t.name).filter((t) => t !== 'orders' && all(`PRAGMA table_info(${t})`).some((c) => c.name === 'shift_id'));
    const used = [...tables.map((t) => `SELECT shift_id FROM ${t} WHERE shift_id IS NOT NULL`), 'SELECT kept_shift FROM events WHERE kept_shift IS NOT NULL'].join(' UNION ');
    run(`DELETE FROM shifts WHERE closed_at IS NOT NULL AND id NOT IN (${used})`);
    return was;
  });
  return { summary, clear };
};
