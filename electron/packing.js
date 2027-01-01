// التغليف: الصالة بكوباية داخلية، فالأكواب والأغطية مبتتخصمش مع المشروب.
// ولو العميل عايز ياخد الباقي معاه، الكاشير بيضيف التغليف على الأوردر بصفر وبيتخصم من المخزن.
// ingredients.packing فاضي = تلقائي من الاسم، 1 أو 0 = اختيار صاحب الكافيه
const AUTO = /^(كوب|أكواب|اكواب|غطا|كفر|كب هولدر|(طبق|أطباق|اطباق|علبة|علب|كيس|أكياس|اكياس) تغليف)/;

const { MENU_ORDER } = require('./menu');

module.exports = ({ db, all, get, run, log, fail, tx, money, moveStock, orderFull, currentShift, recipeOf }) => {
  const setting = (key) => get('SELECT value FROM settings WHERE key=?', key)?.value;
  const isPack = (i) => (i.packing === null || i.packing === undefined ? AUTO.test(i.name) : !!i.packing);
  const list = () => all('SELECT id, name, unit, unit_cost AS cost, stock, packing FROM ingredients WHERE gone=0 ORDER BY name').filter(isPack);
  const inside = () => setting('dineInCups') !== '0';

  // الصنف ده في أوردر صالة والكوباية داخلية: التغليف اللي في وصفته ميتحسبش
  // ولو تغليفه متحدد في وصفته: الصالة بتاخد خانة «داخل الكافيه» بس
  const isOwn = (productId) => !!get('SELECT pack_own AS v FROM products WHERE id=?', productId)?.v;
  const skips = (item) => !item.away && !!item.order_id && (inside() || isOwn(item.product_id)) && get('SELECT type FROM orders WHERE id=?', item.order_id)?.type === 'صالة';

  // ---- التغليف التلقائي للتيك أواي: كل منتج في مجموعة، وكل مجموعة ليها تغليفها ----
  const CUP = /^(كوب|أكواب|اكواب)/;
  const inCup = (productId) => all('SELECT i.name FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=?', productId).some((i) => CUP.test(i.name));
  // pack_group فاضي = تلقائي: اللي وصفته فيها كوب يبقى مشروب، والباقي زي أغلب قسمه. صفر = من غير تغليف
  function groupOf(p) {
    if (!p) return 0;
    if (p.pack_group !== null && p.pack_group !== undefined) return p.pack_group;
    if (inCup(p.id)) { const cups = get('SELECT id FROM pack_groups WHERE cups=1'); if (cups) return cups.id; }
    return get('SELECT pack_group AS g FROM products WHERE category=? AND pack_group IS NOT NULL GROUP BY pack_group ORDER BY COUNT(*) DESC LIMIT 1', p.category)?.g || 0;
  }
  // الوصفة نفسها ليها الأولوية، ولو مش متحدد فيها يبقى تغليف المجموعة. dine: للصالة، out: للتيك أواي
  const groupRules = (productId) => all('SELECT g.qty AS need, g.once, g.dine, 1 AS out, i.* FROM pack_group_items g JOIN ingredients i ON i.id=g.ingredient_id WHERE g.group_id=? ORDER BY g.rowid', groupOf(get('SELECT id, category, pack_group FROM products WHERE id=?', productId)));
  const rulesOf = (productId) => (isOwn(productId)
    ? all("SELECT g.qty AS need, g.once, g.place='dine' AS dine, g.place='away' AS out, i.* FROM product_packs g JOIN ingredients i ON i.id=g.ingredient_id WHERE g.product_id=? ORDER BY g.rowid", productId)
    : groupRules(productId));
  const shape = (rules) => rules.map((r) => ({ ingredientId: r.id, qty: r.need, once: !!r.once, dine: !!r.dine, away: !!r.out }));

  // حفظ الخانتين مع الوصفة. packs: undefined = سيبه زي ما هو، null = رجّعه تلقائي، { dine, away } = المكتوب بالظبط
  // الكوب (واللي كان في الوصفة) بيفضل من مكوناتها، علشان تكلفة المنتج والتسعير يفضلوا مظبوطين
  function ownPacks(productId, packs, rows) {
    if (packs === undefined) return rows;
    const before = new Set(all('SELECT ingredient_id AS id FROM recipes WHERE product_id=?', productId).map((r) => r.id));
    run('DELETE FROM product_packs WHERE product_id=?', productId);
    run('UPDATE products SET pack_own=? WHERE id=?', packs ? 1 : 0, productId);
    if (!packs) return rows;
    const clean = (list) => {
      const seen = new Set();
      return (list || []).map((p) => {
        const ing = get('SELECT * FROM ingredients WHERE id=?', Number(p.ingredientId));
        if (!ing || !isPack(ing)) fail('اختار التغليف في كل سطر');
        if (seen.has(ing.id)) fail(`${ing.name} مكرر في نفس الخانة`);
        seen.add(ing.id);
        const qty = Number(p.qty);
        if (!(qty > 0) || qty > 99) fail(`عدد ${ing.name} لازم يكون من 1 لـ 99`);
        return { id: ing.id, name: ing.name, qty, once: p.once ? 1 : 0 };
      });
    };
    const away = clean(packs.away);
    const dine = clean(packs.dine);
    const put = (place, p) => run('INSERT INTO product_packs (product_id, place, ingredient_id, qty, once) VALUES (?,?,?,?,?)', productId, place, p.id, p.qty, p.once);
    for (const p of dine) put('dine', p);
    const own = [];
    for (const p of away) if (!p.once && (before.has(p.id) || CUP.test(p.name)) && !rows.some(([id]) => id === p.id)) own.push([p.id, p.qty]); else put('away', p);
    return [...rows, ...own];
  }
  // total = كمية للسطر كله مهما كان العدد: اللي «مرة للأوردر» بيتحسب على أول صنف محتاجه
  // away: احسبها كأن الأوردر تيك أواي (العميل غيّر رأيه)
  function wraps(item) {
    if (!item.product_id || item.special || item.pack_id || item.for_item) return []; // الإضافة بتتغلف مع صنفها
    if (!item.away && !item.order_id) return [];
    // الصالة: اللي متعلّم «والصالة» بس، زي الكفر مع الحلويات
    const table = !item.away && get('SELECT type FROM orders WHERE id=?', item.order_id)?.type === 'صالة';
    const rules = (productId) => rulesOf(productId).filter((r) => (table ? r.dine : r.out));
    return rules(item.product_id).flatMap(({ need, once, dine, ...ing }) => {
      if (!once) return [{ ...ing, qty: need }];
      if (item.away) return [{ ...ing, qty: need, total: need }]; // الشاشة بتجمعها مرة واحدة
      if (!item.id) return [];
      const first = all('SELECT id, product_id FROM order_items WHERE order_id=? AND special=0 AND pack_id IS NULL AND for_item IS NULL ORDER BY id', item.order_id).find((x) => rules(x.product_id).some((r) => r.once && r.id === ing.id));
      return first?.id === item.id ? [{ ...ing, qty: need, total: need }] : [];
    });
  }
  const amount = (ing, item) => ing.total ?? ing.qty * item.qty;
  const packsOf = (items) => {
    const sum = new Map();
    for (const item of items) for (const g of recipeOf(item)) if (isPack(g)) sum.set(g.id, { name: g.name, qty: (sum.get(g.id)?.qty || 0) + amount(g, item) });
    return sum;
  };
  // للكاشير: التغليف اللي هيتخصم لوحده
  const autoOf = (order) => [...packsOf(order.items.filter((i) => !i.pack_id && !i.special)).values()];

  // أصناف الترابيزة اللي ممكن تتغلف، وأدوات الواحد من كل صنف زي ما لو كان تيك أواي
  function forOrder({ orderId }) {
    const order = orderFull(orderId);
    const has = new Set(order.items.filter((i) => i.pack_id).map((i) => i.pack_id));
    const lines = order.type !== 'صالة' ? [] : order.items.filter((i) => !i.pack_id && !i.special && !i.for_item).map((i) => {
      const one = { ...i, qty: 1 };
      const taken = new Set(recipeOf(one).filter(isPack).map((g) => g.id)); // اللي الصالة أصلاً بتخصمه، زي الكفر
      return { itemId: i.id, name: i.name, options: i.options, left: i.qty - i.packed, packed: i.packed,
        packs: recipeOf({ ...one, away: true }).filter((g) => isPack(g) && !taken.has(g.id) && !(g.total && has.has(g.id))).map((g) => ({ id: g.id, qty: Math.ceil(amount(g, one)), once: !!g.total })) };
    });
    return { type: order.type, status: order.status, auto: autoOf(order), lines, items: list().map((i) => ({ id: i.id, name: i.name, stock: i.stock })) };
  }

  // الأوردر المفتوح: بيتخصم مع الدفع. والمدفوع النهارده: بيتخصم حالاً
  const addPacking = ({ orderId, items = [], lines = [] }) => tx(db, () => {
    const order = get('SELECT * FROM orders WHERE id=?', orderId) || fail('الأوردر مش موجود');
    const paid = order.status === 'paid';
    if (!paid && order.status !== 'open') fail('الأوردر مش مفتوح');
    if (paid && order.shift_id !== currentShift().id) fail('اليوم ده اتقفل، مينفعش يتضاف عليه تغليف');
    if (!get('SELECT 1 FROM order_items WHERE order_id=? AND pack_id IS NULL', orderId)) fail('ضيف أصناف الأوردر الأول');
    const added = [];
    // lines: الأصناف اللي العميل عايز يغلفها، علشان المطبخ يعرف يغلف إيه
    const wrap = [];
    const packs = new Map(lines.length ? forOrder({ orderId }).lines.map((l) => [l.itemId, l.packs]) : []);
    for (const l of lines) {
      const n = Number(l.qty);
      if (!n) continue;
      const item = get('SELECT * FROM order_items WHERE id=? AND order_id=? AND pack_id IS NULL AND for_item IS NULL', Number(l.itemId), orderId) || fail('الصنف ده مش موجود في الأوردر — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
      if (!Number.isInteger(n) || n < 0 || n > item.qty - item.packed) fail(`${item.name}: الباقي للتغليف ${item.qty - item.packed} بس`);
      run('UPDATE order_items SET packed=packed+? WHERE id=?', n, item.id);
      wrap.push({ qty: n, name: `غلف: ${item.name}`, options: item.options, note: item.note, pack_id: -1, need: (packs.get(item.id) || []).map((p) => ({ id: p.id, qty: p.once ? p.qty : p.qty * n })) });
    }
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
    if (!added.length && !wrap.length) fail('علّم على الأصناف اللي تتغلف أو اكتب عدد التغليف');
    log('تغليف', `أوردر ${orderId}${order.table_no ? ` (ترابيزة ${order.table_no})` : ''}: ${[...wrap, ...added].map((i) => `${i.name.replace(/^تغليف: /, '')} × ${i.qty}`).join('، ')}`);
    // تيكت المطبخ: كل صنف وتحته أدواته، واللي الكاشير زوّده بإيده لوحده في الآخر
    const left = new Map();
    for (const i of added) left.set(i.pack_id, { name: i.name.replace('تغليف: ', ''), unit: get('SELECT unit FROM ingredients WHERE id=?', i.pack_id).unit || '', qty: (left.get(i.pack_id)?.qty || 0) + i.qty });
    const ticket = wrap.map(({ need, ...row }) => ({ ...row, ingredients: need.flatMap((p) => {
      const tool = left.get(p.id);
      const qty = Math.min(p.qty, tool?.qty || 0);
      if (!qty) return [];
      tool.qty -= qty;
      return [{ name: tool.name, unit: tool.unit, qty }];
    }) }));
    const rest = [...left.values()].filter((t) => t.qty > 0);
    if (rest.length) ticket.push({ name: wrap.length ? 'تغليف زيادة' : 'تغليف', pack_id: -1, ingredients: rest });
    return { order: orderFull(orderId), items: ticket };
  });

  return {
    isPack, skips, wraps, amount, autoOf, ownPacks,
    handlers: {
      packing: ['cashier', forOrder],
      addPacking: ['cashier', addPacking],
      // للوصفات: كل منتج بياخد إيه في التيك أواي وإيه في الترابيزة
      packingRecipes: ['accountant', () => ({ inside: inside(), ids: list().map((i) => i.id), own: all('SELECT id FROM products WHERE pack_own=1').map((p) => p.id),
        auto: Object.fromEntries(all('SELECT id FROM products WHERE pack_own=1').map((p) => [p.id, shape(groupRules(p.id))])),
        rules: Object.fromEntries(all('SELECT id FROM products').map((p) => [p.id, shape(rulesOf(p.id))]).filter(([, r]) => r.length)) })],
      packingSetup: ['accountant', () => ({ inside: inside(),
        groups: all('SELECT id, name, cups FROM pack_groups ORDER BY id').map((g) => ({ ...g, cups: !!g.cups, items: all('SELECT ingredient_id AS id, qty, once, dine FROM pack_group_items WHERE group_id=? ORDER BY rowid', g.id).map((i) => ({ ...i, once: !!i.once, dine: !!i.dine })) })),
        products: all('SELECT id, name, category, pack_group, pack_own FROM products WHERE active=1 ORDER BY ' + MENU_ORDER).map((p) => ({ id: p.id, name: p.name, category: p.category, group: groupOf(p), own: !!p.pack_own })),
        rows: list().map((i) => ({ ...i, used: -get("SELECT COALESCE(SUM(qty),0) AS q FROM stock_moves WHERE ingredient_id=? AND order_id IS NOT NULL AND at >= date('now','localtime','-30 days')", i.id).q })),
        others: all('SELECT id, name, unit, packing FROM ingredients WHERE gone=0 ORDER BY name').filter((i) => !isPack(i)).map(({ id, name, unit }) => ({ id, name, unit })) })],
      // ids: كل الخامات اللي تعتبر تغليف
      savePacking: ['accountant', ({ inside: on, ids = [] }) => tx(db, () => {
        const wanted = new Set(ids.map(Number));
        for (const id of wanted) get('SELECT 1 FROM ingredients WHERE id=?', id) || fail('الخامة مش موجودة');
        run("INSERT INTO settings VALUES ('dineInCups',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", on ? '1' : '0');
        for (const i of all('SELECT id, name, packing FROM ingredients')) if (isPack(i) !== wanted.has(i.id)) run('UPDATE ingredients SET packing=? WHERE id=?', wanted.has(i.id) ? 1 : 0, i.id);
        for (const g of all('SELECT DISTINCT ingredient_id AS id FROM pack_group_items')) if (!wanted.has(g.id)) run('DELETE FROM pack_group_items WHERE ingredient_id=?', g.id);
        for (const g of all('SELECT DISTINCT ingredient_id AS id FROM product_packs')) if (!wanted.has(g.id)) run('DELETE FROM product_packs WHERE ingredient_id=?', g.id);
        log('إعدادات التغليف', `${on ? 'الصالة بكوباية داخلية' : 'الصالة بتخصم الكوباية'} — ${list().map((i) => i.name).join('، ')}`);
      })],
      // groups: [{ id, name, items: [{ id, qty, once }] }] واللي مش فيهم بيتمسح. products: { رقم المنتج: رقم المجموعة أو صفر }
      savePackRules: ['accountant', ({ groups = [], products = {} }) => tx(db, () => {
        const old = all('SELECT id FROM pack_groups').map((g) => g.id);
        const ids = new Map([['0', 0]]);
        const names = new Set();
        for (const g of groups) {
          const name = String(g.name || '').trim().slice(0, 40);
          if (!name) fail('اكتب اسم كل مجموعة تغليف');
          if (names.has(name)) fail(`مجموعة ${name} مكررة`);
          names.add(name);
          let id = Number(g.id);
          if (old.includes(id)) run('UPDATE pack_groups SET name=? WHERE id=?', name, id);
          else id = Number(run('INSERT INTO pack_groups (name) VALUES (?)', name).lastInsertRowid);
          ids.set(String(g.id), id);
          run('DELETE FROM pack_group_items WHERE group_id=?', id);
          for (const i of g.items || []) {
            const ing = get('SELECT * FROM ingredients WHERE id=?', Number(i.id));
            if (!ing || !isPack(ing)) fail('التغليف ده مش موجود — حدّث الصفحة');
            const qty = Number(i.qty);
            if (!Number.isInteger(qty) || qty < 1 || qty > 99) fail(`عدد ${ing.name} لازم يكون رقم صحيح من 1 لـ 99`);
            if (run('INSERT OR IGNORE INTO pack_group_items (group_id, ingredient_id, qty, once, dine) VALUES (?,?,?,?,?)', id, ing.id, qty, i.once ? 1 : 0, i.dine ? 1 : 0).changes === 0) fail(`${ing.name} مكرر في ${name}`);
          }
        }
        for (const id of old) if (![...ids.values()].includes(id)) {
          run('UPDATE products SET pack_group=0 WHERE pack_group=?', id);
          run('DELETE FROM pack_group_items WHERE group_id=?', id);
          run('DELETE FROM pack_groups WHERE id=?', id);
        }
        for (const [productId, group] of Object.entries(products)) {
          if (!ids.has(String(group))) fail('مجموعة التغليف مش موجودة — حدّث الصفحة');
          // اختيار المجموعة من هنا بيلغي اللي متحدد في الوصفة
          run('UPDATE products SET pack_group=?, pack_own=0 WHERE id=?', ids.get(String(group)), Number(productId));
          run('DELETE FROM product_packs WHERE product_id=?', Number(productId));
        }
        log('التغليف التلقائي', [...names].join('، ') + (Object.keys(products).length ? ` — اتعدل ${Object.keys(products).length} منتج` : ''));
      })],
    },
  };
};
