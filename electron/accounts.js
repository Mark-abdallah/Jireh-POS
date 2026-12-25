// الشجرة المحاسبية البسيطة: 4 فروع بس (الإيرادات، تكلفة المبيعات، مصروفات ثابتة، مصروفات متغيرة)
// كل حساب مربوط بقيوده: أرصدة الشجرة هي نفس أرقام قائمة الدخل. حسابات المصروفات بتتضاف وتتعدل وتتنقل وتتدمج من جوه البرنامج
const { FEE_NAME } = require('./events');
module.exports = ({ all, get, run, log, fail, money, tx, db, report, assetList }) => {
  const KINDS = { ثابت: 'fixed', متغير: 'variable' };
  // مرتبات وإيجار بيستخدمهم المرتبات والإيجارات، فبيتنقلوا بس من غير تغيير اسم ولا حذف
  const LOCKED = ['مرتبات', 'إيجار', 'سلف'];
  const clean = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');

  function accountTree({ from, to }) {
    const r = report({ from, to });
    const range = [from, to];
    const revenue = all(`SELECT o.type AS name, COUNT(*) AS count, COALESCE(SUM(o.total - o.service - o.tax - o.event_fee),0) AS balance
      FROM orders o JOIN shifts s ON s.id=o.shift_id WHERE o.status='paid' AND s.business_date BETWEEN ? AND ? GROUP BY o.type ORDER BY balance DESC`, ...range)
      .map((x) => ({ ...x, key: `rev:${x.name}`, name: `مبيعات ${x.name}`, balance: money(x.balance), system: true }));
    if (r.events) revenue.push({ key: 'rev-events', name: FEE_NAME, balance: money(r.events), system: true });
    if (r.assetGain) revenue.push({ key: 'asset:gain', name: 'ربح / خسارة بيع أصول', balance: money(r.assetGain), system: true });
    const cost = [
      { key: 'cost:materials', name: 'خامات (من الوصفات)', balance: money(r.cost), system: true },
      ...(r.eventCost ? [{ key: 'cost:events', name: 'مشتريات المناسبات', balance: money(r.eventCost), system: true }] : []),
      { key: 'cost:waste', name: 'هالك', balance: money(r.waste), system: true },
      { key: 'cost:count', name: 'عجز / زيادة الجرد', balance: money(-r.countDiff), system: true },
    ];
    const used = all(`SELECT e.category AS name, e.kind, COUNT(*) AS count, SUM(e.amount) AS balance FROM expenses e JOIN shifts s ON s.id=e.shift_id
      WHERE e.voided=0 AND e.is_purchase=0 AND s.business_date BETWEEN ? AND ? GROUP BY e.category`, ...range);
    const types = all('SELECT name, kind FROM expense_types ORDER BY name');
    const depreciation = { key: 'dep:assets', name: 'إهلاك الأصول الثابتة', kind: 'ثابت', balance: money(r.depreciation || 0), system: true };
    const leaf = (name, kind) => {
      const u = used.find((x) => x.name === name);
      return { key: `exp:${name}`, name, kind, count: u?.count || 0, balance: money(u?.balance || 0), locked: LOCKED.includes(name) };
    };
    const expenses = types.map((t) => leaf(t.name, t.kind));
    // بنود اتصرفت ومش في الشجرة (قديمة): بتظهر في فرعها لحد ما تتنقل أو تتدمج
    for (const u of used) if (!types.some((t) => t.name === u.name)) expenses.push({ ...leaf(u.name, u.kind === 'ثابت' ? 'ثابت' : 'متغير'), orphan: true });
    const branch = (key, name, accounts, sign) => ({ key, name, sign, accounts, total: money(accounts.reduce((s, a) => s + a.balance, 0)) });
    const branches = [
      branch('revenue', 'الإيرادات', revenue, 1),
      branch('cost', 'تكلفة المبيعات', cost, -1),
      branch('fixed', 'مصروفات ثابتة', [...expenses.filter((a) => a.kind === 'ثابت'), depreciation], -1),
      branch('variable', 'مصروفات متغيرة', expenses.filter((a) => a.kind !== 'ثابت'), -1),
    ];
    const profit = money(branches.reduce((s, b) => s + b.sign * b.total, 0));
    return { from, to, branches, profit, check: money(profit - r.profit) };
  }

  // القيود اللي ورا أي حساب
  function accountEntries({ key, from, to }) {
    const range = [from, to];
    const [type, ...rest] = String(key).split(':');
    const name = rest.join(':');
    if (type === 'exp') {
      return { headers: ['الوقت', 'المبلغ', 'الدفع', 'ملاحظة', 'بواسطة'], rows: all(`SELECT e.at, e.amount, e.method, COALESCE(e.note,''), e.by FROM expenses e JOIN shifts s ON s.id=e.shift_id
        WHERE e.voided=0 AND e.is_purchase=0 AND e.category=? AND s.business_date BETWEEN ? AND ? ORDER BY e.at DESC`, name, ...range).map(Object.values) };
    }
    if (type === 'rev') {
      return { headers: ['الوقت', 'أوردر', 'الترابيزة', 'صافي المبيعات'], rows: all(`SELECT o.paid_at, '#' || o.id, COALESCE(o.table_no,''), ROUND(o.total - o.service - o.tax - o.event_fee, 2) FROM orders o JOIN shifts s ON s.id=o.shift_id
        WHERE o.status='paid' AND o.type=? AND s.business_date BETWEEN ? AND ? ORDER BY o.paid_at DESC LIMIT 1000`, name, ...range).map(Object.values) };
    }
    if (key === 'rev-events') {
      return { headers: ['الوقت', 'أوردر', 'المناسبة', 'صاحب الحجز', 'الرسوم'], rows: all(`SELECT o.paid_at AS at, '#' || o.id, COALESCE(e.kind,''), COALESCE(e.customer,''), o.event_fee FROM orders o JOIN shifts s ON s.id=o.shift_id LEFT JOIN events e ON e.id=o.event_id
        WHERE o.status='paid' AND o.event_fee>0 AND s.business_date BETWEEN ? AND ?
        UNION ALL SELECT e.cancelled_at, 'ديبوزيت حجز ملغي', e.kind, e.customer, e.kept FROM events e JOIN shifts s ON s.id=e.kept_shift WHERE e.kept>0 AND s.business_date BETWEEN ? AND ? ORDER BY 1 DESC LIMIT 1000`, ...range, ...range).map(Object.values) };
    }
    if (key === 'cost:events') {
      return { headers: ['الوقت', 'المناسبة', 'صاحب الحجز', 'البند', 'المبلغ'], rows: all(`SELECT p.at, e.kind, e.customer, (SELECT GROUP_CONCAT(item, '، ') FROM purchase_lines WHERE purchase_id=p.id), p.total FROM purchases p JOIN events e ON e.id=p.event_id JOIN shifts s ON s.id=p.shift_id
        WHERE p.voided=0 AND s.business_date BETWEEN ? AND ? ORDER BY p.at DESC`, ...range).map(Object.values) };
    }
    if (key === 'dep:assets') {
      return { headers: ['الأصل', 'تاريخ الشراء', 'التكلفة', 'المدة (سنين)', 'الإهلاك الشهري', 'الحالة'], rows: assetList(to).map((a) => [a.name, a.bought_on, a.cost, a.life_years, a.monthly, a.status]) };
    }
    if (key === 'asset:gain') {
      return { headers: ['الأصل', 'تاريخ البيع', 'اتباع بـ', 'ربح / خسارة'], rows: assetList(to).filter((a) => a.disposed_on && a.disposed_on >= from && a.disposed_on <= to).map((a) => [a.name, a.disposed_on, a.disposed_value, a.gain]) };
    }
    if (key === 'cost:waste') {
      return { headers: ['الوقت', 'الصنف', 'الكمية', 'النوع', 'التكلفة'], rows: all(`SELECT w.at, w.item, w.qty, w.kind, w.cost FROM waste w JOIN shifts s ON s.id=w.shift_id
        WHERE w.voided=0 AND s.business_date BETWEEN ? AND ? ORDER BY w.at DESC`, ...range).map(Object.values) };
    }
    if (key === 'cost:count') {
      return { headers: ['الوقت', 'الخامة', 'رصيد البرنامج', 'الفعلي', 'قيمة الفرق'], rows: all(`SELECT c.at, i.name, c.system_qty, c.actual_qty, ROUND((c.actual_qty - c.system_qty) * c.unit_cost, 2) FROM stock_counts c
        JOIN ingredients i ON i.id=c.ingredient_id WHERE substr(c.at,1,10) BETWEEN ? AND ? ORDER BY c.at DESC`, ...range).map(Object.values) };
    }
    return { headers: ['الصنف', 'الكمية', 'التكلفة'], rows: all(`SELECT i.name, SUM(i.qty), ROUND(SUM(i.cost), 2) FROM order_items i JOIN orders o ON o.id=i.order_id JOIN shifts s ON s.id=o.shift_id
      WHERE o.status='paid' AND s.business_date BETWEEN ? AND ? GROUP BY i.name ORDER BY 3 DESC`, ...range).map(Object.values) };
  }

  const kindOf = (kind) => (Object.hasOwn(KINDS, kind) ? kind : fail('اختار الفرع: ثابت أو متغير'));

  return {
    handlers: {
      accountTree: ['accountant', accountTree],
      accountEntries: ['accountant', accountEntries],
      // حساب جديد أو تعديل اسمه أو نقله لفرع تاني. التعديل بيمشي على كل القيود القديمة
      saveAccount: ['accountant', ({ name, kind, oldName }) => tx(db, () => {
        const next = clean(name) || fail('اكتب اسم الحساب');
        if (next.length > 40) fail('الاسم طويل');
        const k = kindOf(kind);
        const prev = clean(oldName);
        if (!prev) {
          if (get('SELECT 1 FROM expense_types WHERE name=?', next)) fail('الحساب ده موجود');
          run('INSERT INTO expense_types (name, kind) VALUES (?,?)', next, k);
          log('حساب جديد', `${next} — مصروفات ${k}ة`);
          return;
        }
        const old = get('SELECT * FROM expense_types WHERE name=?', prev);
        if (!old && !get('SELECT 1 FROM expenses WHERE category=? AND is_purchase=0', prev)) fail('الحساب مش موجود');
        if (prev !== next) {
          if (LOCKED.includes(prev)) fail(`${prev} مربوط بالمرتبات والسلف والإيجارات — تقدر تنقله بس من غير تغيير الاسم`);
          if (get('SELECT 1 FROM expense_types WHERE name=?', next)) fail('في حساب بنفس الاسم — استخدم الدمج');
        }
        if (old) run('UPDATE expense_types SET name=?, kind=? WHERE name=?', next, k, prev);
        else run('INSERT INTO expense_types (name, kind) VALUES (?,?)', next, k);
        run('UPDATE expenses SET category=?, kind=? WHERE category=? AND is_purchase=0', next, k, prev);
        log('تعديل حساب', `${prev}${prev !== next ? ` ← ${next}` : ''} — مصروفات ${k}ة`);
      })],
      // دمج حساب في حساب تاني: كل قيوده بتتنقل، وهو بيتشال
      mergeAccount: ['accountant', ({ from, into }) => tx(db, () => {
        const a = clean(from); const b = clean(into);
        if (!a || !b || a === b) fail('اختار الحساب اللي هتدمج فيه');
        if (LOCKED.includes(a)) fail(`${a} مربوط بالمرتبات والسلف والإيجارات ومينفعش يتدمج`);
        const target = get('SELECT * FROM expense_types WHERE name=?', b) || fail('الحساب اللي هتدمج فيه مش موجود');
        const n = run('UPDATE expenses SET category=?, kind=? WHERE category=? AND is_purchase=0', b, target.kind, a).changes;
        run('DELETE FROM expense_types WHERE name=?', a);
        log('دمج حساب', `${a} ← ${b} (${n} قيد)`);
        return { moved: Number(n) };
      })],
      deleteAccount: ['accountant', ({ name }) => tx(db, () => {
        const a = clean(name);
        if (LOCKED.includes(a)) fail(`${a} مربوط بالمرتبات والسلف والإيجارات ومينفعش يتشال`);
        if (get('SELECT 1 FROM expenses WHERE category=? AND is_purchase=0', a)) fail('الحساب ده عليه قيود — ادمجه في حساب تاني بدل ما تشيله');
        run('DELETE FROM expense_types WHERE name=?', a);
        log('حذف حساب', a);
      })],
    },
  };
};
