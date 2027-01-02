// الأوردرات الملغية: كل أوردر اتلغى، بسببه ومين لغاه، ومراجعته. الوقت والاسم والمراجعة من سجل العمليات نفسه، فالمراجعة هنا وفي «مراجعة عمليات الكاشير» واحدة
module.exports = ({ db, all, run, fail, stamp, tx, user }) => {
  const FROM = 'FROM orders o JOIN audit_log a ON a.id=o.cancel_log WHERE o.status=\'cancelled\'';
  return {
    handlers: {
      cancelledOrders: ['accountant', ({ from, to, pending = false } = {}) => all(`SELECT o.id, o.type, o.table_no, o.waiter, o.created_by, o.created_at, o.paid_at, o.note AS reason, o.cancel_total AS total, a.at, a.user AS by, a.reviewed_by, a.reviewed_at,
        (SELECT GROUP_CONCAT(i.qty || ' × ' || i.name, '، ') FROM order_items i WHERE i.order_id=o.id) AS items, (SELECT COALESCE(SUM(i.sent>0),0) FROM order_items i WHERE i.order_id=o.id) AS sent
        ${FROM} AND a.at BETWEEN ? AND ? || '~' AND (?=0 OR a.reviewed_at IS NULL) ORDER BY a.id DESC LIMIT 1000`, from || '2000-01-01', to || '2999-12-31', pending ? 1 : 0)],
      reviewCancelled: ['accountant', ({ ids }) => tx(db, () => {
        const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
        if (!list.length) fail('اختار الأوردرات اللي راجعتها');
        let reviewed = 0;
        for (const id of list) reviewed += Number(run(`UPDATE audit_log SET reviewed_by=?, reviewed_at=? WHERE reviewed_at IS NULL AND id=(SELECT cancel_log FROM orders WHERE id=? AND status='cancelled')`, user().name, stamp(), id).changes);
        return { reviewed };
      })],
    },
  };
};
