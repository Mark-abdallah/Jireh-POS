// طلبات الموردين: أي خامة وصلت لحد الطلب بتتحط تحت المورد اللي بتيجي منه، بكمية متقلش عن أقل كمية بيبعتها
module.exports = ({ all, get, run, log, fail, money, amountOf, stamp, localDate, tx, user }) => {
  const setting = (key, fallback) => { const v = get('SELECT value FROM settings WHERE key=?', key)?.value; return v === undefined || v === '' ? fallback : v; };
  const put = (key, value) => run('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(value));
  const cycleDays = () => Number(setting('orderCycleDays', 7));
  const day = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const wait = (weekday) => (weekday === null ? null : (weekday - new Date(`${localDate()}T12:00:00`).getDay() + 7) % 7);

  // متوسط الاستهلاك في اليوم من آخر 28 يوم (بيع وتحضيرات وهالك). أقل من أسبوع بيتحسب أسبوع علشان يوم زحمة ميكبرش الرقم
  function dailyUsage() {
    const from = new Date(`${localDate()}T12:00:00`);
    from.setDate(from.getDate() - 27);
    const start = from.toLocaleDateString('en-CA');
    const W = 'FROM stock_moves WHERE purchase_id IS NULL AND invoice_id IS NULL AND at >= ?';
    const first = get(`SELECT MIN(substr(at,1,10)) AS d ${W}`, start).d;
    if (!first) return new Map();
    const days = Math.max(7, Math.round((Date.parse(localDate()) - Date.parse(first)) / 86400000) + 1);
    return new Map(all(`SELECT ingredient_id AS id, -SUM(qty) AS used ${W} GROUP BY +ingredient_id`, start).map((r) => [r.id, Math.max(0, r.used) / days]));
  }

  const openLines = () => all(`SELECT l.*, o.supplier_id, o.at, o.by FROM supply_lines l JOIN supply_orders o ON o.id=l.order_id WHERE o.cancelled=0 AND l.received IS NULL ORDER BY o.id, l.id`);

  // الكمية المقترحة: ترجع الرصيد فوق حد الطلب وتكفي لحد الطلبية الجاية، بمضاعفات أقل كمية
  function suggest(i, usage, cycle) {
    const need = Math.max(0, i.reorder_level + usage * cycle - i.stock);
    if (i.min_order > 0) return money(Math.max(1, Math.ceil(money(need) / i.min_order)) * i.min_order);
    return Math.ceil(need) || Math.ceil(i.reorder_level);
  }

  function list() {
    const usage = dailyUsage();
    const cycle = cycleDays();
    const asked = new Set(openLines().map((l) => l.ingredient_id));
    const made = new Set(all('SELECT ingredient_id AS id FROM preps').map((r) => r.id));
    return all('SELECT id, name, unit, stock, reorder_level, min_order, supplier_id, unit_cost FROM ingredients WHERE gone=0 ORDER BY name').map((i) => {
      const weekly = money((usage.get(i.id) || 0) * 7);
      const low = i.reorder_level > 0 && i.stock <= i.reorder_level;
      const soon = i.reorder_level > 0 && !low && i.stock - (usage.get(i.id) || 0) * cycle <= i.reorder_level;
      return { ...i, weekly, low, soon, made: made.has(i.id), asked: asked.has(i.id), qty: low || soon ? suggest(i, usage.get(i.id) || 0, cycle) : 0 };
    });
  }

  const suppliers = () => [...all('SELECT id, name, phone, order_day FROM suppliers ORDER BY name').map((s) => ({ ...s, order_day: day(s.order_day) })),
    { id: null, name: 'توريد عام', phone: '', order_day: day(setting('generalOrderDay', '')) }].map((s) => ({ ...s, wait: wait(s.order_day) }));

  function needed() {
    const items = list().filter((i) => (i.low || i.soon) && !i.asked && !i.made);
    return suppliers().map((s) => ({ ...s, items: items.filter((i) => (i.supplier_id ?? null) === s.id) })).filter((s) => s.items.length);
  }

  const weekday = (v) => { const d = day(v); if (d !== null && !(Number.isInteger(d) && d >= 0 && d <= 6)) fail('اختار يوم الطلبية من القايمة'); return d; };
  const supplierOf = (id) => (id ? (get('SELECT * FROM suppliers WHERE id=?', Number(id)) || fail('اختار المورد من القايمة الأول')) : null);

  const self = {
    // الخامة وصلت بفاتورة: بتتشال من أقدم طلبية مستنياها. ولو الفاتورة اتلغت بترجع مستنية
    received(ingredientId, ref) {
      run(`UPDATE supply_lines SET received=? WHERE id=(SELECT l.id FROM supply_lines l JOIN supply_orders o ON o.id=l.order_id WHERE o.cancelled=0 AND l.received IS NULL AND l.ingredient_id=? ORDER BY l.id LIMIT 1)`, ref, ingredientId);
    },
    returned(ref) { run('UPDATE supply_lines SET received=NULL WHERE received=?', ref); },
    // الموردين اللي النهارده ميعاد طلبيتهم وعندهم خامات وصلت لحد الطلب
    dueToday: () => needed().filter((s) => s.wait === 0).map((s) => ({ ...s, items: s.items.filter((i) => i.low) })).filter((s) => s.items.length),
    // بيانات الطلب على الخامة: المكتوب بس هو اللي بيتغير
    rules(id, { min_order, supplier_id, reorder_level }) {
      const was = get('SELECT * FROM ingredients WHERE id=?', id) || fail('الخامة مش موجودة — ممكن تكون اتمسحت، حدّث الصفحة');
      const next = {
        reorder: reorder_level === undefined ? was.reorder_level : amountOf(reorder_level || 0, `حد الطلب لـ ${was.name}`),
        min: min_order === undefined ? was.min_order : amountOf(min_order || 0, `أقل كمية للطلب من ${was.name}`),
        supplier: supplier_id === undefined ? was.supplier_id : supplierOf(supplier_id)?.id ?? null,
      };
      if (next.reorder === was.reorder_level && next.min === was.min_order && next.supplier === was.supplier_id) return false;
      run('UPDATE ingredients SET reorder_level=?, min_order=?, supplier_id=? WHERE id=?', next.reorder, next.min, next.supplier, id);
      const name = (s) => (s ? get('SELECT name FROM suppliers WHERE id=?', s)?.name : 'توريد عام');
      log('بيانات طلب خامة', [`${was.name}:`, next.reorder !== was.reorder_level && `حد الطلب ${was.reorder_level} ← ${next.reorder}`, next.min !== was.min_order && `أقل كمية ${was.min_order} ← ${next.min}`, next.supplier !== was.supplier_id && `المورد ${name(was.supplier_id)} ← ${name(next.supplier)}`].filter(Boolean).join(' '));
      return true;
    },
    handlers: {
      supplierList: ['accountant', () => all('SELECT id, name FROM suppliers ORDER BY name')],
      supplyOrders: ['accountant', () => {
        const items = list();
        const lines = openLines();
        return {
          groups: needed(), suppliers: suppliers(), cycleDays: cycleDays(), cafeName: setting('cafeName', 'Jireh'),
          ingredients: items.filter((i) => !i.made),
          noLevel: items.filter((i) => !i.made && !(i.reorder_level > 0)).length,
          waiting: [...new Set(lines.map((l) => l.order_id))].map((id) => {
            const mine = lines.filter((l) => l.order_id === id);
            const s = mine[0].supplier_id ? get('SELECT name, phone FROM suppliers WHERE id=?', mine[0].supplier_id) : null;
            return { id, supplierId: mine[0].supplier_id, supplier: s?.name || 'توريد عام', phone: s?.phone || '', at: mine[0].at, by: mine[0].by, items: mine.map((l) => ({ id: l.ingredient_id, name: l.item, unit: l.unit, qty: l.qty })) };
          }),
        };
      }],
      saveSupplyRules: ['accountant', ({ rows }) => tx(() => {
        if (!Array.isArray(rows) || rows.length > 2000) fail('مفيش بيانات تتحفظ');
        return { count: rows.filter((r) => self.rules(Number(r.id), r)).length };
      })],
      saveSupplyDays: ['accountant', ({ days, cycleDays: cycle }) => tx(() => {
        if (cycle !== undefined) {
          const n = Number(cycle);
          if (!Number.isInteger(n) || n < 1 || n > 60) fail('الطلبية تكفي من يوم لـ 60 يوم');
          put('orderCycleDays', n);
        }
        for (const { id, day: value } of days || []) {
          const d = weekday(value);
          if (id) run('UPDATE suppliers SET order_day=? WHERE id=?', d, supplierOf(id).id);
          else put('generalOrderDay', d ?? '');
        }
        log('مواعيد طلبات الموردين');
      })],
      sendSupplyOrder: ['accountant', ({ supplierId, items }) => tx(() => {
        const supplier = supplierOf(supplierId);
        if (!Array.isArray(items) || !items.length) fail('علّم على صنف واحد على الأقل');
        if (new Set(items.map((i) => Number(i.id))).size !== items.length) fail('في صنف متكرر في الطلبية');
        const asked = new Set(openLines().map((l) => l.ingredient_id));
        const lines = items.map(({ id, qty }) => {
          const ing = get('SELECT * FROM ingredients WHERE id=? AND gone=0', Number(id)) || fail('الخامة مش موجودة — ممكن تكون اتمسحت، حدّث الصفحة');
          if (asked.has(ing.id)) fail(`${ing.name} متطلبة قبل كده ومستنية توصل`);
          const n = amountOf(qty, `كمية ${ing.name}`);
          if (!n) fail(`اكتب كمية ${ing.name}`);
          if (n < ing.min_order) fail(`أقل كمية للطلب من ${ing.name} هي ${ing.min_order} ${ing.unit || ''}`);
          return { ing, n };
        });
        const id = Number(run('INSERT INTO supply_orders (supplier_id, at, by) VALUES (?,?,?)', supplier?.id ?? null, stamp(), user().name).lastInsertRowid);
        for (const { ing, n } of lines) run('INSERT INTO supply_lines (order_id, ingredient_id, item, unit, qty) VALUES (?,?,?,?,?)', id, ing.id, ing.name, ing.unit, n);
        log('طلبية مورد', `#${id} ${supplier?.name || 'توريد عام'}: ${lines.map((l) => `${l.ing.name} ${l.n} ${l.ing.unit || ''}`.trim()).join('، ')}`);
        return { id };
      })],
      cancelSupplyOrder: ['accountant', ({ id }) => {
        const o = get('SELECT * FROM supply_orders WHERE id=? AND cancelled=0', id) || fail('الطلبية دي مش موجودة أو اتلغت قبل كده');
        run('UPDATE supply_orders SET cancelled=1 WHERE id=?', o.id);
        log('إلغاء طلبية مورد', `#${o.id}`);
      }],
    },
  };
  return self;
};
