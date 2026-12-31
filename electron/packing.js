// التغليف: الصالة بكوباية داخلية، فالأكواب والأغطية مبتتخصمش مع المشروب.
// ولو العميل عايز ياخد الباقي معاه، الكاشير بيضيف التغليف على الأوردر بصفر وبيتخصم من المخزن.
// ingredients.packing فاضي = تلقائي من الاسم، 1 أو 0 = اختيار صاحب الكافيه
const AUTO = /^(كوب|أكواب|اكواب|غطا|كفر|(طبق|أطباق|اطباق|علبة|علب|كيس|أكياس|اكياس) تغليف)/;

module.exports = ({ db, all, get, run, log, fail, tx, money, moveStock, orderFull, currentShift, recipeOf }) => {
  const setting = (key) => get('SELECT value FROM settings WHERE key=?', key)?.value;
  const isPack = (i) => (i.packing === null || i.packing === undefined ? AUTO.test(i.name) : !!i.packing);
  const list = () => all('SELECT id, name, unit, unit_cost AS cost, stock, packing FROM ingredients ORDER BY name').filter(isPack);
  const inside = () => setting('dineInCups') !== '0';

  // الصنف ده في أوردر صالة والكوباية داخلية: التغليف اللي في وصفته ميتحسبش
  const skips = (item) => !!item.order_id && inside() && get('SELECT type FROM orders WHERE id=?', item.order_id)?.type === 'صالة';

  // المقترح = تغليف وصفات الأوردر ناقص اللي اتضاف قبل كده
  function forOrder({ orderId }) {
    const order = orderFull(orderId);
    const want = new Map();
    const add = (id, n) => want.set(id, (want.get(id) || 0) + n);
    if (order.type === 'صالة' && inside()) for (const item of order.items) {
      if (!item.pack_id && !item.special) for (const g of recipeOf({ ...item, order_id: null })) if (isPack(g)) add(g.id, Math.ceil(g.qty * item.qty));
    }
    for (const item of order.items) if (item.pack_id) add(item.pack_id, -item.qty);
    return { type: order.type, status: order.status, items: list().map((i) => ({ id: i.id, name: i.name, stock: i.stock, suggest: Math.max(0, want.get(i.id) || 0) })) };
  }

  // الأوردر المفتوح: بيتخصم مع الدفع. والمدفوع النهارده: بيتخصم حالاً
  const addPacking = ({ orderId, items = [] }) => tx(db, () => {
    const order = get('SELECT * FROM orders WHERE id=?', orderId) || fail('الأوردر مش موجود');
    const paid = order.status === 'paid';
    if (!paid && order.status !== 'open') fail('الأوردر مش مفتوح');
    if (paid && order.shift_id !== currentShift().id) fail('اليوم ده اتقفل، مينفعش يتضاف عليه تغليف');
    if (!get('SELECT 1 FROM order_items WHERE order_id=? AND pack_id IS NULL', orderId)) fail('ضيف أصناف الأوردر الأول');
    const added = [];
    for (const l of items) {
      const qty = Number(l.qty);
      if (!qty) continue;
      if (!Number.isInteger(qty) || qty < 0 || qty > 999) fail('عدد التغليف لازم يكون رقم صحيح من 1 لـ 999');
      const ing = get('SELECT * FROM ingredients WHERE id=?', Number(l.id));
      if (!ing || !isPack(ing)) fail('التغليف ده مش موجود — حدّث الصفحة');
      const id = Number(run("INSERT INTO order_items (order_id, product_id, name, price, qty, options, sent, pack_id) VALUES (?,0,?,0,?,'',1,?)", orderId, `تغليف: ${ing.name}`, qty, ing.id).lastInsertRowid);
      if (paid) {
        const cost = money(ing.unit_cost * qty);
        moveStock(ing.id, -qty, { orderId });
        run('UPDATE order_items SET cost=? WHERE id=?', cost, id);
        run('UPDATE orders SET cost=ROUND(cost+?,2) WHERE id=?', cost, orderId);
      }
      added.push(get('SELECT id, order_id, name, qty, options, note, pack_id FROM order_items WHERE id=?', id));
    }
    if (!added.length) fail('اكتب عدد التغليف');
    log('تغليف', `أوردر ${orderId}${order.table_no ? ` (ترابيزة ${order.table_no})` : ''}: ${added.map((i) => `${i.name.replace('تغليف: ', '')} × ${i.qty}`).join('، ')}`);
    return { order: orderFull(orderId), items: added };
  });

  return {
    isPack, skips,
    handlers: {
      packing: ['cashier', forOrder],
      addPacking: ['cashier', addPacking],
      packingSetup: ['accountant', () => ({ inside: inside(),
        rows: list().map((i) => ({ ...i, used: -get("SELECT COALESCE(SUM(qty),0) AS q FROM stock_moves WHERE ingredient_id=? AND order_id IS NOT NULL AND at >= date('now','localtime','-30 days')", i.id).q })),
        others: all('SELECT id, name, unit, packing FROM ingredients ORDER BY name').filter((i) => !isPack(i)).map(({ id, name, unit }) => ({ id, name, unit })) })],
      // ids: كل الخامات اللي تعتبر تغليف
      savePacking: ['accountant', ({ inside: on, ids = [] }) => tx(db, () => {
        const wanted = new Set(ids.map(Number));
        for (const id of wanted) get('SELECT 1 FROM ingredients WHERE id=?', id) || fail('الخامة مش موجودة');
        run("INSERT INTO settings VALUES ('dineInCups',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", on ? '1' : '0');
        for (const i of all('SELECT id, name, packing FROM ingredients')) if (isPack(i) !== wanted.has(i.id)) run('UPDATE ingredients SET packing=? WHERE id=?', wanted.has(i.id) ? 1 : 0, i.id);
        log('إعدادات التغليف', `${on ? 'الصالة بكوباية داخلية' : 'الصالة بتخصم الكوباية'} — ${list().map((i) => i.name).join('، ')}`);
      })],
    },
  };
};
