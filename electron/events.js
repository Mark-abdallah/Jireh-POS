// الحجوزات والمناسبات: حجز ترابيزات بوقت ومدة، وتسعير (حجز، ضيافة للفرد، ساعات، تورتة أو أكل من بره، مينيمم تشارج)،
// ورسوم الحجز بتتضاف على فاتورة واحدة من شاشة الدفع
const DEFAULT_KINDS = ['عيد ميلاد', 'خطوبة', 'حفلة تخرج', 'اجتماع عمل', 'مناسبة أخرى'];
const RATES = ['base', 'perPerson', 'minPerson', 'hour', 'freeHours', 'cake', 'food'];
const RATE_LABELS = { base: 'سعر الحجز', perPerson: 'ضيافة الفرد', minPerson: 'مينيمم تشارج للفرد', hour: 'سعر الساعة', freeHours: 'ساعات من غير حساب', cake: 'تورتة من بره', food: 'أكل من بره' };
const FEE_NAME = 'رسوم حجز ومناسبات';

module.exports = ({ all, get, run, log, fail, money, amountOf, stamp, localDate, tx, user, can }) => {
  const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
  const setting = (key) => get('SELECT value FROM settings WHERE key=?', key)?.value;
  const pricing = () => {
    let saved = null;
    try { saved = JSON.parse(setting('eventPricing') || 'null'); } catch { saved = null; }
    const kinds = Array.isArray(saved) && saved.length ? saved : DEFAULT_KINDS.map((name) => ({ name }));
    return kinds.map((k) => ({ name: k.name, ...Object.fromEntries(RATES.map((r) => [r, Number(k[r]) || 0])) }));
  };
  const tableCount = () => Number(setting('tableCount')) || 20;
  const pad = (n) => String(n).padStart(2, '0');
  const minute = (d) => `${localDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

  // ميعاد الحجز ونهايته (الحجز ممكن يعدي نص الليل)
  function when({ day, time, hours }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) fail('اختار يوم الحجز');
    if (!/^\d{2}:\d{2}$/.test(String(time || ''))) fail('اختار ساعة بداية الحجز');
    const h = Number(hours);
    if (!(h > 0 && h <= 24)) fail('عدد ساعات الحجز من نص ساعة لـ 24 ساعة');
    const start = new Date(`${day}T${time}:00`);
    if (Number.isNaN(start.getTime())) fail('ميعاد الحجز مش صحيح');
    return { hours: h, starts: minute(start), ends: minute(new Date(start.getTime() + h * 3600000)) };
  }

  const LIVE_BILL = "SELECT id, status FROM orders WHERE event_id=? AND event_main=1 AND status<>'cancelled' ORDER BY id LIMIT 1";
  const shape = (e) => {
    const bill = get(LIVE_BILL, e.id);
    return { ...e, tables: JSON.parse(e.tables || '[]'), breakdown: JSON.parse(e.breakdown || '[]'), orderId: bill?.id ?? null, billed: bill?.status === 'paid',
      state: e.status === 'cancelled' ? 'ملغي' : bill?.status === 'paid' ? 'اتحاسب' : e.ends_at <= minute(new Date()) ? 'عدى ومتحاسبش' : e.starts_at <= minute(new Date()) ? 'شغال دلوقتي' : 'محجوز' };
  };
  const find = (id) => { const e = get('SELECT * FROM events WHERE id=?', Number(id)); return e ? shape(e) : fail('الحجز ده مش موجود — ممكن يكون اتمسح، حدّث الصفحة'); };

  // الترابيزات المشغولة بحجوزات تانية في نفس الوقت
  function busyTables(starts, ends, exceptId = 0) {
    const busy = {};
    for (const e of all("SELECT * FROM events WHERE status='active' AND id<>? AND starts_at < ? AND ends_at > ?", Number(exceptId) || 0, ends, starts).map(shape)) {
      if (e.billed) continue;
      for (const t of e.tables) busy[t] = `${e.customer} (${e.starts_at.slice(11)} – ${e.ends_at.slice(11)})`;
    }
    return busy;
  }

  // التسعير: سعر الحجز + ضيافة الأفراد + الساعات الزيادة + رسوم التورتة والأكل من بره
  function quote({ kind, guests, hours, cake, food }) {
    const p = pricing().find((k) => k.name === kind) || fail('اختار نوع المناسبة');
    const g = Number(guests) || 0;
    const extra = Math.max(0, (Number(hours) || 0) - p.freeHours);
    const lines = [
      ['سعر الحجز', p.base],
      [`ضيافة ${g} فرد × ${p.perPerson}`, g * p.perPerson],
      [`${extra} ساعة × ${p.hour}${p.freeHours ? ` (أول ${p.freeHours} ساعة من غير حساب)` : ''}`, extra * p.hour],
      ...(cake ? [['تورتة من بره', p.cake]] : []),
      ...(food ? [['أكل من بره', p.food]] : []),
    ].map(([label, amount]) => ({ label, amount: money(amount) })).filter((l) => l.amount > 0);
    return { lines, total: money(lines.reduce((s, l) => s + l.amount, 0)), minPerson: p.minPerson, minTotal: money(g * p.minPerson) };
  }

  // المينيمم تشارج: لو طلبات الحجز (كل ترابيزاته) أقل من عدد الأفراد × الحد الأدنى، الفرق بيتضاف
  const minGap = (e) => {
    const min = money(e.guests * e.min_person);
    if (!min) return 0;
    const spent = get("SELECT COALESCE(SUM(i.price*i.qty),0) AS v FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.event_id=? AND o.status<>'cancelled'", e.id).v;
    return money(Math.max(0, min - spent));
  };

  // رسوم الحجز على أوردر معين (صفر لو الرسوم متحاسبة على أوردر تاني لنفس الحجز)
  function forOrder(order) {
    if (!order.event_id) return null;
    const e = get('SELECT * FROM events WHERE id=?', order.event_id);
    if (!e) return null;
    const info = { id: e.id, kind: e.kind, customer: e.customer, guests: e.guests, note: e.note, main: !!order.event_main };
    if (!order.event_main) return { ...info, fee: 0, base: 0, gap: 0 };
    if (order.status === 'paid') return { ...info, fee: order.event_fee, base: money(Math.min(e.fee, order.event_fee)), gap: money(Math.max(0, order.event_fee - e.fee)) };
    const gap = minGap(e);
    return { ...info, base: e.fee, gap, fee: money(e.fee + gap) };
  }

  const reservedNow = (tableNo) => {
    const now = minute(new Date());
    return all("SELECT * FROM events WHERE status='active' AND starts_at <= ? AND ends_at > ?", now, now).map(shape).find((e) => !e.billed && e.tables.includes(Number(tableNo))) || null;
  };
  // الترابيزات اللي زبون من غير حجز يقدر يقعد عليها: مفيش عليها أوردر، ومش محجوزة دلوقتي ولا خلال الساعة الجاية
  const HOUR = 60 * 60 * 1000;
  const freeTables = () => {
    const busy = busyTables(minute(new Date()), minute(new Date(Date.now() + HOUR)));
    const open = new Set(all("SELECT table_no FROM orders WHERE status IN ('open','hosp') AND table_no IS NOT NULL").map((o) => o.table_no));
    return Array.from({ length: tableCount() }, (_, i) => i + 1).filter((t) => !busy[t] && !open.has(t));
  };
  // الزبون صوّر كود ترابيزة محجوزة ولسه الفريق مفتحهاش لصاحب الحجز
  const heldFor = (tableNo) => {
    const booked = reservedNow(tableNo);
    if (!booked || get("SELECT 1 FROM orders WHERE status='open' AND table_no=?", Number(tableNo))) return null;
    return { until: booked.ends_at.slice(11), free: freeTables() };
  };
  // أول أوردر للحجز بياخد الرسوم، وباقي ترابيزات نفس الحجز بتتربط بيه من غير رسوم
  const link = (orderId, eventId) => run('UPDATE orders SET event_id=?, event_main=? WHERE id=?', eventId, get(LIVE_BILL, eventId) ? 0 : 1, orderId);

  // حجوزات النهارده على الترابيزات (لشاشة البيع)
  const eventsToday = () => {
    const now = minute(new Date());
    return all("SELECT * FROM events WHERE status='active' AND ends_at > ? AND substr(starts_at,1,10) <= ? ORDER BY starts_at", now, localDate()).map(shape).filter((e) => !e.billed)
      .map((e) => ({ id: e.id, kind: e.kind, customer: e.customer, tables: e.tables, from: e.starts_at.slice(11), to: e.ends_at.slice(11), now: e.starts_at <= now }));
  };

  const handlers = {
    eventsToday: ['waiter', eventsToday],
    events: ['cashier', ({ from, to, all: everything = true } = {}) => ({
      rows: all('SELECT * FROM events WHERE substr(starts_at,1,10) BETWEEN ? AND ? ORDER BY starts_at', from || '2000-01-01', to || '2999-12-31').map(shape).filter((e) => everything || e.status === 'active'),
      pricing: pricing(), labels: RATE_LABELS, tableCount: tableCount(),
    })],
    // السعر والترابيزات الفاضية وانت بتكتب الحجز
    quoteEvent: ['cashier', (a) => {
      const w = a.day && a.time && Number(a.hours) > 0 ? when(a) : null;
      return { ...quote(a), busy: w ? busyTables(w.starts, w.ends, a.id) : {}, ends: w?.ends || '' };
    }],
    saveEvent: ['cashier', (a) => tx(() => {
      const old = a.id ? find(a.id) : null;
      if (old?.status === 'cancelled') fail('الحجز ده ملغي — اعمل حجز جديد');
      if (old?.billed) fail(`الحجز ده اتحاسب على أوردر #${old.orderId} ومينفعش يتعدل`);
      const customer = clean(a.customer, 60) || fail('اكتب اسم صاحب الحجز');
      const w = when(a);
      if (!old && w.ends <= minute(new Date())) fail('ميعاد الحجز ده عدى — راجع اليوم والساعة');
      const guests = Number(a.guests);
      if (!Number.isInteger(guests) || guests < 1 || guests > 1000) fail('اكتب عدد الأفراد (رقم صحيح من 1)');
      const tables = [...new Set((Array.isArray(a.tables) ? a.tables : []).map(Number))].sort((x, y) => x - y);
      if (!tables.length) fail('اختار ترابيزة واحدة على الأقل للحجز');
      const wrong = tables.find((t) => !(Number.isInteger(t) && t >= 1 && t <= tableCount()));
      if (wrong !== undefined) fail(`ترابيزة ${wrong} مش موجودة — الترابيزات من 1 لـ ${tableCount()}`);
      const busy = busyTables(w.starts, w.ends, old?.id);
      const clash = tables.filter((t) => busy[t]);
      if (clash.length) fail(`${clash.map((t) => `ترابيزة ${t} محجوزة لـ ${busy[t]}`).join('، ')} — اختار ترابيزة أو وقت تاني`);
      const q = quote({ ...a, guests });
      const fee = a.fee === undefined || a.fee === null || a.fee === '' ? q.total : amountOf(a.fee, 'السعر المتفق عليه');
      const minPerson = a.minPerson === undefined || a.minPerson === null || a.minPerson === '' ? q.minPerson : amountOf(a.minPerson, 'المينيمم تشارج للفرد');
      // السعر الأقل من التسعيرة زي الخصم بالظبط
      const lowered = (fee < q.total && !(old && fee >= old.fee && q.total === old.quoted)) || (minPerson < q.minPerson && !(old && minPerson >= old.min_person));
      if (lowered && !can('discount')) fail(`السعر أقل من التسعيرة (${q.total} ج${q.minPerson ? ` ومينيمم ${q.minPerson} ج للفرد` : ''}) — محتاج حد معاه صلاحية الخصم`);
      const row = [a.kind, customer, clean(a.phone, 30), w.starts, w.ends, w.hours, JSON.stringify(tables), guests, a.cake ? 1 : 0, a.food ? 1 : 0, JSON.stringify(q.lines), q.total, fee, minPerson, clean(a.note, 1000)];
      const text = `${a.kind} — ${customer}، ${w.starts} لـ ${w.ends.slice(11)}، ترابيزات ${tables.join('، ')}، ${guests} فرد، ${fee} ج${fee !== q.total ? ` (التسعيرة ${q.total})` : ''}`;
      let id = old?.id;
      if (old) {
        run('UPDATE events SET kind=?, customer=?, phone=?, starts_at=?, ends_at=?, hours=?, tables=?, guests=?, cake=?, food=?, breakdown=?, quoted=?, fee=?, min_person=?, note=? WHERE id=?', ...row, id);
        log('تعديل حجز', `#${id}: ${text}${old.fee !== fee ? ` — السعر كان ${old.fee}` : ''}`);
      } else {
        id = Number(run('INSERT INTO events (kind, customer, phone, starts_at, ends_at, hours, tables, guests, cake, food, breakdown, quoted, fee, min_person, note, at, by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...row, stamp(), user().name).lastInsertRowid);
        log('حجز جديد', `#${id}: ${text}`);
      }
      return find(id);
    })],
    cancelEvent: ['cashier', ({ id, reason }) => tx(() => {
      const e = find(id);
      if (e.status === 'cancelled') fail('الحجز ملغي بالفعل');
      if (e.orderId) fail(`رسوم الحجز ده متضافة على أوردر #${e.orderId} — شيلها من شاشة الدفع الأول`);
      if (!clean(reason)) fail('اكتب سبب إلغاء الحجز');
      run("UPDATE events SET status='cancelled', cancel_reason=? WHERE id=?", clean(reason), e.id);
      run("UPDATE orders SET event_id=NULL WHERE event_id=? AND status='open'", e.id);
      log('إلغاء حجز', `#${e.id}: ${e.kind} — ${e.customer} (${e.starts_at}) — ${clean(reason)}`);
    })],
    // الحجوزات اللي ممكن تتضاف على الفاتورة: اللي لسه متحاسبتش
    billableEvents: ['cashier', () => all("SELECT * FROM events WHERE status='active' ORDER BY abs(julianday(starts_at) - julianday('now','localtime')) LIMIT 100").map(shape).filter((e) => !e.billed)
      .map((e) => ({ id: e.id, kind: e.kind, customer: e.customer, starts: e.starts_at, tables: e.tables, guests: e.guests, fee: e.fee, orderId: e.orderId }))],
    saveEventPricing: ['accountant', ({ kinds }) => {
      if (!Array.isArray(kinds) || !kinds.length) fail('لازم نوع مناسبة واحد على الأقل');
      const seen = new Set();
      const next = kinds.map((k) => {
        const name = clean(k.name, 40) || fail('في نوع مناسبة من غير اسم');
        if (seen.has(name)) fail(`"${name}" مكتوبة مرتين`);
        seen.add(name);
        return { name, ...Object.fromEntries(RATES.map((r) => [r, amountOf(k[r] || 0, `${RATE_LABELS[r]} في ${name}`)])) };
      });
      const before = Object.fromEntries(pricing().map((k) => [k.name, k]));
      const diff = next.flatMap((k) => (before[k.name] ? RATES.filter((r) => before[k.name][r] !== k[r]).map((r) => `${k.name}: ${RATE_LABELS[r]} ${before[k.name][r]} ← ${k[r]}`) : [`${k.name}: نوع جديد`]))
        .concat(Object.keys(before).filter((n) => !seen.has(n)).map((n) => `${n}: اتشال`));
      run("INSERT INTO settings VALUES ('eventPricing',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(next));
      if (diff.length) log('تسعير المناسبات', diff.join('، '));
      return pricing();
    }],
  };

  // إضافة رسوم الحجز على أوردر مفتوح، أو شيلها (eventId فاضي)
  function attach(order, eventId) {
    if (!eventId) {
      if (!order.event_id) return;
      run('UPDATE orders SET event_id=NULL, event_main=0 WHERE id=?', order.id);
      log('شيل رسوم حجز', `أوردر ${order.id}: حجز #${order.event_id}`);
      return;
    }
    const e = find(eventId);
    if (e.status === 'cancelled') fail('الحجز ده ملغي');
    if (e.orderId && e.orderId !== order.id) fail(e.billed ? `الحجز ده اتحاسب قبل كده على أوردر #${e.orderId}` : `رسوم الحجز ده متضافة على أوردر #${e.orderId} — شيلها من هناك الأول`);
    run('UPDATE orders SET event_id=?, event_main=1 WHERE id=?', e.id, order.id);
    log('إضافة رسوم حجز', `أوردر ${order.id}: ${e.kind} — ${e.customer}، ${e.fee} ج`);
  }

  return { handlers, heldFor, freeTables, forOrder, reservedNow, link, attach, FEE_NAME };
};
module.exports.FEE_NAME = FEE_NAME;
