// الحجوزات والمناسبات: حجز ترابيزات بوقت ومدة، وتسعير (حجز، ضيافة للفرد، ساعات، تورتة أو أكل من بره، مينيمم تشارج)،
// ورسوم الحجز بتتضاف على فاتورة واحدة من شاشة الدفع
const DEFAULT_KINDS = ['عيد ميلاد', 'خطوبة', 'حفلة تخرج', 'اجتماع عمل', 'مناسبة أخرى'];
const RATES = ['base', 'perPerson', 'minPerson', 'hour', 'freeHours', 'cake', 'food'];
const RATE_LABELS = { base: 'سعر الحجز', perPerson: 'ضيافة الفرد', minPerson: 'مينيمم تشارج للفرد', hour: 'سعر الساعة', freeHours: 'ساعات من غير حساب', cake: 'تورتة من بره', food: 'أكل من بره' };
const FEE_NAME = 'رسوم حجز ومناسبات';

const DEFAULT_POLICY = { pct: 50, fullHours: 3, latePct: 50, weeks: 8, text: '', textEn: '', shifts: [{ name: 'الشيفت الاول', from: '09:00', to: '17:00' }, { name: 'الشيفت التاني', from: '17:00', to: '01:00' }] };
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

module.exports = ({ all, get, run, log, fail, money, amountOf, stamp, localDate, tx, user, can, METHODS, WALLETS, proof, currentShift, addPurchase, voidPurchase }) => {
  const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
  const setting = (key) => get('SELECT value FROM settings WHERE key=?', key)?.value;
  const pricing = () => {
    let saved = null;
    try { saved = JSON.parse(setting('eventPricing') || 'null'); } catch { saved = null; }
    const kinds = Array.isArray(saved) && saved.length ? saved : DEFAULT_KINDS.map((name) => ({ name }));
    return kinds.map((k) => ({ name: k.name, ...Object.fromEntries(RATES.map((r) => [r, Number(k[r]) || 0])) }));
  };
  // سياسة الديبوزيت والشيفتات: كلها بتتعدل من شاشة التسعير
  const policy = () => {
    try { return { ...DEFAULT_POLICY, ...JSON.parse(setting('eventPolicy') || '{}') }; } catch { return DEFAULT_POLICY; }
  };
  // الجملة اللي في ريسيت الحجز: المكتوبة، ولو فاضية بتتكتب من الأرقام
  const autoText = (p = policy()) => ({
    ar: `يرد مبلغ الديبوزيت بالكامل لو الحجز اتلغى قبل ميعاد المناسبة بـ ${p.fullHours} ساعات أو أكتر. بعد كده يرد ${p.latePct}% منه. ومن بداية وقت المناسبة الديبوزيت لا يرد.`,
    en: `The deposit is fully refundable if the booking is cancelled ${p.fullHours} hours or more before the event. After that, ${p.latePct}% of it is refundable. Once the event time has started, the deposit is non-refundable.`,
  });
  const policyText = () => { const p = policy(); const auto = autoText(p); return { ar: p.text || auto.ar, en: p.textEn || auto.en }; };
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
  const held = (id) => money(get('SELECT COALESCE(SUM(amount),0) AS v FROM event_deposits WHERE event_id=? AND voided=0', id).v);
  // هيترد كام لو الحجز اتلغى دلوقتي، حسب السياسة
  function refundNow(e, deposit) {
    const p = policy();
    const left = (new Date(e.starts_at.replace(' ', 'T')) - Date.now()) / 3600000;
    const pct = left <= 0 ? 0 : left >= p.fullHours ? 100 : p.latePct;
    return { pct, amount: money((deposit * pct) / 100), why: left <= 0 ? 'وقت المناسبة بدأ' : left >= p.fullHours ? `قبل الميعاد بـ ${p.fullHours} ساعات أو أكتر` : `فاضل أقل من ${p.fullHours} ساعات` };
  }
  // الحجز بفلوسه: الديبوزيت وحركاته ومشترياته
  const detail = (row) => {
    const e = shape(row);
    const deposits = all('SELECT d.id, d.amount, d.method, d.at, d.by, d.photo, d.note, s.closed_at FROM event_deposits d JOIN shifts s ON s.id=d.shift_id WHERE d.event_id=? AND d.voided=0 ORDER BY d.id', e.id);
    const bought = all('SELECT p.id, p.total, p.at, p.by, p.photo, p.payments, s.closed_at, l.item, l.qty FROM purchases p JOIN shifts s ON s.id=p.shift_id JOIN purchase_lines l ON l.purchase_id=p.id WHERE p.event_id=? AND p.voided=0 ORDER BY p.id', e.id)
      .map(({ payments, ...b }) => ({ ...b, method: JSON.parse(payments || '[]').map((x) => x.method).join('، ') }));
    const deposit = held(e.id);
    return { ...e, deposit, deposits, purchases: bought, bought: money(bought.reduce((s, b) => s + b.total, 0)), rest: money(e.fee - (e.status === 'cancelled' ? 0 : deposit)), refund: e.status === 'active' && !e.billed ? refundNow(e, deposit) : null };
  };
  const find = (id) => { const e = get('SELECT * FROM events WHERE id=?', Number(id)); return e ? detail(e) : fail('الحجز ده مش موجود — ممكن يكون اتمسح، حدّث الصفحة'); };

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
  function quote({ kind, guests, hours, cake, food, decorPrice }) {
    const p = pricing().find((k) => k.name === kind) || fail('اختار نوع المناسبة');
    const g = Number(guests) || 0;
    const extra = Math.max(0, (Number(hours) || 0) - p.freeHours);
    const lines = [
      ['سعر الحجز', p.base],
      [`ضيافة ${g} فرد × ${p.perPerson}`, g * p.perPerson],
      [`${extra} ساعة × ${p.hour}${p.freeHours ? ` (أول ${p.freeHours} ساعة من غير حساب)` : ''}`, extra * p.hour],
      ...(cake ? [['تورتة من بره', p.cake]] : []),
      ...(food ? [['أكل من بره', p.food]] : []),
      ['ديكور', amountOf(decorPrice || 0, 'سعر الديكور')],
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
    if (!order.event_main) return { ...info, fee: 0, base: 0, gap: 0, deposit: 0 };
    if (order.status === 'paid') return { ...info, deposit: order.deposit, fee: order.event_fee, base: money(Math.min(e.fee, order.event_fee)), gap: money(Math.max(0, order.event_fee - e.fee)) };
    const gap = minGap(e);
    return { ...info, base: e.fee, gap, fee: money(e.fee + gap), deposit: held(e.id) };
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

  // حركة ديبوزيت: موجب = اتدفع، سالب = اترد. بتدخل درج اليوم اللي حصلت فيه
  function moveDeposit(e, amount, method, { photo = null, note = '' } = {}) {
    if (!METHODS.includes(method)) fail('اختار طريقة الدفع');
    const file = amount > 0 && method !== 'كاش' ? proof(photo, 'deposit', WALLETS.includes(method)) : null;
    run('INSERT INTO event_deposits (event_id, amount, method, shift_id, at, by, photo, note) VALUES (?,?,?,?,?,?,?,?)', e.id, money(amount), method, currentShift().id, stamp(), user().name, file, clean(note));
  }
  function takeDeposit(e, { amount, method, photo, note }) {
    const value = amountOf(amount, 'الديبوزيت');
    if (!value) fail('اكتب مبلغ الديبوزيت — رقم أكبر من صفر');
    if (e.status === 'cancelled') fail('الحجز ده ملغي');
    if (e.billed) fail(`الحجز ده اتحاسب على أوردر #${e.orderId}`);
    const before = held(e.id);
    if (money(before + value) > e.fee) fail(`الديبوزيت أكبر من قيمة الحجز (${e.fee} ج${before ? ` واتدفع منها ${before}` : ''})`);
    moveDeposit(e, value, method, { photo, note });
    log('ديبوزيت حجز', `#${e.id} ${e.customer}: ${value} (${method}) — الباقي ${money(e.fee - before - value)}`);
  }
  const clock = (d, t) => new Date(`${d}T${t}:00`);

  const handlers = {
    // متوسط مبيعات نفس اليوم من الأسبوع في نفس الساعات، علشان تحدد سعر الحجز. للي معاه صلاحية المبيعات أو التقارير بس
    eventHint: ['cashier', ({ day, time, hours }) => {
      if (!can('sales') && !can('reports')) return null;
      const w = when({ day, time, hours });
      const p = policy();
      const days = [];
      for (let i = 1; days.length < p.weeks && i <= 104; i += 1) {
        const d = clock(day, time);
        d.setDate(d.getDate() - 7 * i);
        const end = new Date(d.getTime() + w.hours * 3600000);
        if (end.getTime() > Date.now()) continue;
        const date = localDate(d);
        // يوم الكافيه كان قافل فيه ميدخلش في المتوسط
        if (!get("SELECT 1 FROM orders WHERE status='paid' AND substr(paid_at,1,10)=?", date)) continue;
        const r = get("SELECT COALESCE(SUM(total - service - tax - event_fee),0) AS sales, COUNT(*) AS orders FROM orders WHERE status='paid' AND paid_at >= ? AND paid_at < ?", minute(d), minute(end));
        days.push({ day: date, sales: money(r.sales), orders: r.orders });
      }
      return { weekday: WEEKDAYS[clock(day, time).getDay()], days, average: days.length ? money(days.reduce((s, d) => s + d.sales, 0) / days.length) : null, max: days.length ? Math.max(...days.map((d) => d.sales)) : null };
    }],
    eventReceipt: ['cashier', ({ id }) => ({ ...find(id), policy: policyText() })],
    addEventDeposit: ['cashier', ({ eventId, ...a }) => tx(() => { takeDeposit(find(eventId), a); return find(eventId); })],
    // غلطة في التسجيل: بتتلغي في نفس اليوم بس
    voidEventDeposit: ['cashier', ({ id }) => tx(() => {
      const d = get('SELECT d.*, s.closed_at FROM event_deposits d JOIN shifts s ON s.id=d.shift_id WHERE d.id=? AND d.voided=0', id) || fail('حركة الديبوزيت دي مش موجودة');
      const e = find(d.event_id);
      if (d.closed_at) fail('اليوم ده اتقفل');
      if (e.status === 'cancelled') fail('الحجز ده ملغي');
      if (e.billed) fail(`الحجز ده اتحاسب على أوردر #${e.orderId}`);
      if (d.by !== user().name && !can('expenses')) fail('تلغي اللي سجلته بس');
      const after = money(e.deposit - d.amount);
      if (after < 0 || after > e.fee) fail('مينفعش تلغي الحركة دي — في رد أو دفع اتسجل بعدها');
      run('UPDATE event_deposits SET voided=1 WHERE id=?', d.id);
      log('إلغاء ديبوزيت', `#${e.id} ${e.customer}: ${d.amount} (${d.method})`);
      return find(e.id);
    })],
    // رد جزء من غير إلغاء الحجز (مثلاً السعر قل)
    refundEventDeposit: ['cashier', ({ eventId, amount, method, reason }) => tx(() => {
      const e = find(eventId);
      if (!can('discount')) fail('رد الديبوزيت من غير إلغاء الحجز محتاج حد معاه صلاحية الخصم');
      if (e.status === 'cancelled' || e.billed) fail('الحجز ده خلص — مينفعش يترد منه ديبوزيت');
      const value = amountOf(amount, 'المبلغ');
      if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
      if (value > e.deposit) fail(`المدفوع ديبوزيت ${e.deposit} ج بس`);
      if (!clean(reason)) fail('اكتب سبب رد الديبوزيت');
      moveDeposit(e, -value, method, { note: reason });
      log('رد ديبوزيت', `#${e.id} ${e.customer}: ${value} (${method}) — ${clean(reason)}`);
      return find(e.id);
    })],
    // مشتريات خاصة بالمناسبة: فاتورة مشتريات عادية مربوطة بالحجز
    addEventPurchase: ['cashier', ({ eventId, item, qty, amount, method, photo, note }) => tx(() => {
      const e = find(eventId);
      if (e.status === 'cancelled') fail('الحجز ده ملغي');
      const value = amountOf(amount, 'المبلغ');
      if (!clean(item)) fail('اكتب اسم المشتريات');
      if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
      if (!METHODS.includes(method)) fail('اختار طريقة الدفع');
      const p = addPurchase({ storeName: `مناسبة #${e.id} ${e.customer}`, lines: [{ item: clean(item, 80), qty: qty || null, total: value }], payments: { [method]: value }, invoiceTotal: value, note: clean(note), photo });
      run('UPDATE purchases SET event_id=? WHERE id=?', e.id, p.id);
      log('مشتريات مناسبة', `#${e.id} ${e.customer}: ${clean(item, 80)} ${value} (${method})`);
      return find(e.id);
    })],
    voidEventPurchase: ['cashier', ({ id, reason }) => tx(() => {
      const p = get('SELECT event_id FROM purchases WHERE id=? AND event_id IS NOT NULL', id) || fail('الفاتورة مش موجودة');
      voidPurchase({ id, reason });
      return find(p.event_id);
    })],
    saveEventPolicy: ['accountant', (a) => {
      const was = policy();
      const pct = amountOf(a.pct, 'نسبة الديبوزيت'); const latePct = amountOf(a.latePct, 'نسبة الرد');
      if (pct > 100 || latePct > 100) fail('النسبة من 0 لـ 100');
      const fullHours = amountOf(a.fullHours, 'ساعات الرد الكامل');
      const weeks = Number(a.weeks);
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) fail('عدد الأسابيع في المتوسط من 1 لـ 52');
      const shifts = (Array.isArray(a.shifts) ? a.shifts : []).map((s) => {
        const name = clean(s.name, 30) || fail('في شيفت من غير اسم');
        if (!/^\d{2}:\d{2}$/.test(s.from || '') || !/^\d{2}:\d{2}$/.test(s.to || '') || s.from === s.to) fail(`اكتب بداية ونهاية ${name}`);
        return { name, from: s.from, to: s.to };
      });
      if (!shifts.length) fail('لازم شيفت واحد على الأقل');
      const next = { pct, fullHours, latePct, weeks, text: clean(a.text, 600), textEn: clean(a.textEn, 600), shifts };
      run("INSERT INTO settings VALUES ('eventPolicy',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(next));
      if (JSON.stringify(was) !== JSON.stringify(next)) log('سياسة الديبوزيت والشيفتات', `ديبوزيت ${pct}%، رد كامل قبل ${fullHours} ساعة، وبعدها ${latePct}%، الشيفتات: ${shifts.map((s) => `${s.name} ${s.from}–${s.to}`).join('، ')}`);
      return policy();
    }],
    eventsToday: ['waiter', eventsToday],
    events: ['cashier', ({ from, to, all: everything = true } = {}) => ({
      rows: all('SELECT * FROM events WHERE substr(starts_at,1,10) BETWEEN ? AND ? ORDER BY starts_at', from || '2000-01-01', to || '2999-12-31').map(detail).filter((e) => everything || e.status === 'active'),
      policy: policy(), autoText: autoText(), methods: METHODS, canHint: can('sales') || can('reports'), requirePhotos: setting('requirePhotos') !== '0',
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
      if (old && fee < old.deposit) fail(`السعر (${fee}) أقل من الديبوزيت المدفوع (${old.deposit}) — رد الفرق للعميل الأول`);
      const row = [a.kind, customer, clean(a.phone, 30), w.starts, w.ends, w.hours, JSON.stringify(tables), guests, a.cake ? 1 : 0, a.food ? 1 : 0, JSON.stringify(q.lines), q.total, fee, minPerson, clean(a.note, 1000), clean(a.decor, 300), amountOf(a.decorPrice || 0, 'سعر الديكور'), amountOf(a.decorCost || 0, 'تكلفة الديكور'), clean(a.span, 60)];
      const text = `${a.kind} — ${customer}، ${w.starts} لـ ${w.ends.slice(11)}، ترابيزات ${tables.join('، ')}، ${guests} فرد، ${fee} ج${fee !== q.total ? ` (التسعيرة ${q.total})` : ''}`;
      let id = old?.id;
      if (old) {
        run('UPDATE events SET kind=?, customer=?, phone=?, starts_at=?, ends_at=?, hours=?, tables=?, guests=?, cake=?, food=?, breakdown=?, quoted=?, fee=?, min_person=?, note=?, decor=?, decor_price=?, decor_cost=?, span=? WHERE id=?', ...row, id);
        log('تعديل حجز', `#${id}: ${text}${old.fee !== fee ? ` — السعر كان ${old.fee}` : ''}`);
      } else {
        id = Number(run('INSERT INTO events (kind, customer, phone, starts_at, ends_at, hours, tables, guests, cake, food, breakdown, quoted, fee, min_person, note, decor, decor_price, decor_cost, span, at, by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', ...row, stamp(), user().name).lastInsertRowid);
        log('حجز جديد', `#${id}: ${text}`);
      }
      if (Number(a.deposit?.amount) > 0) takeDeposit(find(id), a.deposit);
      return find(id);
    })],
    // إلغاء الحجز: المردود بيخرج من درج النهارده، والباقي من الديبوزيت بيبقى إيراد
    cancelEvent: ['cashier', ({ id, reason, refund, method = 'كاش' }) => tx(() => {
      const e = find(id);
      if (e.status === 'cancelled') fail('الحجز ملغي بالفعل');
      if (e.orderId) fail(`رسوم الحجز ده متضافة على أوردر #${e.orderId} — شيلها من شاشة الدفع الأول`);
      if (!clean(reason)) fail('اكتب سبب إلغاء الحجز');
      const allowed = e.refund.amount;
      const back = refund === undefined || refund === null || refund === '' ? allowed : amountOf(refund, 'المبلغ المردود');
      if (back > e.deposit) fail(`المدفوع ديبوزيت ${e.deposit} ج بس`);
      if (back > allowed && !can('discount')) fail(`حسب السياسة بيترد ${allowed} ج بس (${e.refund.why}) — أكتر من كده محتاج حد معاه صلاحية الخصم`);
      if (back) moveDeposit(e, -back, method, { note: `إلغاء الحجز: ${clean(reason)}` });
      const kept = money(e.deposit - back);
      run("UPDATE events SET status='cancelled', cancel_reason=?, cancelled_at=?, kept=?, kept_shift=? WHERE id=?", clean(reason), stamp(), kept, kept ? currentShift().id : null, e.id);
      run("UPDATE orders SET event_id=NULL WHERE event_id=? AND status='open'", e.id);
      log('إلغاء حجز', `#${e.id}: ${e.kind} — ${e.customer} (${e.starts_at}) — ${clean(reason)}${e.deposit ? ` — اترد ${back} من ديبوزيت ${e.deposit}` : ''}`);
      return find(e.id);
    })],
    // الحجوزات اللي ممكن تتضاف على الفاتورة: اللي لسه متحاسبتش
    billableEvents: ['cashier', () => all("SELECT * FROM events WHERE status='active' ORDER BY abs(julianday(starts_at) - julianday('now','localtime')) LIMIT 100").map(shape).filter((e) => !e.billed)
      .map((e) => ({ id: e.id, kind: e.kind, customer: e.customer, starts: e.starts_at, tables: e.tables, guests: e.guests, fee: e.fee, deposit: held(e.id), orderId: e.orderId }))],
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
