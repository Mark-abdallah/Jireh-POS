// تحويل من خزنة لخزنة: فلوس بتتنقل بين طرق الدفع (كاش الدرج، إنستاباي، …). مش بيع ولا مصروف، فالأرباح مبتتأثرش
const CASH = 'كاش';

module.exports = ({ db, all, get, run, log, fail, money, amountOf, stamp, tx, currentShift, user, can, METHODS, drawerCash }) => {
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  const of = (shiftId) => all('SELECT id, method, to_method, amount, reason, taken_by, at, by FROM transfers WHERE shift_id=? AND voided=0 ORDER BY id DESC', shiftId);
  const sum = (rows) => money(rows.reduce((t, r) => t + r.amount, 0));
  return {
    of,
    cashOf: (rows) => ({ out: sum(rows.filter((r) => r.method === CASH)), in: sum(rows.filter((r) => r.to_method === CASH)) }),
    // rows: الإلكتروني اللي دخل اليوم بكل طريقة. اللي يتحول منها أكتر من اللي دخلها النهارده بيبقى من رصيد أيام فاتت، فمش بينزّل الباقي
    electronic(rows, moved) {
      const left = new Map();
      const add = (method, amount) => { if (method !== CASH) left.set(method, money((left.get(method) || 0) + amount)); };
      for (const r of rows) add(r.method, r.amount);
      for (const r of moved) { add(r.to_method, r.amount); add(r.method, -r.amount); }
      // طريقة رصيدها سالب من غير تحويل (ديبوزيت مردود) بتفضل زي ما هي
      const before = (method) => rows.filter((r) => r.method === method).reduce((t, r) => t + r.amount, 0);
      for (const [method, v] of left) if (v < 0 && moved.some((r) => r.method === method)) left.set(method, Math.min(0, money(before(method))));
      return [...left].map(([method, amount]) => ({ method, amount }));
    },
    handlers: {
      addTransfer: ['cashier', ({ from, to, amount, reason, takenBy }) => tx(db, () => {
        if (!METHODS.includes(from)) fail('اختار الخزنة اللي الفلوس هتطلع منها');
        if (!METHODS.includes(to)) fail('اختار الخزنة اللي الفلوس هتروح لها');
        if (from === to) fail('اختار خزنتين مختلفتين');
        const value = amountOf(amount, 'المبلغ');
        if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
        const why = clean(reason).slice(0, 200) || fail('اكتب سبب التحويل');
        const who = clean(takenBy).slice(0, 60) || fail('اكتب اسم اللي أخد الفلوس');
        if (from === CASH) { const has = drawerCash(); if (value > has) fail(`المبلغ أكتر من اللي في الدرج (${has} ج)`); }
        run('INSERT INTO transfers (shift_id, method, to_method, amount, reason, taken_by, at, by) VALUES (?,?,?,?,?,?,?,?)', currentShift().id, from, to, value, why, who, stamp(), user().name);
        log('تحويل من خزنة لخزنة', `${value} ج من ${from} لـ ${to} — السبب: ${why} — أخد الفلوس: ${who}`);
      })],
      voidTransfer: ['cashier', ({ id }) => tx(db, () => {
        const t = get('SELECT * FROM transfers WHERE id=? AND voided=0', Number(id) || 0) || fail('التحويل ده مش موجود أو اتلغى');
        if (t.shift_id !== currentShift().id) fail('اليوم ده اتقفل، مينفعش يتلغي');
        if (t.by !== user().name && !can('expenses')) fail('تلغي اللي سجلته بس');
        if (t.to_method === CASH) { const has = drawerCash(); if (t.amount > has) fail(`الفلوس دي خرجت من الدرج خلاص — في الدرج ${has} ج بس`); }
        run('UPDATE transfers SET voided=1 WHERE id=?', t.id);
        log('إلغاء تحويل من خزنة لخزنة', `${t.amount} ج من ${t.method} لـ ${t.to_method}`);
      })],
    },
  };
};
