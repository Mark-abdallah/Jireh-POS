// شؤون العاملين: الإجازات وموافقاتها حسب الهيكل، وبوابة الموظف من الموبايل، وتقرير العاملين
const STATUS = { pending: 'مستنية الموافقة', approved: 'موافق عليها', rejected: 'مرفوضة' };

module.exports = ({ db, all, get, run, log, fail, money, amountOf, stamp, localDate, tx, hashPin, photos, user, policy }) => {
  const activeTypes = () => policy.read().leaveTypes.filter((t) => t.active);
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const addDays = (day, n) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return localDate(d); };
  const dayCount = (from, to) => Math.round((Date.parse(`${to}T12:00:00`) - Date.parse(`${from}T12:00:00`)) / 86400000) + 1;
  const minutesOf = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };

  const findEmployee = ({ id, pin }) => {
    const e = get('SELECT * FROM employees WHERE id=? AND active=1', Number(id));
    if (!e || !e.pin_hash || hashPin(pin, e.pin_salt) !== e.pin_hash) fail('الرقم السري غلط');
    return e;
  };
  const openRecord = (employeeId) => get('SELECT * FROM attendance WHERE employee_id=? AND out_at IS NULL AND in_ms > ? ORDER BY id DESC LIMIT 1', employeeId, Date.now() - 20 * 3600000);

  const leaveRow = (l) => ({
    id: l.id, employeeId: l.employee_id, name: l.name, manager: l.manager || '', type: l.type, from: l.from_day, to: l.to_day, days: l.days, reason: l.reason || '',
    hasFile: !!l.attachment, status: l.status, statusText: STATUS[l.status], requestedAt: l.requested_at, requestedBy: l.requested_by || '',
    decidedBy: l.decided_by || '', decidedAt: l.decided_at || '', note: l.decision_note || '',
  });
  const LEAVES = `SELECT l.*, e.name, m.name AS manager, e.manager_id FROM leaves l JOIN employees e ON e.id=l.employee_id LEFT JOIN employees m ON m.id=e.manager_id`;

  // قواعد الإجازات
  // القواعد جاية من الإعدادات: أقصى أيام، والإخطار قبلها، والأثر الرجعي، والمرفق
  function checkLeave(employee, { type, from, to, attachment }, { byHr = false } = {}) {
    const rule = activeTypes().find((t) => t.name === type) || fail(`اختار نوع الإجازة: ${activeTypes().map((t) => t.name).join(' أو ')}`);
    if (!isDate(from) || !isDate(to)) fail('اختار من يوم كام لحد يوم كام');
    if (to < from) fail('آخر يوم قبل أول يوم');
    const days = dayCount(from, to);
    if (days > rule.maxDays) fail(`${type} ${rule.maxDays} يوم متصلين بالكتير`);
    const today = localDate();
    if (!byHr) {
      const earliest = rule.noticeDays ? addDays(today, rule.noticeDays) : addDays(today, -rule.retroDays);
      if (from < earliest) {
        fail(rule.noticeDays ? `${type} لازم تتطلب قبلها بـ ${rule.noticeDays} يوم على الأقل — أقرب يوم ينفع ${earliest}`
          : rule.retroDays ? `${type} يتطلب في خلال ${rule.retroDays} يوم من أول يوم` : `${type} من النهارده أو بعد كده`);
      }
    }
    if (rule.fileAfterDays !== null && rule.fileAfterDays !== undefined && days > rule.fileAfterDays && !attachment) {
      fail(rule.fileAfterDays ? `${type} أكتر من ${rule.fileAfterDays} يوم لازم ترفق صورة (زي الكشف الطبي)` : `${type} لازم ترفق صورة`);
    }
    if (from < addDays(today, -365)) fail('التاريخ قديم أوي');
    const clash = get("SELECT from_day, to_day FROM leaves WHERE employee_id=? AND status IN ('pending','approved') AND from_day<=? AND to_day>=?", employee.id, to, from);
    if (clash) fail(`في إجازة متسجلة بالفعل من ${clash.from_day} لـ ${clash.to_day}`);
    return days;
  }

  function saveFile(attachment) {
    if (!attachment) return null;
    const file = String(attachment);
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(file) || file.length > 600000) fail('الكشف الطبي لازم يكون صورة');
    return photos.save(file);
  }

  function addLeave(employee, args, by, { byHr = false } = {}) {
    const days = checkLeave(employee, args, { byHr });
    const file = saveFile(args.attachment);
    const r = run('INSERT INTO leaves (employee_id, type, from_day, to_day, days, reason, attachment, status, requested_at, requested_by, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      employee.id, args.type, args.from, args.to, days, String(args.reason || '').trim().slice(0, 300), file,
      byHr ? 'approved' : 'pending', stamp(), by, byHr ? by : null, byHr ? stamp() : null);
    log(byHr ? 'إجازة متسجلة من شؤون العاملين' : 'طلب إجازة', `${employee.name}: ${args.type} ${days} يوم من ${args.from}`);
    return Number(r.lastInsertRowid);
  }

  function decide(leave, approve, by, note) {
    if (leave.status !== 'pending') fail('الطلب ده اتاخد فيه قرار قبل كده');
    if (!approve && !String(note || '').trim()) fail('اكتب سبب الرفض');
    // لو اتوافق على إجازة وفي حضور في نفس الأيام، الأيام دي بتفضل حضور عادي
    run('UPDATE leaves SET status=?, decided_by=?, decided_at=?, decision_note=? WHERE id=?', approve ? 'approved' : 'rejected', by, stamp(), String(note || '').trim(), leave.id);
    log(approve ? 'موافقة إجازة' : 'رفض إجازة', `${leave.name}: ${leave.type} ${leave.days} يوم من ${leave.from_day}`);
  }

  // المدير المباشر (من الهيكل) هو اللي بيوافق. اللي ملوش مدير بتوافق عليه شؤون العاملين
  const subordinates = (employeeId) => all('SELECT id, name, job FROM employees WHERE manager_id=? AND active=1 ORDER BY name', employeeId);
  const pendingForManager = (employeeId) => all(`${LEAVES} WHERE l.status='pending' AND e.manager_id=? ORDER BY l.from_day`, employeeId).map(leaveRow);
  const canDesk = (role) => ['hr', 'accountant', 'owner', 'programmer'].includes(role);

  // ---- ضيافة العاملين أثناء أيام العمل ----
  // القيمة الشهرية ÷ 30 × الأيام اللي اشتغلها فعلاً في الشهر، ناقص اللي استهلكه
  const workedDays = (employeeId, from, to) => get('SELECT COUNT(DISTINCT day) AS n FROM attendance WHERE employee_id=? AND day BETWEEN ? AND ?', employeeId, from, to).n;
  function mealsIn(e, from, to) {
    const months = new Set();
    for (let d = from.slice(0, 7); d <= to.slice(0, 7); d = addDays(`${d}-28`, 7).slice(0, 7)) months.add(d);
    let earned = 0;
    for (const m of months) earned += ((e.meal_allowance || 0) / 30) * workedDays(e.id, `${m}-01`, `${m}-31`);
    const used = get("SELECT COALESCE(SUM(hospitality),0) AS v FROM orders WHERE staff_id=? AND status='paid' AND substr(paid_at,1,10) BETWEEN ? AND ?", e.id, from, to).v;
    return { earned: money(earned), used: money(used) };
  }
  function allowance(employeeId, month = localDate().slice(0, 7)) {
    const e = get('SELECT * FROM employees WHERE id=? AND active=1', employeeId) || fail('اختار الموظف من القايمة الأول');
    const days = workedDays(e.id, `${month}-01`, `${month}-31`);
    const { earned, used } = mealsIn(e, `${month}-01`, `${month}-31`);
    return { id: e.id, name: e.name, monthly: e.meal_allowance || 0, days, earned, used, remaining: money(Math.max(0, earned - used)) };
  }

  // ---- بوابة الموظف (من غير حساب برنامج، باسمه ورقمه السري) ----
  function portal(args) {
    const e = findEmployee(args);
    const record = openRecord(e.id);
    const month = localDate().slice(0, 7);
    const days = all('SELECT day, in_at, out_at FROM attendance WHERE employee_id=? AND day LIKE ? ORDER BY in_ms DESC', e.id, `${month}-%`);
    return {
      name: e.name,
      job: e.job || '',
      schedule: { from: e.work_from || '09:00', to: e.work_to || '17:00' },
      manager: e.manager_id ? get('SELECT name FROM employees WHERE id=?', e.manager_id)?.name || '' : '',
      record: record ? { in_at: record.in_at } : null,
      month: days.map((d) => ({ day: d.day, in: d.in_at.slice(11, 16), out: d.out_at ? d.out_at.slice(11, 16) : '' })),
      leaves: all(`${LEAVES} WHERE l.employee_id=? ORDER BY l.id DESC LIMIT 30`, e.id).map(leaveRow),
      team: subordinates(e.id),
      approvals: pendingForManager(e.id),
      types: activeTypes().map((t) => ({ ...t, earliest: t.noticeDays ? addDays(localDate(), t.noticeDays) : addDays(localDate(), -t.retroDays) })),
      allowance: allowance(e.id),
    };
  }

  const publicApi = {
    portal,
    requestLeave: (args) => tx(db, () => {
      const e = findEmployee(args);
      return { id: addLeave(e, args, e.name) };
    }),
    decideLeave: (args) => tx(db, () => {
      const e = findEmployee(args);
      const leave = get(`${LEAVES} WHERE l.id=?`, Number(args.leaveId)) || fail('الطلب مش موجود');
      if (leave.manager_id !== e.id) fail('الموافقة على الطلب ده لمديره المباشر بس');
      decide(leave, !!args.approve, e.name, args.note);
      return { ok: true };
    }),
    cancelLeave: (args) => tx(db, () => {
      const e = findEmployee(args);
      const leave = get("SELECT * FROM leaves WHERE id=? AND employee_id=? AND status='pending'", Number(args.leaveId), e.id) || fail('تقدر تلغي طلب لسه مستني بس');
      run("UPDATE leaves SET status='rejected', decided_by=?, decided_at=?, decision_note='اتلغى من الموظف' WHERE id=?", e.name, stamp(), leave.id);
      return { ok: true };
    }),
    leaveFile: (args) => {
      const e = findEmployee(args);
      const leave = get(`${LEAVES} WHERE l.id=?`, Number(args.leaveId)) || fail('الطلب مش موجود');
      if (leave.employee_id !== e.id && leave.manager_id !== e.id) fail('مش مسموح');
      return leave.attachment ? photos.read(leave.attachment) : null;
    },
  };

  // ---- تقرير العاملين ----
  function hrReport({ from, to }) {
    if (!isDate(from) || !isDate(to) || to < from) fail('اختار الفترة');
    const today = localDate();
    const last = to < today ? to : addDays(today, -1);
    const months = [from.slice(0, 7), to.slice(0, 7)];
    const employees = all(`SELECT e.*, m.name AS manager FROM employees e LEFT JOIN employees m ON m.id=e.manager_id WHERE e.active=1 ORDER BY e.name`);
    const { offDays } = policy.read();
    // كل الأنواع اللي ظهرت في الفترة، حتى لو اتوقفت بعد كده
    const types = [...new Set([...policy.read().leaveTypes.map((t) => t.name), ...all('SELECT DISTINCT type FROM leaves').map((r) => r.type)])];
    // زي المرتبات: العدّ من أول يوم اشتغل فيه نظام الحضور، واللي ملوش أي تسجيل منقدرش نعتبره غايب
    const firstDay = get('SELECT MIN(day) AS d FROM attendance').d || '9999-12-31';
    const rows = employees.map((e) => {
      const tracked = !!get('SELECT 1 FROM attendance WHERE employee_id=?', e.id);
      const start = [from, e.hired_on || '', firstDay].sort().at(-1);
      const workdays = tracked && start <= last ? dayCount(start, last) : 0;
      const att = all('SELECT day, from_time, to_time, in_at, in_ms, out_ms FROM attendance WHERE employee_id=? AND day BETWEEN ? AND ?', e.id, from, to);
      const present = new Set(att.map((a) => a.day)).size;
      let late = 0;
      let worked = 0;
      let planned = 0;
      for (const a of att) {
        const diff = minutesOf(a.in_at.slice(11, 16)) - minutesOf(a.from_time);
        if (diff > 0 && diff < 720) late += diff;
        if (a.out_ms) {
          worked += (a.out_ms - a.in_ms) / 60000;
          let span = minutesOf(a.to_time) - minutesOf(a.from_time);
          if (span <= 0) span += 1440;
          planned += span;
        }
      }
      const leaves = all("SELECT type, from_day, to_day FROM leaves WHERE employee_id=? AND status='approved' AND from_day<=? AND to_day>=?", e.id, to, from);
      const byType = Object.fromEntries(types.map((t) => [t, 0]));
      for (const l of leaves) byType[l.type] = (byType[l.type] || 0) + dayCount(l.from_day > from ? l.from_day : from, l.to_day < to ? l.to_day : to);
      const leaveDays = Object.values(byType).reduce((s, n) => s + n, 0);
      const off = Math.round((workdays * offDays) / 30);
      const meals = mealsIn(e, from, to);
      const expected = Math.max(0, workdays - off - leaveDays);
      const absent = Math.max(0, workdays - present - leaveDays - off);
      const sums = Object.fromEntries(all(`SELECT a.kind, SUM(a.amount) AS total FROM adjustments a LEFT JOIN expenses x ON x.id=a.expense_id
        WHERE a.voided=0 AND COALESCE(x.voided,0)=0 AND a.employee_id=? AND a.month BETWEEN ? AND ? GROUP BY a.kind`, e.id, ...months).map((r) => [r.kind, r.total]));
      const paid = get(`SELECT COALESCE(SUM(s.net),0) AS net, COUNT(*) AS n FROM salaries s JOIN expenses x ON x.id=s.expense_id WHERE x.voided=0 AND s.employee_id=? AND s.month BETWEEN ? AND ?`, e.id, ...months);
      return {
        id: e.id, name: e.name, job: e.job || '', manager: e.manager || '', phone: e.phone || '', hiredOn: e.hired_on || '', schedule: `${e.work_from || '09:00'}-${e.work_to || '17:00'}`,
        baseSalary: e.base_salary, workdays, present, absent, late, hours: Math.round(worked / 6) / 10,
        // نسبة الحضور من الأيام المطلوبة، ونسبة الساعات من ساعات الشفتات اللي حضرها
        attendanceRate: expected ? Math.min(100, Math.round((present / expected) * 100)) : null,
        hoursRate: planned ? Math.min(100, Math.round((worked / planned) * 100)) : null,
        leaves: byType, mealAllowance: e.meal_allowance || 0, mealsEarned: meals.earned, mealsUsed: meals.used,
        pending: get("SELECT COUNT(*) AS n FROM leaves WHERE employee_id=? AND status='pending'", e.id).n,
        advances: money(sums['سلفة'] || 0), bonuses: money(sums['مكافأة'] || 0), deductions: money(sums['خصم'] || 0), salaries: money(paid.net),
      };
    });
    return {
      from, to, rows, types,
      leaves: all(`${LEAVES} WHERE l.from_day<=? AND l.to_day>=? ORDER BY l.from_day`, to, from).map(leaveRow),
    };
  }

  return {
    // عدد الطلبات المستنية اللي المستخدم ده يقدر يوافق عليها من البرنامج
    allowance,
    pendingFor: (u) => (u && canDesk(u.role) ? get("SELECT COUNT(*) AS n FROM leaves l JOIN employees e ON e.id=l.employee_id WHERE l.status='pending'").n : 0),
    public: publicApi,
    handlers: {
      leaves: [['hr', 'accountant'], ({ status } = {}) => ({
        types: activeTypes(),
        rows: all(`${LEAVES} ${status ? 'WHERE l.status=?' : ''} ORDER BY CASE l.status WHEN 'pending' THEN 0 ELSE 1 END, l.from_day DESC LIMIT 300`, ...(status ? [status] : [])).map(leaveRow),
        employees: all('SELECT id, name FROM employees WHERE active=1 ORDER BY name'),
      })],
      decideLeaveDesk: [['hr', 'accountant'], ({ leaveId, approve, note }) => tx(db, () => {
        const leave = get(`${LEAVES} WHERE l.id=?`, Number(leaveId)) || fail('الطلب مش موجود');
        decide(leave, !!approve, user().name, note);
      })],
      addLeaveDesk: [['hr', 'accountant'], (args) => tx(db, () => {
        const e = get('SELECT * FROM employees WHERE id=? AND active=1', Number(args.employeeId)) || fail('اختار الموظف من القايمة الأول');
        return addLeave(e, args, user().name, { byHr: true });
      })],
      leaveFileDesk: [['hr', 'accountant'], ({ leaveId }) => {
        const leave = get('SELECT attachment FROM leaves WHERE id=?', Number(leaveId)) || fail('الطلب مش موجود');
        return leave.attachment ? photos.read(leave.attachment) : null;
      }],
      hrReport: [['hr', 'accountant'], hrReport],
      employeesList: [['hr', 'accountant'], () => all(`SELECT e.id, e.name, e.job, e.phone, e.base_salary, e.hired_on, e.pin_hash IS NOT NULL AS hasPin, e.manager_id, e.work_from, e.work_to,
        e.meal_allowance, m.name AS manager FROM employees e LEFT JOIN employees m ON m.id=e.manager_id WHERE e.active=1 ORDER BY e.name`)],
      // الكاشير بيختار الموظف وقت الدفع ويشوف رصيده
      staffAllowances: ['cashier', () => all('SELECT id FROM employees WHERE active=1 AND meal_allowance > 0 ORDER BY name').map((e) => allowance(e.id))],
      hrPolicy: [['cashier', 'hr'], () => policy.read()],
      saveHrPolicy: [['hr', 'accountant'], (values) => { const saved = policy.save(values); log('تعديل قواعد شؤون العاملين'); return saved; }],
    },
  };
};
