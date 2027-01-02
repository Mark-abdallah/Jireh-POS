// كل منطق الشغل هنا، من غير أي اعتماد على Electron علشان يتختبر لوحده
const crypto = require('node:crypto');
const { tx } = require('./db');

const BASE_SUGAR = 'سكر بني';
// الأدوار مترتبة: كل دور فيه صلاحيات اللي تحته، وصاحب البيزنس فوق الكل
const ROLES = ['waiter', 'cashier', 'manager', 'accountant', 'owner', 'programmer'];
// شؤون العاملين دور جانبي: الموظفين والحضور والإجازات والمرتبات بس
const SIDE_ROLES = ['hr', 'chef', 'custom'];
// المحافظ لازم صورة الريسيت (لو إعداد الصور شغال)

const SPECIAL = 'اسبيشيال';

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d = new Date()) => `${localDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const passwords = require('./passwords');
const { labelOf, QUIET } = require('./audit');
const { hashPin, ensureAdmin } = require('./admin');
const { simple } = require('./plain-text');

function fail(message) {
  const e = new Error(message);
  e.userMessage = message;
  throw e;
}

const MAX_AMOUNT = 9999999;
function amountOf(value, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) fail(`${label} لازم يكون رقم صحيح`);
  if (n > MAX_AMOUNT) fail(`${label} كبير قوي — أقصى رقم 9,999,999`);
  return money(n);
}

const SETTING_LABELS = { guestReviews: 'تقييم العملاء من الموبايل', posParts: 'المكونات تظهر للكاشير قبل الإضافة', orderCycleDays: 'طلبية الموردين تكفي كام يوم', generalOrderDay: 'يوم طلبية التوريد العام', serviceOn: 'الخدمة', serviceRate: 'نسبة الخدمة', serviceTakeaway: 'الخدمة على التيك أواي', taxOn: 'الضريبة', taxRate: 'نسبة الضريبة', taxOnService: 'الضريبة على الخدمة', eventTaxed: 'الخدمة والضريبة على رسوم الحجز',
  requirePhotos: 'صور الإثبات إجبارية', payPhotos: 'صورة كل دفع إلكتروني إجبارية', tableCount: 'عدد الترابيزات', cafeName: 'اسم الكافيه', footer: 'آخر الإيصال', footerEn: 'آخر الإيصال (إنجليزي)', width: 'عرض الورق', cashierPrinter: 'طابعة الكاشير', kitchenPrinter: 'طابعة المطبخ', a4Printer: 'طابعة A4',
  tablets: 'الموبايل والتابلت', staffOnline: 'دخول الفريق من أي مكان', port: 'المنفذ', hostIp: 'عنوان الجهاز', guestOrders: 'طلب العميل من الموبايل', guestOnline: 'طلب العميل من باقة الموبايل', guestRing: 'رنة أوردر الترابيزة', waiterRing: 'رنة موبايل الويتر', guestApproval: 'موافقة الكاشير على طلبات الموبايل', dueAlertDays: 'أيام تنبيه السداد', expiryAlertDays: 'أيام تنبيه الصلاحية', wasteCharge: 'تحميل الهالك على الموظف', wasteBasis: 'أساس تحميل الهالك',
  wasteFirstPct: 'تحميل أول مرة %', wasteSecondPct: 'تحميل تاني مرة %', wasteThirdPct: 'تحميل تالت مرة %', countCharge: 'تحميل عجز الجرد', cashierCharge: 'تحميل عجز الدرج على الكاشير', countReviewPct: 'نسبة مراجعة الجرد', backupAt: 'ساعة النسخة اليومية' };

// admin: حساب الأدمن الواحد اللي نازل مع النسخة. من غيره (نسخة التطوير) صاحب البيزنس والمبرمج الاتنين فوق الكل
function createApi(db, photos = { save: () => 'photo.jpg', read: () => null }, { admin = null } = {}) {
  let user = null;
  let device = 'جهاز الكاشير';
  let logged = 0; // عدد اللي اتسجل في السجل من أول التشغيل
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const get = (sql, ...p) => db.prepare(sql).get(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  if (admin) tx(db, () => ensureAdmin({ get, all, run, stamp }, admin));
  // أي تغيير في سعر خامة بيتسجل: السعر الجديد والقديم والتاريخ ومين غيّره
  const setCost = (id, price, source, ref = null, note = '') => {
    const ing = get('SELECT unit_cost FROM ingredients WHERE id=?', id);
    if (!ing || Math.abs(ing.unit_cost - price) < 1e-9) return;
    run('UPDATE ingredients SET unit_cost=? WHERE id=?', price, id);
    run('INSERT INTO price_history (ingredient_id, price, prev_price, at, by, source, ref, note) VALUES (?,?,?,?,?,?,?,?)', id, price, ing.unit_cost, stamp(), user?.name ?? '', source, ref, note);
  };

  // إثبات المصروف: صورة الفاتورة أو الإيصال بتتحفظ على الجهاز، ومطلوبة لو الإعداد شغال
  const proof = (photo, kind, required = true) => {
    if (!photo) {
      if (required && Object.fromEntries(all('SELECT * FROM settings').map((r) => [r.key, r.value])).requirePhotos !== '0') fail('لازم ترفق صورة الفاتورة أو الإيصال');
      return null;
    }
    const data = String(photo);
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > 900000) fail('الصورة مش صالحة — صوّرها تاني');
    return photos.save(data, { folder: 'proofs', label: kind }) || 'photo.jpg';
  };

  const pays = require('./pay-methods')({ db, all, get, run, log: (...a) => log(...a), fail, tx });
  const { METHODS } = pays;

  // أي فلوس بتتحول (فيزا / إنستاباي / فودافون كاش) داخلة أو خارجة: لازم صورتها علشان المراجعة. الإعداد ماشي مع صور المصروفات لحد ما يتحدد لوحده
  const payProof = (photo, method, kind = 'payment') => {
    if (method === 'كاش' || method === 'آجل') return null;
    const s = Object.fromEntries(all("SELECT key, value FROM settings WHERE key IN ('payPhotos','requirePhotos')").map((r) => [r.key, r.value]));
    if (!photo && (s.payPhotos || s.requirePhotos) !== '0') fail(`لازم صورة إيصال ${method} — افتح الكود وصوّرها من الموبايل أو اختارها من الجهاز`);
    return proof(photo, kind, false);
  };

  const slots = new Map();
  const SLOT_LIFE = 15 * 60 * 1000;
  // الموبايل بيبعت الصورة على الكود اللي الكاشير فتحه (من غير دخول، الكود نفسه هو الإذن)
  const uploadSlot = ({ token, photo }) => {
    const s = slots.get(String(token || ''));
    if (!s || Date.now() - s.at > SLOT_LIFE) fail('الكود انتهى — اطلب من الكاشير يفتحه تاني');
    const data = String(photo || '');
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > 900000) fail('الصورة مش صالحة — صوّرها تاني');
    s.photo = data;
    return { ok: true };
  };
  const OPS_SKIP = ['دخول', 'خروج', 'محاولة دخول غلط', 'دفع', 'إرسال للمطبخ', 'ويتر', 'طلب من العميل', 'حذف صنف', 'قفل ترابيزة فاضية', 'إلغاء تيك أواي فاضي', 'فتح أوردر', 'إضافة صنف', 'تعديل كمية', 'طباعة الحساب', 'طباعة', 'طباعة تقرير'];
  const OPS_WHERE = `WHERE a.action NOT IN (${OPS_SKIP.map((x) => `'${x}'`).join(',')}) AND a.user IN (SELECT name FROM users WHERE role NOT IN ('accountant','owner','programmer'))`;
  const log = (action, details) => {
    logged += 1;
    return run('INSERT INTO audit_log (at, user, action, details, role, device) VALUES (?,?,?,?,?,?)', stamp(), user?.name ?? '', action, details ?? '', user?.role ?? '', device);
  };

  // حساب صاحب البيزنس أو المبرمج محدش غيرهم يلمسه، والحساب الخاص ميديش حد صلاحيات أكتر من اللي معاه
  const tops = admin ? ['programmer'] : ['owner', 'programmer'];
  const top = (u) => tops.includes(u?.role);
  const mayManage = (...people) => {
    const list = people.filter(Boolean);
    if (admin && list.some(top)) fail('حساب الأدمن ثابت — مينفعش يتغير أو يتوقف أو يتعمل غيره');
    if (!user || top(user)) return;
    if (admin && user.role !== 'owner' && list.some((u) => u.role === 'owner')) fail('حساب صاحب البيزنس محدش يغيّره غيره أو الأدمن');
    if (list.some(top) && get("SELECT 1 FROM users WHERE role IN ('owner','programmer') AND active=1")) fail('حساب صاحب البيزنس أو المبرمج محدش يغيّره غيرهم');
    if (admin || user.role === 'custom') { const mine = perms.grantsOf(user); if (list.some((u) => perms.grantsOf(u).some((f) => !mine.includes(f)))) fail('مينفعش تدي أو تغيّر حساب صلاحياته أكتر من صلاحياتك'); }
  };
  const addUser = ({ name, pin, role }) => {
    if (!String(name || '').trim()) fail('اكتب اسم المستخدم');
    mayManage(get('SELECT name, role FROM users WHERE name=?', String(name).trim()), { name: String(name).trim(), role });
    passwords.check(pin, { get, fail }, name);
    if (!ROLES.includes(role) && !SIDE_ROLES.includes(role)) fail('اختار الصلاحية');
    const only = all("SELECT name FROM users WHERE role IN ('accountant','owner','programmer') AND active=1");
    if (!['accountant', 'owner', 'programmer'].includes(role) && only.length === 1 && only[0].name === name.trim()) fail('لازم يفضل محاسب أو صاحب البيزنس واحد على الأقل');
    const salt = crypto.randomBytes(16).toString('hex');
    run('INSERT INTO users (name, role, salt, hash, pw_changed_at, pw_changed_by, pw_strength) VALUES (?,?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET role=excluded.role, salt=excluded.salt, hash=excluded.hash, active=1, pw_changed_at=excluded.pw_changed_at, pw_changed_by=excluded.pw_changed_by, pw_strength=excluded.pw_strength',
      name.trim(), role, salt, hashPin(pin, salt), stamp(), user?.name ?? 'أول تشغيل', passwords.strength(pin));
  };

  // صلاحيات كل مستخدم من شاشة الصلاحيات (صاحب البيزنس بيحددها)
  const perms = require('./permissions')({ get, run, fail, tops });
  // can: من صلاحياته. on: من صلاحياته والميزة مفتوحة في السيستم
  const can = (feature) => perms.grantsOf(user).includes(feature);
  const on = (feature) => perms.featuresOf(user).includes(feature);
  const withFeatures = (u) => { if (!u) return null; const { closed, hidden } = perms.read(); return { ...u, admin: top(u), features: perms.featuresOf(u), closed, hidden }; };
  // التكلفة والأرباح لأصحاب صلاحية التقارير
  const isBoss = () => can('reports');

  function currentShift() {
    const open = get('SELECT * FROM shifts WHERE closed_at IS NULL ORDER BY id DESC LIMIT 1');
    if (open) {
      // وردية فاضية اتفتحت بعد تقفيل امبارح تاخد تاريخ النهارده
      const used = open.opening_cash || get('SELECT 1 FROM orders WHERE shift_id=?', open.id) || get('SELECT 1 FROM expenses WHERE shift_id=?', open.id) || get('SELECT 1 FROM event_deposits WHERE shift_id=?', open.id) || get('SELECT 1 FROM customer_payments WHERE shift_id=?', open.id) || get('SELECT 1 FROM transfers WHERE shift_id=?', open.id);
      if (used || open.business_date === localDate()) return open;
      run('UPDATE shifts SET business_date=?, opened_at=?, opened_by=? WHERE id=?', localDate(), stamp(), user.name, open.id);
      return get('SELECT * FROM shifts WHERE id=?', open.id);
    }
    const r = run('INSERT INTO shifts (business_date, opened_at, opened_by) VALUES (?,?,?)', localDate(), stamp(), user.name);
    return get('SELECT * FROM shifts WHERE id=?', r.lastInsertRowid);
  }

  const openOrder = (id) => get("SELECT * FROM orders WHERE id=? AND status='open'", id) || fail('الأوردر مش مفتوح');

  // الضريبة والخدمة: بتتحسب على الأوردر بعد الخصم والضيافة. الخدمة للصالة (والتيك أواي لو متفعلة)، والضريبة على المبلغ + الخدمة
  const rates = () => {
    const s = Object.fromEntries(all('SELECT * FROM settings').map((r) => [r.key, r.value]));
    return {
      service: s.serviceOn === '1' ? Number(s.serviceRate) || 0 : 0,
      serviceTakeaway: s.serviceTakeaway === '1',
      tax: s.taxOn === '1' ? Number(s.taxRate) || 0 : 0,
      taxOnService: s.taxOnService !== '0',
      eventTaxed: s.eventTaxed === '1',
      noRate: [['serviceOn', 'serviceRate', 'الخدمة'], ['taxOn', 'taxRate', 'الضريبة']].filter(([on, rate]) => s[on] === '1' && !(Number(s[rate]) > 0)).map((x) => x[2]), // مفتوحة ومن غير نسبة
    };
  };
  // رسوم الحجز بتدخل في حساب الخدمة والضريبة لو الإعداد مفتوح بس
  const chargesOf = (type, items, fee = 0) => {
    const r = rates();
    const net = money(items + (r.eventTaxed ? fee : 0));
    const service = net > 0 && r.service && (type === 'صالة' || r.serviceTakeaway) ? money((net * r.service) / 100) : 0;
    const tax = net > 0 && r.tax ? money(((net + (r.taxOnService ? service : 0)) * r.tax) / 100) : 0;
    return { service, tax };
  };

  function orderFull(id) {
    const order = get('SELECT * FROM orders WHERE id=?', id);
    if (!order) fail('الأوردر مش موجود');
    order.items = all('SELECT * FROM order_items WHERE order_id=? ORDER BY COALESCE(for_item, id), id', id); // كل إضافة ورا صنفها
    order.payments = all('SELECT method, amount, photo FROM payments WHERE order_id=?', id);
    order.subtotal = money(order.items.reduce((s, i) => s + i.price * i.qty, 0));
    order.event = events.forOrder(order);
    order.customer = credit.nameOf(order.customer_id);
    if (order.status === 'open' || order.status === 'hosp') {
      order.event_fee = order.event?.fee || 0;
      // الخصم المتسجل على الأوردر قبل الطباعة: النسبة بتتحسب من جديد لو الأصناف اتغيرت
      order.discount = order.status === 'hosp' ? 0 : order.discount_pct ? money((order.subtotal * order.discount_pct) / 100) : Math.min(order.discount || 0, order.subtotal);
      Object.assign(order, chargesOf(order.type, money(order.subtotal - order.discount), order.event_fee));
      order.rates = rates(); // شاشة الدفع تحسب بالنسبة الشغالة دلوقتي، حتى لو الشاشة مفتوحة من قبل تغييرها
    }
    // الديبوزيت اتدفع وقت الحجز، فالمطلوب دلوقتي هو الباقي بس
    if (order.status !== 'paid') order.deposit = order.event?.deposit || 0;
    order.gross_due = order.status === 'paid' ? order.total : money(order.subtotal - (order.discount || 0) + order.event_fee + order.service + order.tax);
    order.due = money(order.gross_due - order.deposit);
    if (order.status === 'open') order.auto_pack = packing.autoOf(order);
    if (!isBoss()) {
      delete order.cost;
      order.items.forEach((i) => { delete i.cost; delete i.supply_cost; });
    }
    return order;
  }

  // مكونات صنف واحد بعد تبديل اللبن والتحلية
  function recipeOf(item) {
    if (item.pack_id) return [{ ...get('SELECT * FROM ingredients WHERE id=?', item.pack_id), qty: 1 }];
    const inside = packing.skips(item); // كوباية داخلية
    const rows = all('SELECT r.qty, i.* FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=? ORDER BY r.rowid', item.product_id);
    const base = (item.sweetener_id || item.sweet_level) && (rows.find((r) => r.name === BASE_SUGAR && r.sweetener_dose > 0) || rows.find((r) => r.sweetener_dose > 0));
    const ownMilk = extras.milk.own(item.product_id); // الوصفة اللي متحدد فيها أنواع اللبن وكمياتها
    const poured = ownMilk && { ...get('SELECT * FROM ingredients WHERE id=?', item.milk_id || ownMilk.first), qty: ownMilk.qty(item.milk_id || ownMilk.first) ?? ownMilk.line?.qty ?? 0 };
    const milk = item.milk_id ? extras.milk.base()?.id : null;
    const own = rows.map((row) => {
        if (ownMilk && row.id === ownMilk.line?.id) return poured;
        if (!ownMilk && item.milk_id && row.id === milk) {
          return { ...get('SELECT * FROM ingredients WHERE id=?', item.milk_id), qty: row.qty };
        }
        if (row === base) {
          const s = item.sweetener_id ? get('SELECT * FROM ingredients WHERE id=?', item.sweetener_id) : row;
          if (!(s?.sweetener_dose > 0)) return row;
          // التحلية المختارة بكمية الدرجة المختارة بدل تحلية الوصفة
          return { ...s, qty: extras.sweet.amountFor(item.product_id, row, s, item.sweet_level) };
        }
        return row;
      });
    if (ownMilk && !ownMilk.line) own.push(poured);
    // المشروب ملوش تحلية في وصفته والعميل اختار درجة
    if ((item.sweet_level || item.sweetener_id) && !base && !rows.some((r) => r.sweetener_dose > 0)) {
      const line = extras.sweet.added();
      const s = item.sweetener_id ? get('SELECT * FROM ingredients WHERE id=? AND sweetener_dose > 0', item.sweetener_id) : line;
      if (line && s) own.push({ ...s, qty: extras.sweet.amountFor(item.product_id, line, s, item.sweet_level) });
    }
    const used = own.filter((row) => row.qty !== 0 && !(inside && packing.isPack(row)));
    // التيك أواي: تغليف المجموعة (كب هولدر، كيس، طبق…) على اللي في الوصفة
    return [...used, ...packing.wraps(item).filter((w) => !used.some((r) => r.id === w.id))];
  }

  const moveStock = (ingredientId, qty, { orderId = null, purchaseId = null, invoiceId = null, batchId = null, wasteId = null } = {}) => {
    run('UPDATE ingredients SET stock = stock + ? WHERE id=?', qty, ingredientId);
    run('INSERT INTO stock_moves (order_id, purchase_id, ingredient_id, qty, at, invoice_id, batch_id, waste_id) VALUES (?,?,?,?,?,?,?,?)', orderId, purchaseId, ingredientId, qty, stamp(), invoiceId, batchId, wasteId);
    if (qty > 0 && (invoiceId || purchaseId)) supply.received(ingredientId, invoiceId ? `invoice_id:${invoiceId}` : `purchase_id:${purchaseId}`);
  };

  const reverseMoves = (column, id) => {
    for (const m of all(`SELECT * FROM stock_moves WHERE ${column}=?`, id)) {
      run('UPDATE ingredients SET stock = stock - ? WHERE id=?', m.qty, m.ingredient_id);
    }
    run(`DELETE FROM stock_moves WHERE ${column}=?`, id);
    supply.returned(`${column}:${id}`);
  };

  // كل مبلغ دخل: أوردر إيه، بكام، إزاي، ومين سجّله
  // الفلوس اللي بتتدفع لمورد بتتسجل في المشتريات علشان تظهر في الدرج والتقارير
  const supplierExpense = (item, amount, method, supplier, note, fromDrawer, photo) => {
    if (!METHODS.includes(method)) fail('اختار طريقة الدفع');
    return Number(run('INSERT INTO expenses (category, kind, amount, method, supplier, note, is_purchase, shift_id, at, by, from_drawer, photo) VALUES (?,?,?,?,?,?,1,?,?,?,?,?)',
      item, 'مشتريات', amount, method, supplier, note || '', currentShift().id, stamp(), user.name, fromDrawer ? 1 : 0, payProof(photo, method)).lastInsertRowid);
  };

  // مشتريات كاش باسم مورد من القائمة: تظهر كمان في كشف حسابه
  const linkSupplier = (expenseId, supplierName, item, qty, amount, method) => {
    const supplier = supplierName && get('SELECT id FROM suppliers WHERE name=?', supplierName);
    if (supplier) run('INSERT INTO supplier_txns (supplier_id, item, qty, total, paid, method, expense_id, note, at, by) VALUES (?,?,?,?,?,?,?,?,?,?)',
      supplier.id, item, qty ?? null, amount, amount, method, expenseId, '', stamp(), user.name);
  };
  const unlinkSupplier = (expenseId) => {
    for (const t of all('SELECT id FROM supplier_txns WHERE expense_id=? AND voided=0 AND total=paid AND total>0', expenseId)) {
      reverseMoves('purchase_id', -t.id);
      run('UPDATE supplier_txns SET voided=1 WHERE id=?', t.id);
    }
  };
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  // اللي لسه علينا من كل فاتورة: الدفعات بتتخصم من الأقرب في ميعاد السداد الأول
  function openDues() {
    const txns = all(`SELECT t.*, s.name AS supplier, CASE WHEN e.voided=1 THEN 0 ELSE t.paid END AS paid_now FROM supplier_txns t
      JOIN suppliers s ON s.id=t.supplier_id LEFT JOIN expenses e ON e.id=t.expense_id WHERE t.voided=0 ORDER BY t.id`);
    const today = localDate();
    const dues = [];
    for (const supplierId of new Set(txns.map((t) => t.supplier_id))) {
      const mine = txns.filter((t) => t.supplier_id === supplierId);
      let pool = mine.filter((t) => t.total === 0).reduce((s, t) => s + t.paid_now, 0);
      const open = mine.filter((t) => t.total > t.paid_now).sort((a, b) => (a.due_on || a.at).localeCompare(b.due_on || b.at));
      for (const t of open) {
        const used = Math.min(pool, t.total - t.paid_now);
        pool -= used;
        const remaining = money(t.total - t.paid_now - used);
        if (remaining > 0) dues.push({ id: t.id, supplierId, supplier: t.supplier, item: t.item, at: t.at, total: t.total, dueOn: t.due_on || '', remaining, days: t.due_on ? daysBetween(today, t.due_on) : null });
      }
    }
    return dues.sort((a, b) => (a.dueOn || '9999').localeCompare(b.dueOn || '9999'));
  }

  // رصيد سابق: اللي كان علينا للمورد قبل البرنامج. رصيد واحد لكل مورد بيتعدل في مكانه، ومش مشتريات ولا بيأثر على المخزن أو الأرباح
  function openingBalance(supplier, amount, dueOn) {
    const value = amountOf(amount || 0, `رصيد ${supplier.name}`);
    const due = value ? String(dueOn || '') : '';
    if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due)))) fail(`ميعاد سداد ${supplier.name} مش صحيح`);
    const old = get('SELECT * FROM supplier_txns WHERE supplier_id=? AND opening=1 AND voided=0', supplier.id);
    if (value === (old?.total || 0) && due === (old?.due_on || '')) return false;
    const rest = supplierOwed(supplier.id) - (old?.total || 0);
    if (money(rest + value) < 0) fail(`اندفع لـ ${supplier.name} أكتر من الرصيد ده — أقل رصيد ينفع ${money(-rest)} ج`);
    if (!old) run("INSERT INTO supplier_txns (supplier_id, item, total, paid, method, note, at, by, due_on, opening) VALUES (?,'رصيد سابق',?,0,'','',?,?,?,1)", supplier.id, value, stamp(), user.name, due);
    else if (value) run('UPDATE supplier_txns SET total=?, due_on=? WHERE id=?', value, due, old.id);
    else run('UPDATE supplier_txns SET voided=1 WHERE id=?', old.id);
    log('رصيد مورد سابق', `${supplier.name}: ${old ? `${old.total} ← ` : ''}${value}${due ? ` — السداد ${due}` : ''}`);
    return true;
  }
  const supplierOwed = (id) => money(get('SELECT COALESCE(SUM(t.total - CASE WHEN e.voided=1 THEN 0 ELSE t.paid END), 0) AS v FROM supplier_txns t LEFT JOIN expenses e ON e.id=t.expense_id WHERE t.voided=0 AND t.supplier_id=?', id).v);

  function supplierInvoice({ supplierId, ingredientId, item, qty, total, terms, paid, method, fromDrawer, note, dueOn, photo }) {
    const supplier = get('SELECT * FROM suppliers WHERE id=?', supplierId) || fail('اختار المورد من القايمة الأول');
    const value = amountOf(total, 'قيمة الفاتورة');
    if (!value) fail('اكتب قيمة الفاتورة');
    const now = terms === 'كاش' ? value : amountOf(paid || 0, 'المدفوع');
    if (now > value) fail('المدفوع أكبر من الفاتورة');
    const due = now < value ? String(dueOn || '') : '';
    if (now < value && !/^\d{4}-\d{2}-\d{2}$/.test(due)) fail('اختار ميعاد السداد');
    const ing = ingredientId ? get('SELECT * FROM ingredients WHERE id=?', ingredientId) : null;
    const quantity = ing ? amountOf(qty, 'الكمية') : null;
    if (ing && !quantity) fail('اكتب الكمية — رقم أكبر من صفر');
    const label = ing?.name ?? String(item || '').trim();
    if (!label) fail('اكتب اسم المشتريات');
    const expenseId = now ? supplierExpense(label, now, method, supplier.name, note, fromDrawer, photo) : null;
    const r = run('INSERT INTO supplier_txns (supplier_id, item, qty, total, paid, method, expense_id, note, at, by, due_on) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      supplier.id, label, quantity, value, now, now ? method : '', expenseId, note || '', stamp(), user.name, due);
    if (ing) {
      // بالسالب علشان ميتلخبطش مع أرقام المصروفات
      moveStock(ing.id, quantity, { purchaseId: -Number(r.lastInsertRowid) });
      setCost(ing.id, value / quantity, 'supplier', Number(r.lastInsertRowid));
    }
    log('فاتورة مورد', `${supplier.name}: ${label} ${value} (مدفوع ${now}${due ? ` — السداد ${due}` : ''})`);
  }

  const supplierNames = () => all('SELECT name FROM suppliers ORDER BY name').map((s) => s.name);

  const ownerRows = (shiftId) => all('SELECT id, kind, amount, details, note, at, by FROM owner_draws WHERE shift_id=? AND voided=0 ORDER BY id', shiftId);
  const receiptsOf = (shiftId) => all("SELECT o.id, o.table_no, p.method, p.amount, o.paid_at AS at, o.paid_by AS by FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.shift_id=? AND o.status='paid' ORDER BY o.paid_at DESC, p.id DESC", shiftId);

  // فلوس الديبوزيت: بتدخل الدرج يوم ما اتدفعت، والمردود بيخرج منه يوم ما اترد (بالسالب)
  const DEPOSITS = 'FROM event_deposits d JOIN events e ON e.id=d.event_id JOIN shifts s ON s.id=d.shift_id WHERE d.voided=0';
  const depositsOf = (shiftId) => all(`SELECT d.id, d.event_id, d.amount, d.method, d.at, d.by, d.photo, e.customer, e.kind ${DEPOSITS} AND d.shift_id=? ORDER BY d.id DESC`, shiftId);
  const depositsBy = (from, to) => all(`SELECT d.method, SUM(d.amount) AS amount ${DEPOSITS} AND s.business_date BETWEEN ? AND ? GROUP BY d.method`, from, to);
  // اللي اتحصّل فعلاً في الفترة بكل طريقة: مدفوعات الأوردرات + الديبوزيت
  const collected = (orders, deposits) => pays.within([...orders, ...deposits]).map((method) => ({ method, amount: money([...orders, ...deposits].filter((r) => r.method === method).reduce((s, r) => s + r.amount, 0)) })).filter((r) => [...orders, ...deposits].some((x) => x.method === r.method));

  // الموظف صاحب الحساب: اللي اتربط بيه من المستخدمين، ولو متربطش فالموظف اللي بنفس الاسم. 0 = الحساب مش لموظف
  function employeeOf(name) {
    const u = get('SELECT employee_id FROM users WHERE name=?', name);
    if (!u || u.employee_id === 0) return null;
    if (u.employee_id) return get('SELECT id, name FROM employees WHERE id=? AND active=1', u.employee_id) || null;
    const same = all('SELECT id, name FROM employees WHERE active=1').filter((e) => simple(e.name).trim() === simple(name).trim());
    return same.length === 1 ? same[0] : null;
  }
  const chargesCashier = () => settingsObject().cashierCharge !== '0';
  // عجز كاش الدرج بينزل خصم على مرتب اللي فاتح الحساب وقت التقفيل. الإلكتروني لأ: فرقه غالباً خانة اتسابت فاضية
  function chargeShort(shift, short) {
    const who = short > 0 && chargesCashier() && employeeOf(user.name);
    if (!who) return null;
    const id = Number(run("INSERT INTO adjustments (employee_id, month, kind, amount, note, at, by) VALUES (?,?,'خصم',?,?,?,?)", who.id, waste.salaryMonth(who.id), short, `عجز درج ${shift.business_date}`, stamp(), user.name).lastInsertRowid);
    run('UPDATE shifts SET charge_id=? WHERE id=?', id, shift.id);
    log('عجز الدرج', `${short} ج يوم ${shift.business_date} على ${who.name}`);
    return who;
  }

  function shiftSummary(shiftId) {
    const shift = get('SELECT * FROM shifts WHERE id=?', shiftId);
    const paid = all("SELECT p.method, SUM(p.amount) AS amount FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.shift_id=? AND o.status='paid' GROUP BY p.method", shiftId);
    const spent = all('SELECT method, SUM(amount) AS amount FROM expenses WHERE shift_id=? AND voided=0 AND from_drawer=1 GROUP BY method', shiftId);
    const sum = (rows, test) => money(rows.filter((r) => test(r.method)).reduce((s, r) => s + r.amount, 0));
    const cashSales = sum(paid, (m) => m === 'كاش');
    const cashSpent = sum(spent, (m) => m === 'كاش');
    const deposits = depositsOf(shiftId);
    const depositCash = sum(deposits, (m) => m === 'كاش');
    const depositElectronic = sum(deposits, (m) => m !== 'كاش');
    const collections = credit.collectionsOf(shiftId);
    const collectedCash = sum(collections, (m) => m === 'كاش');
    const collectedElectronic = sum(collections, (m) => m !== 'كاش');
    const credits = credit.billsOf(shiftId);
    const moved = transfers.of(shiftId);
    const movedCash = transfers.cashOf(moved);
    const electronicLeft = transfers.electronic([...paid, ...deposits, ...collections], moved);
    const ownerCash = money(get("SELECT COALESCE(SUM(amount),0) AS v FROM owner_draws WHERE shift_id=? AND voided=0 AND kind='مسحوبات شخصية'", shiftId).v);
    const held = all("SELECT id FROM orders WHERE status='hosp' AND shift_id=? ORDER BY id", shiftId).map((o) => orderFull(o.id));
    return {
      ...shift,
      charged: shift?.charge_id ? get('SELECT e.name, a.amount FROM adjustments a JOIN employees e ON e.id=a.employee_id WHERE a.id=? AND a.voided=0', shift.charge_id) || null : null,
      ownerCash,
      transfers: moved,
      transferOut: movedCash.out,
      transferIn: movedCash.in,
      electronicLeft,
      held: held.map((o) => ({ id: o.id, table_no: o.table_no, type: o.type, due: o.due, reason: o.hosp_reason, by: o.hosp_by })),
      heldTotal: money(held.reduce((s, o) => s + o.due, 0)),
      payments: paid,
      deposits,
      depositCash,
      credits,
      creditTotal: credit.total(credits),
      collections,
      collectedCash,
      collectedElectronic,
      depositElectronic,
      cashSales,
      cashSpent,
      expectedCash: money(shift.opening_cash + cashSales + depositCash + collectedCash + movedCash.in - movedCash.out - cashSpent - ownerCash),
      expectedElectronic: sum(electronicLeft, () => true),
      openOrders: get("SELECT COUNT(*) AS n FROM orders WHERE status='open' AND (event_main=1 OR EXISTS (SELECT 1 FROM order_items WHERE order_id=orders.id))").n,
    };
  }

  function report({ from, to }) {
    const range = [from, to];
    const paidWhere = "o.status='paid' AND s.business_date BETWEEN ? AND ?";
    const join = 'orders o JOIN shifts s ON s.id=o.shift_id';
    const totals = get(`SELECT COUNT(*) AS orders, COALESCE(SUM(o.subtotal),0) AS gross, COALESCE(SUM(o.discount),0) AS discount,
      COALESCE(SUM(o.hospitality),0) AS hospitality, COALESCE(SUM(o.event_fee),0) AS events, COALESCE(SUM(o.service),0) AS service, COALESCE(SUM(o.tax),0) AS tax, COALESCE(SUM(o.total - o.service - o.tax),0) AS net, COALESCE(SUM(o.cost),0) AS cost FROM ${join} WHERE ${paidWhere}`, ...range);
    const spend = get(`SELECT COALESCE(SUM(CASE WHEN e.is_purchase=0 THEN e.amount END),0) AS expenses, COALESCE(SUM(CASE WHEN e.is_purchase=1 THEN e.amount END),0) AS purchases
      FROM expenses e JOIN shifts s ON s.id=e.shift_id WHERE e.voided=0 AND s.business_date BETWEEN ? AND ?`, ...range);
    // الديبوزيت اللي مرجعش لحجز اتلغى: إيراد حجوزات في يوم الإلغاء
    const kept = money(get('SELECT COALESCE(SUM(e.kept),0) AS v FROM events e JOIN shifts s ON s.id=e.kept_shift WHERE s.business_date BETWEEN ? AND ?', ...range).v);
    totals.events += kept; totals.net += kept;
    // مشتريات المناسبات اتشرت لحدث معين ومش داخلة مخزن، فبتتخصم من الربح على طول
    const eventCost = money(get('SELECT COALESCE(SUM(p.total),0) AS v FROM purchases p JOIN shifts s ON s.id=p.shift_id WHERE p.voided=0 AND p.event_id IS NOT NULL AND s.business_date BETWEEN ? AND ?', ...range).v);
    // الهالك وفرق الجرد خسارة في المخزن من غير بيع، فبيتخصموا من الربح
    const waste = money(get('SELECT COALESCE(SUM(w.cost),0) AS v FROM waste w JOIN shifts s ON s.id=w.shift_id WHERE w.voided=0 AND s.business_date BETWEEN ? AND ?', ...range).v);
    const countDiff = money(get('SELECT COALESCE(SUM((actual_qty - system_qty) * unit_cost),0) AS v FROM stock_counts WHERE at BETWEEN ? AND ? || \'~\'', ...range).v);
    // إهلاك الأصول الثابتة بيتخصم من الربح كل شهر لحد ما الأصل يخلص عمره
    const depreciation = depreciationRange(from, to);
    // بيع أو تخريد أصل: الفرق بين اللي اتباع بيه وقيمته الدفترية بيدخل الربح
    const assetGain = money(all('SELECT * FROM assets WHERE disposed_on BETWEEN ? AND ?', ...range).reduce((t, a) => t + disposalGain(a), 0));
    const shortage = get('SELECT COALESCE(SUM(actual_cash - expected_cash),0) AS cash, COALESCE(SUM(actual_electronic - expected_electronic),0) AS electronic FROM shifts WHERE closed_at IS NOT NULL AND business_date BETWEEN ? AND ?', ...range);
    return {
      from, to, ...Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, k === 'orders' ? v : money(v)])), expenses: money(spend.expenses), purchases: money(spend.purchases),
      kept,
      eventCost,
      grossProfit: money(totals.net - totals.cost - eventCost),
      waste,
      countDiff,
      depreciation,
      assetGain,
      profit: money(totals.net - totals.cost - eventCost - spend.expenses - waste + countDiff - depreciation + assetGain),
      cashDiff: money(shortage.cash),
      electronicDiff: money(shortage.electronic),
      owed: money(openDues().reduce((s, d) => s + d.remaining, 0)),
      byMethod: collected(all(`SELECT p.method, SUM(p.amount) AS amount FROM payments p JOIN orders o ON o.id=p.order_id JOIN shifts s ON s.id=o.shift_id WHERE ${paidWhere} GROUP BY p.method`, ...range), [...depositsBy(...range), ...credit.collectedBy(...range)]),
      creditGiven: credit.given(...range),
      creditCollected: credit.total(credit.collectedBy(...range)),
      creditOwed: credit.total(credit.owing().map((c) => ({ amount: c.balance }))),
      deposits: money(depositsBy(...range).reduce((s, r) => s + r.amount, 0)),
      byType: all(`SELECT o.type, COUNT(*) AS orders, SUM(o.total - o.service - o.tax) AS amount FROM ${join} WHERE ${paidWhere} GROUP BY o.type`, ...range),
      products: all(`SELECT i.name, SUM(i.qty) AS qty, SUM(i.price*i.qty) AS sales, SUM(i.price*i.qty - i.cost) AS profit
        FROM order_items i JOIN orders o ON o.id=i.order_id JOIN shifts s ON s.id=o.shift_id WHERE ${paidWhere} GROUP BY i.name ORDER BY MAX(i.pack_id IS NULL) DESC, qty DESC`, ...range),
      expenseRows: all(`SELECT e.at, e.category, e.amount, e.method, e.supplier, e.note, e.is_purchase, e.by FROM expenses e JOIN shifts s ON s.id=e.shift_id
        WHERE e.voided=0 AND s.business_date BETWEEN ? AND ? ORDER BY e.at`, ...range),
      days: all(`SELECT s.business_date AS day, COUNT(*) AS orders, SUM(o.total - o.service - o.tax) AS net, SUM(o.cost) AS cost FROM ${join} WHERE ${paidWhere} GROUP BY day ORDER BY day`, ...range),
    };
  }

  const monthsBetween = (from, to) => {
    const [y1, m1] = from.split('-').map(Number);
    const [y2, m2] = to.split('-').map(Number);
    return (y2 - y1) * 12 + (m2 - m1);
  };
  // الإهلاك بالتساوي على شهور المدة: التكلفة كلها ÷ عدد الشهور، من شهر الشراء.
  // لو الأصل اتباع أو اتخرد الإهلاك بيقف في شهرها، والفرق بين سعر البيع والقيمة الدفترية ربح أو خسارة
  const lifeMonths = (a) => Math.max(1, Math.round(a.life_years * 12));
  const monthlyDepreciation = (a) => (a.life_years > 0 ? Math.max(0, a.cost - (a.salvage || 0)) / lifeMonths(a) : 0);
  const chargedIn = (a, month) => {
    const n = monthsBetween(a.bought_on, month);
    return n >= 0 && n < lifeMonths(a) && (!a.disposed_on || month <= a.disposed_on.slice(0, 7));
  };
  // عدد الشهور اللي اتحسب إهلاكها لحد تاريخ معين (شهره داخل)
  const chargedMonths = (a, date) => {
    const end = a.disposed_on && a.disposed_on < date ? a.disposed_on : date;
    return Math.max(0, Math.min(monthsBetween(a.bought_on, end) + 1, lifeMonths(a)));
  };
  const bookValueAt = (a, date) => money(a.cost - money(monthlyDepreciation(a) * chargedMonths(a, date)));
  const disposalGain = (a) => (a.disposed_on ? money(a.disposed_value - bookValueAt(a, a.disposed_on)) : 0);
  // إهلاك فترة: كل شهر فيها بنصيبه من الأيام، فالتقرير اليومي بياخد يومه والشهري بياخد الشهر كله
  function depreciationRange(from, to) {
    const assets = all('SELECT * FROM assets');
    if (!assets.length) return 0;
    let total = 0;
    const end = new Date(`${to}T00:00:00`);
    for (let d = new Date(`${from.slice(0, 7)}-01T00:00:00`); d <= end; d.setMonth(d.getMonth() + 1, 1)) {
      const month = d.toLocaleDateString('en-CA').slice(0, 7);
      const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      const first = month === from.slice(0, 7) ? Number(from.slice(8, 10)) : 1;
      const last = month === to.slice(0, 7) ? Number(to.slice(8, 10)) : days;
      total += depreciationRaw(assets, month) * ((last - first + 1) / days);
    }
    return money(total);
  }
  const depreciationRaw = (assets, month) => assets.reduce((t, a) => t + (chargedIn(a, month) ? monthlyDepreciation(a) : 0), 0);
  const depreciationIn = (assets, month) => money(depreciationRaw(assets, month));

  function assetList(asOf = localDate()) {
    return all('SELECT * FROM assets ORDER BY bought_on, id').map((a) => {
      const months = chargedMonths(a, asOf);
      const accumulated = money(monthlyDepreciation(a) * months);
      const gone = !!a.disposed_on && a.disposed_on <= asOf;
      const status = gone ? (a.disposed_value > 0 ? 'اتباع' : 'اتخرد') : months >= lifeMonths(a) ? 'خلص إهلاكه' : 'شغال';
      return { ...a, monthly: money(monthlyDepreciation(a)), months, totalMonths: lifeMonths(a), accumulated, bookValue: money(a.cost - accumulated),
        done: months >= lifeMonths(a), gone, status, gain: gone ? disposalGain(a) : null };
    });
  }

  // تقرير الأصول والإهلاكات لفترة: الأرصدة في آخر الفترة، إهلاك كل شهر، المشتريات والمبيعات
  function assetReport({ from, to }) {
    const list = assetList(to).filter((a) => a.bought_on <= to);
    const raw = all('SELECT * FROM assets');
    const live = list.filter((a) => !a.gone);
    const months = [];
    const end = new Date(`${to}T00:00:00`);
    for (let d = new Date(`${from.slice(0, 7)}-01T00:00:00`); d <= end; d.setMonth(d.getMonth() + 1, 1)) {
      const month = d.toLocaleDateString('en-CA').slice(0, 7);
      months.push({ month, depreciation: depreciationIn(raw, month), assets: raw.filter((x) => chargedIn(x, month)).length });
    }
    const sum = (rows, k) => money(rows.reduce((t, r) => t + (r[k] || 0), 0));
    const disposed = list.filter((a) => a.disposed_on && a.disposed_on >= from && a.disposed_on <= to);
    const bought = list.filter((a) => a.bought_on >= from);
    return {
      from, to, list, months, disposed, bought,
      totals: {
        count: live.length, cost: sum(live, 'cost'), accumulated: sum(live, 'accumulated'), bookValue: sum(live, 'bookValue'),
        monthlyNow: depreciationIn(raw, to.slice(0, 7)), period: depreciationRange(from, to),
        bought: sum(bought, 'cost'), sold: sum(disposed, 'disposed_value'), gain: sum(disposed, 'gain'),
      },
    };
  }

  // دفاتر زي صفحات الشيت: اليومي والشهري وتحليل الصرف وتفاصيل المبيعات
  function books({ from, to }) {
    const range = [from, to];
    const days = new Map();
    const day = (d) => {
      if (!days.has(d)) {
        days.set(d, { day: d, units: 0, gross: 0, discount: 0, hospitality: 0, events: 0, net: 0, cash: 0, electronic: 0, deposits: 0, creditGiven: 0, creditCollected: 0, cost: 0, eventCost: 0, expenses: 0, purchases: 0,
          closed: false, actualCash: null, actualElectronic: null, cashDiff: 0, electronicDiff: 0, closedBy: '', note: '' });
      }
      return days.get(d);
    };
    const paid = "o.status='paid' AND s.business_date BETWEEN ? AND ?";
    const orderJoin = 'orders o JOIN shifts s ON s.id=o.shift_id';
    for (const r of all(`SELECT s.business_date AS d, SUM(o.subtotal) AS gross, SUM(o.discount) AS discount, SUM(o.hospitality) AS hospitality, SUM(o.event_fee) AS events, SUM(o.total - o.service - o.tax) AS net, SUM(o.cost) AS cost
      FROM ${orderJoin} WHERE ${paid} GROUP BY d`, ...range)) {
      Object.assign(day(r.d), { gross: r.gross, discount: r.discount, hospitality: r.hospitality, events: r.events, net: r.net, cost: r.cost });
    }
    for (const r of all(`SELECT s.business_date AS d, SUM(i.qty) AS units FROM order_items i JOIN orders o ON o.id=i.order_id JOIN shifts s ON s.id=o.shift_id WHERE i.pack_id IS NULL AND ${paid} GROUP BY d`, ...range)) day(r.d).units = r.units;
    for (const r of all(`SELECT s.business_date AS d, p.method, SUM(p.amount) AS amount FROM payments p JOIN orders o ON o.id=p.order_id JOIN shifts s ON s.id=o.shift_id WHERE ${paid} GROUP BY d, p.method`, ...range)) {
      day(r.d)[r.method === 'كاش' ? 'cash' : 'electronic'] += r.amount;
    }
    for (const r of all(`SELECT s.business_date AS d, d.method, SUM(d.amount) AS amount ${DEPOSITS} AND s.business_date BETWEEN ? AND ? GROUP BY s.business_date, d.method`, ...range)) {
      day(r.d)[r.method === 'كاش' ? 'cash' : 'electronic'] += r.amount;
      day(r.d).deposits += r.amount;
    }
    // آجل العملاء: اللي اتكتب عليهم في اليوم، واللي اتحصّل منهم فيه (بيدخل درج يوم التحصيل)
    for (const r of all(`SELECT s.business_date AS d, SUM(o.credit) AS amount ${credit.BILLS} AND s.business_date BETWEEN ? AND ? GROUP BY d`, ...range)) day(r.d).creditGiven = money(r.amount);
    for (const r of all(`SELECT s.business_date AS d, c.method, SUM(c.amount) AS amount ${credit.PAID} AND s.business_date BETWEEN ? AND ? GROUP BY s.business_date, c.method`, ...range)) {
      day(r.d)[r.method === 'كاش' ? 'cash' : 'electronic'] += r.amount;
      day(r.d).creditCollected = money(day(r.d).creditCollected + r.amount);
    }
    for (const r of all('SELECT s.business_date AS d, SUM(e.kept) AS v FROM events e JOIN shifts s ON s.id=e.kept_shift WHERE e.kept>0 AND s.business_date BETWEEN ? AND ? GROUP BY d', ...range)) { day(r.d).events += r.v; day(r.d).net += r.v; }
    for (const r of all('SELECT s.business_date AS d, SUM(p.total) AS v FROM purchases p JOIN shifts s ON s.id=p.shift_id WHERE p.voided=0 AND p.event_id IS NOT NULL AND s.business_date BETWEEN ? AND ? GROUP BY d', ...range)) day(r.d).eventCost = r.v;
    const spent = all(`SELECT s.business_date AS d, e.category, e.kind, e.is_purchase, e.amount FROM expenses e JOIN shifts s ON s.id=e.shift_id WHERE e.voided=0 AND s.business_date BETWEEN ? AND ?`, ...range);
    for (const e of spent) day(e.d)[e.is_purchase ? 'purchases' : 'expenses'] += e.amount;
    for (const s of all('SELECT * FROM shifts WHERE closed_at IS NOT NULL AND business_date BETWEEN ? AND ? ORDER BY id', ...range)) {
      const r = day(s.business_date);
      r.closed = true;
      r.actualCash = money((r.actualCash ?? 0) + s.actual_cash);
      r.actualElectronic = money((r.actualElectronic ?? 0) + s.actual_electronic);
      r.cashDiff = money(r.cashDiff + s.actual_cash - s.expected_cash);
      r.electronicDiff = money(r.electronicDiff + s.actual_electronic - s.expected_electronic);
      r.closedBy = s.closed_by;
      r.note = [r.note, s.note].filter(Boolean).join(' / ');
    }
    const daily = [...days.values()].sort((a, b) => a.day.localeCompare(b.day))
      .map((r) => ({ ...r, profit: money(r.net - r.cost - r.eventCost - r.expenses) }));

    const assets = all('SELECT * FROM assets');
    const months = new Map();
    const monthKeys = ['units', 'net', 'cost', 'eventCost', 'expenses', 'purchases', 'cashDiff', 'electronicDiff', 'profit'];
    for (const r of daily) {
      const key = r.day.slice(0, 7);
      if (!months.has(key)) months.set(key, { month: key, closedDays: 0, ...Object.fromEntries(monthKeys.map((k) => [k, 0])) });
      const m = months.get(key);
      for (const k of monthKeys) m[k] = money(m[k] + r[k]);
      if (r.closed) m.closedDays++;
    }
    const monthly = [...months.values()].map((m) => {
      const depreciation = depreciationIn(assets, m.month);
      return { ...m, grossProfit: money(m.net - m.cost - m.eventCost), margin: m.net ? money((m.profit / m.net) * 100) : 0, depreciation,
        afterDepreciation: money(m.profit - depreciation),
        assetPurchases: money(assets.filter((a) => a.bought_on.startsWith(m.month)).reduce((s, a) => s + a.cost, 0)) };
    });

    const spend = new Map();
    for (const e of spent) {
      const name = e.is_purchase ? 'مشتريات خامات' : e.category;
      if (!spend.has(name)) spend.set(name, { name, kind: e.is_purchase ? 'متغير' : e.kind, months: {}, total: 0 });
      const row = spend.get(name);
      const key = e.d.slice(0, 7);
      row.months[key] = money((row.months[key] || 0) + e.amount);
      row.total = money(row.total + e.amount);
    }

    return {
      daily,
      monthly,
      spend: [...spend.values()].sort((a, b) => b.total - a.total),
      sales: all(`SELECT o.paid_at AS at, o.id AS orderId, o.type, o.table_no AS tableNo, i.name, i.qty, i.price, i.qty*i.price AS total, i.options, i.cost,
        (SELECT GROUP_CONCAT(method, ' + ') FROM payments WHERE order_id=o.id) AS methods, o.credit
        FROM order_items i JOIN orders o ON o.id=i.order_id JOIN shifts s ON s.id=o.shift_id WHERE ${paid} ORDER BY o.paid_at DESC, i.id LIMIT 2000`, ...range).map(({ credit: owed, ...r }) => ({ ...r, methods: [r.methods, owed > 0 && credit.CREDIT].filter(Boolean).join(' + ') || null })),
      products: productSheet(from, to),
      stock: stockSheet(),
    };
  }

  function productSheet(from, to) {
    return all(`SELECT p.id, p.name, p.category, p.price,
      COALESCE((SELECT SUM(r.qty*i.unit_cost) FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=p.id), 0) AS unitCost,
      COALESCE(x.sold, 0) AS sold, COALESCE(x.sales, 0) AS sales
      FROM products p LEFT JOIN (SELECT i.product_id, SUM(i.qty) AS sold, SUM(i.qty*i.price) AS sales FROM shifts s CROSS JOIN orders o ON o.shift_id=s.id CROSS JOIN order_items i ON i.order_id=o.id
        WHERE o.status='paid' AND s.business_date BETWEEN ? AND ? GROUP BY i.product_id) x ON x.product_id=p.id
      WHERE p.active=1 OR p.id IN (SELECT product_id FROM addons WHERE stopped=0) ORDER BY ${require('./menu').MENU_ORDER}`, from, to)
      .map((p) => ({ ...p, unitCost: money(p.unitCost), profit: p.price ? money(p.price - p.unitCost) : null, margin: p.price ? money(((p.price - p.unitCost) / p.price) * 100) : null }));
  }

  function stockSheet() {
    return all(`SELECT i.*, COALESCE(m.purchased, 0) AS purchased, COALESCE(m.consumed, 0) AS consumed, COALESCE(m.produced, 0) AS produced
      FROM ingredients i LEFT JOIN (SELECT ingredient_id,
        SUM(CASE WHEN purchase_id IS NOT NULL OR invoice_id IS NOT NULL THEN qty END) AS purchased,
        -SUM(CASE WHEN order_id IS NOT NULL OR (batch_id IS NOT NULL AND qty < 0) THEN qty END) AS consumed,
        SUM(CASE WHEN batch_id IS NOT NULL AND qty > 0 THEN qty END) AS produced
        FROM stock_moves NOT INDEXED GROUP BY ingredient_id) m ON m.ingredient_id=i.id
      WHERE i.gone=0 ORDER BY i.name`).map((i) => ({ ...i, value: money(Math.max(0, i.stock) * i.unit_cost), low: i.reorder_level > 0 && i.stock <= i.reorder_level }));
  }

  const tableCount = () => Number(get("SELECT value FROM settings WHERE key='tableCount'")?.value) || 20;
  const checkWaiter = (name) => { if (name && !get('SELECT 1 FROM waiters WHERE name=? AND active=1', name)) fail('الويتر مش موجود'); };

  // مين باع إيه ومين قفل إيه
  function team({ from, to }) {
    const where = "o.status='paid' AND s.business_date BETWEEN ? AND ?";
    const by = (column) => ({
      staff: all(`SELECT o.${column} AS name, COUNT(*) AS orders, SUM(o.total - o.service - o.tax) AS sales,
        SUM((SELECT SUM(qty) FROM order_items WHERE order_id=o.id AND pack_id IS NULL)) AS items
        FROM orders o JOIN shifts s ON s.id=o.shift_id WHERE ${where} AND o.${column} IS NOT NULL GROUP BY 1 ORDER BY sales DESC`, from, to),
      products: all(`SELECT o.${column} AS name, i.name AS product, SUM(i.qty) AS qty FROM order_items i JOIN orders o ON o.id=i.order_id JOIN shifts s ON s.id=o.shift_id
        WHERE ${where} AND i.pack_id IS NULL AND o.${column} IS NOT NULL GROUP BY 1, 2 ORDER BY 1, qty DESC`, from, to),
    });
    return {
      waiters: by('waiter'),
      cashiers: by('paid_by'),
      closings: all(`SELECT id, business_date, closed_by, closed_at, expected_cash, actual_cash, expected_electronic, actual_electronic, note FROM shifts
        WHERE closed_at IS NOT NULL AND business_date BETWEEN ? AND ? ORDER BY id DESC`, from, to),
      cancellations: all("SELECT at, user, action, details FROM audit_log WHERE action LIKE 'إلغاء أوردر%' OR action LIKE 'إلغاء صنف%' ORDER BY id DESC LIMIT 100"),
    };
  }

  const settingsObject = () => Object.fromEntries(all('SELECT * FROM settings').map((r) => [r.key, r.value]));
  const alertDays = () => { const v = settingsObject().dueAlertDays; return v === undefined || v === '' ? 3 : Number(v); };

  const { audit } = require('./audit')({ all, get });
  const events = require('./events')({ all, get, run, log, fail, money, amountOf, stamp, localDate, tx: (fn) => tx(db, fn), user: () => user, can: (f) => can(f), METHODS, payProof, currentShift, addPurchase: (a) => purchases.addPurchase(a), voidPurchase: (a) => handlers.voidPurchase[1](a) });
  const credit = require('./credit')({ db, all, get, run, log, fail, money, amountOf, stamp, tx, currentShift, user: () => user, on: (f) => on(f), METHODS, payProof });
  const transfers = require('./transfers')({ db, all, get, run, log, fail, money, amountOf, stamp, tx, currentShift, user: () => user, can: (f) => can(f), METHODS, drawerCash: () => shiftSummary(currentShift().id).expectedCash });
  const settingText = (v) => (v === undefined || v === '' ? 'فاضي' : v === '1' ? 'مفتوح / 1' : v === '0' ? 'مقفول / 0' : v);

  const supply = require('./supply')({ all, get, run, log, fail, money, amountOf, stamp, localDate, tx: (fn) => tx(db, fn), user: () => user });

  // [الصلاحية, الدالة] — public من غير دخول
  const handlers = {
    status: ['public', () => ({ needsSetup: !get('SELECT 1 FROM users'), users: all('SELECT name, role FROM users WHERE active=1'), user: withFeatures(user), needsOpening: needsOpening() })],
    setup: ['public', ({ name, pin }) => {
      if (get('SELECT 1 FROM users')) fail('البرنامج متظبط قبل كده');
      addUser({ name, pin, role: 'accountant' });
    }],
    login: ['public', ({ name, pin }) => {
      const u = get('SELECT * FROM users WHERE name=? AND active=1', name);
      if (!u || hashPin(pin, u.salt) !== u.hash) {
        log('محاولة دخول غلط', `باسم ${String(name || '').slice(0, 40)}`);
        fail('الباسورد غلط — اتأكد من الاسم اللي اخترته ومن لغة الكيبورد وجرّب تاني');
      }
      user = { name: u.name, role: u.role };
      run('UPDATE users SET last_login=? WHERE id=?', stamp(), u.id);
      log('دخول');
      return withFeatures(user);
    }],
    logout: [['waiter', 'hr', 'chef'], () => { log('خروج'); user = null; }],

    menu: ['waiter', () => ({ ...extras.staffMenu(), showParts: settingsObject().posParts !== '0', methods: METHODS, rates: rates() })],
    openOrders: ['waiter', () => all("SELECT id FROM orders WHERE status='open' ORDER BY id").map((o) => orderFull(o.id))],
    order: ['waiter', ({ id }) => orderFull(id)],
    newOrder: ['waiter', ({ type, tableNo, waiter, eventId }) => tx(db, () => {
      const dineIn = type === 'صالة';
      let booked = null;
      if (dineIn) {
        if (!(tableNo >= 1 && tableNo <= tableCount())) fail('اختار الترابيزة');
        const existing = get("SELECT id FROM orders WHERE status='open' AND table_no=?", tableNo);
        if (existing) return orderFull(existing.id);
        booked = events.reservedNow(tableNo);
        if (booked && Number(eventId) !== booked.id) fail(`ترابيزة ${tableNo} محجوزة لـ ${booked.customer} (${booked.kind}) من ${booked.starts_at.slice(11)} لـ ${booked.ends_at.slice(11)} — ${events.freeTables().length ? `الترابيزات المتاحة: ${events.freeTables().join('، ')}` : 'مفيش ترابيزات فاضية دلوقتي'}`);
        if (!waiter && user.role !== 'waiter' && get('SELECT 1 FROM waiters WHERE active=1')) fail('اختار الويتر');
      }
      if (user.role === 'waiter') {
        waiter = user.name;
        run('INSERT INTO waiters (name) VALUES (?) ON CONFLICT(name) DO UPDATE SET active=1', waiter);
      }
      checkWaiter(waiter);
      const r = run('INSERT INTO orders (type, table_no, created_at, created_by, shift_id, waiter, lang) VALUES (?,?,?,?,?,?,?)',
        dineIn ? 'صالة' : 'تيك أواي', dineIn ? tableNo : null, stamp(), user.name, currentShift().id, waiter || null, dineIn ? extras.takeLang(tableNo) : null);
      const id = Number(r.lastInsertRowid);
      if (booked) events.link(id, booked.id);
      log('فتح أوردر', `أوردر ${id}: ${dineIn ? `ترابيزة ${tableNo}` : 'تيك أواي'}${waiter ? ` — ${waiter}` : ''}${booked ? ` — حجز #${booked.id} ${booked.customer}` : ''}`);
      return orderFull(id);
    })],
    // عميل التيك أواي قرر يقعد: نفس الأوردر بيبقى صالة، وبيتحسب بكوباية وطبق داخليين
    toTable: ['cashier', ({ orderId, tableNo, waiter }) => tx(db, () => {
      const o = openOrder(orderId);
      const table = Number(tableNo);
      if (o.type !== 'تيك أواي') fail('الأوردر ده مش تيك أواي');
      if (!Number.isInteger(table) || table < 1 || table > tableCount()) fail('اختار الترابيزة');
      if (get("SELECT 1 FROM orders WHERE status='open' AND table_no=?", table)) fail(`ترابيزة ${table} عليها أوردر مفتوح — اختار ترابيزة فاضية`);
      const booked = events.reservedNow(table);
      if (booked) fail(`ترابيزة ${table} محجوزة لـ ${booked.customer} — اختار ترابيزة فاضية`);
      const who = waiter || o.waiter || null;
      if (!who && get('SELECT 1 FROM waiters WHERE active=1')) fail('اختار الويتر');
      checkWaiter(who);
      run("UPDATE orders SET type='صالة', table_no=?, waiter=? WHERE id=?", table, who, orderId);
      log('قلب تيك أواي لترابيزة', `أوردر ${orderId}: ترابيزة ${table}${who ? ` — ${who}` : ''}`);
      const sent = all('SELECT id, product_id, for_item, name, qty, options, note FROM order_items WHERE order_id=? AND sent=1 AND pack_id IS NULL ORDER BY COALESCE(for_item, id), id', orderId);
      return { order: orderFull(orderId), items: sent.length ? [{ name: 'اتقلب ترابيزة: يتقدم في كوبايات وأطباق داخلية', pack_id: -1 }, ...sent.map((i) => ({ ...i, pack_id: -1 }))] : [] };
    })],
    // عميل فتح ترابيزة ومطلبش حاجة: بتتقفل من غير أي أثر في الحسابات
    closeEmptyOrder: ['waiter', ({ orderId }) => tx(db, () => {
      const o = openOrder(orderId);
      if (get('SELECT 1 FROM order_items WHERE order_id=?', orderId)) fail('الأوردر فيه أصناف — مينفعش يتقفل فاضي');
      run("UPDATE orders SET status='cancelled', note='اتقفلت من غير طلب' WHERE id=?", orderId);
      log(o.type === 'تيك أواي' ? 'إلغاء تيك أواي فاضي' : 'قفل ترابيزة فاضية', `أوردر ${orderId}${o.table_no ? ` (ترابيزة ${o.table_no})` : ''}`);
    })],
    // addons: [{ id, n }] الإضافات اللي مع الصنف، وكل واحدة بتتسجل سطر لوحدها تحته
    addItem: ['waiter', ({ orderId, productId, milkId: milkWanted, sweetenerId: wanted, sweetLevel, note, addons: plus }) => tx(db, () => {
      openOrder(orderId);
      const p = get('SELECT * FROM products WHERE id=?', productId);
      if (!p || !(p.active || addons.open(p.id))) fail('المنتج مش موجود');
      if (!(p.price > 0)) fail(`"${p.name}" ملوش سعر — المدير يحط السعر من الإعدادات`);
      const milkId = extras.pickMilk(p, milkWanted)?.id ?? null;
      const sugar = extras.pickSugar(p, wanted, sweetLevel);
      const sweetenerId = sugar.type?.id ?? null;
      const level = sugar.level?.id ?? null;
      const nameOf = (id) => (id ? get('SELECT name FROM ingredients WHERE id=?', id)?.name : null);
      const options = [sizes.label(p), nameOf(milkId), sugar.level?.name, nameOf(sweetenerId)].filter(Boolean).join('، ');
      const picked = addons.pick(p, plus);
      const same = all('SELECT * FROM order_items WHERE order_id=? AND product_id=? AND sent=0 AND for_item IS NULL AND milk_id IS ? AND sweetener_id IS ? AND sweet_level IS ? AND note IS ?',
        orderId, productId, milkId || null, sweetenerId || null, level, note || null).find((i) => addons.keyOf(i) === addons.key(picked));
      if (same) { addons.scale(same, same.qty + 1); run('UPDATE order_items SET qty=qty+1 WHERE id=?', same.id); }
      else {
        const added = run('INSERT INTO order_items (order_id, product_id, name, price, qty, milk_id, sweetener_id, sweet_level, options, note) VALUES (?,?,?,?,1,?,?,?,?,?)',
          orderId, productId, p.name, extras.priceFor(p, milkId, sweetenerId), milkId || null, sweetenerId || null, level, options, note || null);
        addons.put(orderId, Number(added.lastInsertRowid), 1, picked);
      }
      log('إضافة صنف', `أوردر ${orderId}: ${p.name}${options ? ` (${options})` : ''}${picked.map((a) => ` + ${a.name}${a.n > 1 ? ` × ${a.n}` : ''}`).join('')}`);
      return orderFull(orderId);
    })],
    // منتج اسبيشيال: مش في المنيو ولا الموبايل، بيتكتب اسمه وسعره وتوريده على الأوردر ده بس
    addSpecial: ['cashier', ({ orderId, name, price, cost, qty = 1, note }) => tx(db, () => {
      openOrder(orderId);
      const title = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60) || fail('اكتب اسم المنتج');
      const sell = amountOf(price, 'سعر البيع');
      if (!sell) fail('اكتب سعر البيع — رقم أكبر من صفر');
      if (cost === undefined || cost === null || cost === '') fail('اكتب سعر التوريد، أو 0 لو مكلفش حاجة');
      const supply = amountOf(cost, 'سعر التوريد');
      const count = Number(qty);
      if (!Number.isInteger(count) || count < 1 || count > 999) fail('الكمية لازم تكون رقم صحيح من 1 لـ 999');
      run("INSERT INTO order_items (order_id, product_id, name, price, qty, options, note, special, supply_cost) VALUES (?,0,?,?,?,'',?,1,?)", orderId, `${title} (${SPECIAL})`, sell, count, String(note || '').trim().slice(0, 100) || null, supply);
      log('منتج اسبيشيال', `أوردر ${orderId}: ${title} × ${count} — بيع ${sell} وتوريد ${supply}`);
      return orderFull(orderId);
    })],
    setQty: ['waiter', ({ itemId, qty, reason }) => tx(db, () => {
      const item = get('SELECT * FROM order_items WHERE id=?', itemId) || fail('الصنف ده مش موجود في الأوردر — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
      openOrder(item.order_id);
      if (!Number.isInteger(qty) || qty < 0 || qty > 999) fail('الكمية لازم تكون رقم صحيح من 0 لـ 999');
      // الإضافة عددها على قد عدد صنفها
      const main = item.for_item ? get('SELECT * FROM order_items WHERE id=?', item.for_item) : null;
      if (main && (qty % main.qty || qty / main.qty > 5)) fail(`${item.name}: العدد لكل واحد من ${main.name} من 1 لـ 5`);
      const lost = item.qty > qty ? addons.part(item, item.qty - qty) : [];
      let voided = null;
      // اللي اتبعت للمطبخ ميتقللش غير من المدير وبسبب
      if (item.sent && qty < item.qty && item.pack_id) {
        voided = { ...item, qty: item.qty - qty };
        log('شيل تغليف', `أوردر ${item.order_id}: ${item.name} × ${voided.qty}`);
      } else if (item.sent && qty < item.qty) {
        if (!can('manage')) fail('الصنف راح المطبخ — محتاج المدير');
        if (!reason) fail('اكتب سبب الإلغاء');
        voided = { ...item, qty: item.qty - qty };
        log('إلغاء صنف بعد المطبخ', `أوردر ${item.order_id}: ${item.name} × ${voided.qty} — ${reason}`);
      } else if (item.sent && qty > item.qty) fail('ضيف الصنف من المنيو علشان يتبعت للمطبخ');
      else if (qty === 0) log('حذف صنف', `أوردر ${item.order_id}: ${item.name}`);
      else if (qty !== item.qty) log('تعديل كمية', `أوردر ${item.order_id}: ${item.name} ${item.qty} ← ${qty}`);
      addons.scale(item, qty);
      if (qty === 0) run('DELETE FROM order_items WHERE id=?', itemId);
      else run('UPDATE order_items SET qty=?, packed=MIN(packed,?) WHERE id=?', qty, qty, itemId);
      // كل التغليف اتشال: الأصناف ترجع تتغلف من الأول
      if (item.pack_id && !get('SELECT 1 FROM order_items WHERE order_id=? AND pack_id IS NOT NULL', item.order_id)) run('UPDATE order_items SET packed=0 WHERE order_id=?', item.order_id);
      return { order: orderFull(item.order_id), voided, ticket: voided ? [voided, ...lost] : [] };
    })],
    sendKitchen: ['waiter', ({ orderId }) => tx(db, () => {
      openOrder(orderId);
      const items = all('SELECT * FROM order_items WHERE order_id=? AND sent=0 ORDER BY COALESCE(for_item, id), id', orderId);
      if (!items.length) fail('مفيش أصناف جديدة للمطبخ');
      run('UPDATE order_items SET sent=1 WHERE order_id=?', orderId);
      log('إرسال للمطبخ', `أوردر ${orderId}`);
      return { order: orderFull(orderId), items: extras.withIngredients(items) };
    })],
    pay: ['cashier', ({ orderId, discount = 0, discountPct = 0, discountReason = '', hospitality = false, payments = [], staffId = null, customerId = null, credit: onCredit = 0 }) => tx(db, () => {
      openOrder(orderId);
      const order = orderFull(orderId);
      if (order.items.some((i) => i.special)) for (const i of order.items) i.supply_cost = get('SELECT supply_cost FROM order_items WHERE id=?', i.id).supply_cost;
      const fee = order.event_fee;
      if (!order.items.length && !fee) fail('الأوردر فاضي — ضيف أصناف أو رسوم حجز الأول');
      if (fee && hospitality) fail('الأوردر عليه رسوم حجز — شيلها من شاشة الدفع الأول وبعدين اعمله ضيافة');
      // ضيافة العاملين: بتتخصم من رصيد الموظف اللي اتفتح على قد أيام شغله
      // لو رصيده أقل من الحساب، الرصيد يتخصم والباقي يتدفع عادي
      let staff = null;
      let covered = 0;
      if (staffId) {
        staff = hr.allowance(Number(staffId));
        if (!(staff.remaining > 0)) fail(`مفيش رصيد ضيافة متاح لـ ${staff.name}`);
        covered = money(Math.min(order.subtotal, staff.remaining));
      } else if (hospitality) covered = order.subtotal;
      // الخصم بالجنيه أو بنسبة من الفاتورة، ولازم يتكتب سببه
      // من غير خصم جديد: بيتاخد المتسجل على الأوردر، اللي اتطبع للعميل
      const saved = !covered && !Number(discountPct || 0) && !Number(discount || 0) && order.discount > 0;
      const pct = covered ? 0 : saved ? order.discount_pct || 0 : amountOf(discountPct || 0, 'نسبة الخصم');
      if (pct > 100) fail('نسبة الخصم من 0 لـ 100%');
      const disc = covered ? 0 : saved ? order.discount : pct ? money((order.subtotal * pct) / 100) : amountOf(discount, 'الخصم');
      const reason = saved ? order.discount_reason : String(discountReason || '').trim();
      if (((disc && !saved) || (hospitality && !staff)) && !on('discount')) fail(perms.isOpen('discount') ? 'الخصم والضيافة من المدير' : closedText('discount'));
      if (disc && !reason) fail('اكتب سبب الخصم');
      if (disc > order.subtotal) fail('الخصم أكبر من الأوردر');
      const net = money(order.subtotal - covered - disc);
      const { service, tax } = chargesOf(order.type, net, fee);
      const total = money(net + fee + service + tax);
      const lines = covered >= order.subtotal && !fee ? [] : payments
        .map((p) => ({ method: p.method, amount: amountOf(p.amount, 'المبلغ'), photo: p.photo }))
        .filter((p) => p.amount > 0);
      if (lines.some((p) => !METHODS.includes(p.method))) fail('طريقة دفع غير معروفة');
      const deposit = fee ? order.deposit : 0;
      const rest = money(total - deposit);
      // الآجل مش فلوس دخلت، فبيتسجل على الأوردر نفسه مش مع المدفوعات
      const owed = credit.part(customerId, covered >= order.subtotal && !fee ? 0 : onCredit);
      if (money(lines.reduce((s, p) => s + p.amount, 0) + owed.amount) !== rest) fail(`المدفوع لازم يساوي ${rest}${deposit ? ` (${total} ناقص ديبوزيت ${deposit})` : ''} — راجع المبالغ المكتوبة قدام طرق الدفع`);
      let cost = 0;
      for (const item of order.items) {
        let itemCost = item.special ? item.supply_cost * item.qty : 0;
        for (const ing of recipeOf(item)) {
          const used = packing.amount(ing, item);
          itemCost += used * ing.unit_cost;
          moveStock(ing.id, -used, { orderId });
        }
        run('UPDATE order_items SET cost=? WHERE id=?', money(itemCost), item.id);
        cost += money(itemCost); // علشان تكلفة الأوردر تساوي مجموع أصنافه بالظبط
      }
      for (const p of lines) run('INSERT INTO payments (order_id, method, amount, photo) VALUES (?,?,?,?)', orderId, p.method, p.amount, payProof(p.photo, p.method));
      run("UPDATE orders SET status='paid', paid_at=?, subtotal=?, discount=?, hospitality=?, service=?, tax=?, event_fee=?, total=?, cost=?, shift_id=?, paid_by=? WHERE id=?",
        stamp(), order.subtotal, disc, covered, service, tax, fee, total, money(cost), currentShift().id, user.name, orderId);
      run('UPDATE orders SET deposit=?, customer_id=?, credit=? WHERE id=?', deposit, owed.customer?.id ?? null, owed.amount, orderId);
      run('UPDATE orders SET discount_reason=?, discount_pct=? WHERE id=?', disc ? reason : null, disc && pct ? pct : null, orderId);
      if (staff) {
        run('UPDATE orders SET staff_id=? WHERE id=?', staff.id, orderId);
        log('ضيافة عاملين', `أوردر ${orderId}: ${staff.name} ${covered}${total ? ` والباقي ${total} اتدفع` : ''} (رصيده بعدها ${money(staff.remaining - covered)})`);
      } else if (hospitality) log('ضيافة', `أوردر ${orderId}: ${order.subtotal}`);
      else if (disc && !saved) log('خصم على أوردر', `أوردر ${orderId}: ${disc}${pct ? ` (${pct}%)` : ''} — ${reason}`);
      log('دفع', `أوردر ${orderId}: ${total}${fee ? ` منها رسوم حجز ${fee}` : ''}${deposit ? `، ديبوزيت ${deposit} والباقي ${rest}` : ''} (${[...lines.map((p) => `${p.method} ${p.amount}`), ...(owed.amount ? [`آجل على ${owed.customer.name} ${owed.amount}`] : [])].join('، ')})`);
      return orderFull(orderId);
    })],
    // خصم على الأوردر قبل طباعة الحساب: نسبة أو مبلغ بسببه، وصفر = شيل الخصم
    setOrderDiscount: ['manager', ({ orderId, discount = 0, discountPct = 0, reason }) => tx(db, () => {
      openOrder(orderId);
      const order = orderFull(orderId);
      const pct = amountOf(discountPct || 0, 'نسبة الخصم');
      if (pct > 100) fail('نسبة الخصم من 0 لـ 100%');
      const flat = pct ? 0 : amountOf(discount || 0, 'الخصم');
      if (flat > order.subtotal) fail(`الخصم (${flat}) أكبر من الأصناف (${order.subtotal})`);
      const why = String(reason || '').trim();
      if ((pct || flat) && !order.items.length) fail('الأوردر لسه مفيهوش أصناف يتعمل عليها خصم');
      if ((pct || flat) && !why) fail('اكتب سبب الخصم');
      run('UPDATE orders SET discount=?, discount_pct=?, discount_reason=? WHERE id=?', flat, pct || null, pct || flat ? why : null, orderId);
      const now = orderFull(orderId);
      if (pct || flat) log('خصم على أوردر', `أوردر ${orderId}: ${now.discount}${pct ? ` (${pct}%)` : ''} — ${why}`);
      else if (order.discount) log('شيل خصم', `أوردر ${orderId}: كان ${order.discount}`);
      return now;
    })],
    // رسوم حجز أو مناسبة على الفاتورة: بتتضاف أو تتشال قبل الدفع
    setOrderEvent: ['cashier', ({ orderId, eventId }) => tx(db, () => {
      events.attach(openOrder(orderId), eventId);
      return orderFull(orderId);
    })],
    // الكاشير بيطلب ضيافة، والأوردر بيفضل معلق لحد ما مدير أو صاحب الكافيه يوافق
    requestHospitality: ['cashier', ({ orderId, reason }) => tx(db, () => {
      const order = openOrder(orderId);
      if (!String(reason || '').trim()) fail('اكتب سبب الضيافة');
      if (orderFull(orderId).event_fee) fail('الأوردر عليه رسوم حجز — شيلها من شاشة الدفع الأول وبعدين اطلب الضيافة');
      if (!perms.isOpen('discount')) fail(closedText('discount'));
      if (order.hosp_status === 'pending') fail('طلب الضيافة متبعت قبل كده ومستني الموافقة');
      if (!order.items?.length && !get('SELECT 1 FROM order_items WHERE order_id=?', orderId)) fail('الأوردر فاضي');
      // الأوردر بيطلع من المفتوحين (الترابيزة تفضى) والمبلغ بيفضل معلق على الكاشير لحد القرار أو تقفيل الدرج
      run("UPDATE orders SET status='hosp', hosp_status='pending', hosp_by=?, hosp_reason=?, shift_id=? WHERE id=?", user.name, String(reason).trim(), currentShift().id, orderId);
      log('طلب ضيافة', `أوردر ${orderId}${order.table_no ? ` (ترابيزة ${order.table_no})` : ''}: ${String(reason).trim()}`);
      return orderFull(orderId);
    })],
    hospitalityRequests: ['manager', () => all("SELECT id FROM orders WHERE status='hosp' AND hosp_status='pending' ORDER BY id").map((o) => orderFull(o.id))],
    decideHospitality: ['manager', ({ orderId, approve, note }) => tx(db, () => {
      const order = get("SELECT * FROM orders WHERE id=? AND status='hosp' AND hosp_status='pending'", orderId) || fail('مفيش طلب ضيافة على الأوردر ده');
      if (!approve) {
        if (!String(note || '').trim()) fail('اكتب سبب الرفض');
        run("UPDATE orders SET status='open', hosp_status='rejected', hosp_reason=? WHERE id=?", `${order.hosp_reason} — اترفضت (${user.name}): ${String(note).trim()}`, orderId);
        log('رفض ضيافة', `أوردر ${orderId}: ${String(note).trim()}`);
        return orderFull(orderId);
      }
      const requester = order.hosp_by;
      run("UPDATE orders SET status='open' WHERE id=?", orderId);
      const done = handlers.pay[1]({ orderId, hospitality: true });
      run("UPDATE orders SET hosp_status='approved', hosp_by=? WHERE id=?", `${requester} ← وافق ${user.name}`, orderId);
      log('موافقة ضيافة', `أوردر ${orderId}: طلب ${requester} — ${order.hosp_reason}`);
      return done;
    })],
    cancelOrder: ['cashier', ({ orderId, reason: why }) => tx(db, () => {
      const reason = String(why || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      const order = orderFull(orderId);
      if (order.status === 'cancelled') fail('الأوردر ملغي بالفعل');
      if (!reason) fail('اكتب سبب الإلغاء');
      // اللي فلوسه اتحصلت إلغاؤه معناه فلوس بترجع، فبيفضل للمدير
      if (order.status !== 'open' && !can('manage')) fail('الأوردر ده اتحاسب خلاص — إلغاؤه من المدير');
      if (order.status === 'paid' && get('SELECT closed_at FROM shifts WHERE id=?', order.shift_id).closed_at) fail('اليوم ده اتقفل، مينفعش يتلغي');
      credit.beforeCancel(order);
      reverseMoves('order_id', orderId);
      const value = order.total || order.subtotal;
      const entry = log('إلغاء أوردر', `أوردر ${orderId} (${value}) — ${reason}`);
      run("UPDATE orders SET status='cancelled', note=?, cancel_log=?, cancel_total=? WHERE id=?", reason, Number(entry.lastInsertRowid), value, orderId);
    })],
    recentOrders: ['cashier', () => {
      // الكاشير يشوف أوردرات الوردية الحالية بس
      const rows = !can('sales')
        ? all("SELECT * FROM orders WHERE status<>'open' AND shift_id=? ORDER BY id DESC", currentShift().id)
        : all("SELECT * FROM orders WHERE status<>'open' ORDER BY paid_at DESC, id DESC LIMIT 200");
      if (!isBoss()) rows.forEach((r) => delete r.cost);
      rows.forEach((r) => { r.customer = credit.nameOf(r.customer_id); });
      return rows;
    }],
    salesReport: ['manager', (range) => {
      const r = report(range);
      return { orders: r.orders, gross: r.gross, discount: r.discount, hospitality: r.hospitality, events: r.events, net: r.net, byMethod: r.byMethod, creditGiven: r.creditGiven, creditCollected: r.creditCollected, byType: r.byType,
        products: r.products.map(({ name, qty, sales }) => ({ name, qty, sales })), ...team(range) };
    }],

    suppliers: ['accountant', ({ id } = {}) => {
      // لو المصروف اتلغى من صفحة المصروفات يبقى المبلغ لسه علينا
      const txns = all('SELECT t.*, CASE WHEN e.voided=1 THEN 0 ELSE t.paid END AS paid_now FROM supplier_txns t LEFT JOIN expenses e ON e.id=t.expense_id WHERE t.voided=0 ORDER BY t.id');
      const sum = (rows, key) => money(rows.reduce((s, r) => s + r[key], 0));
      const dues = openDues();
      let balance = 0;
      const rows = txns.filter((t) => t.supplier_id === id).map((t) => {
        balance = money(balance + t.total - t.paid_now);
        const due = dues.find((d) => d.id === t.id);
        return { id: t.id, opening: !!t.opening, purchaseId: t.purchase_id, at: t.at, item: t.item, qty: t.qty, total: t.total, paid: t.paid_now, method: t.paid_now ? t.method : '', note: t.note, by: t.by, balance,
          dueOn: t.total > t.paid_now ? t.due_on || '' : '', remaining: due?.remaining ?? 0, days: due?.days ?? null };
      }).reverse();
      return {
        suppliers: all('SELECT * FROM suppliers ORDER BY name').map((s) => {
          const mine = txns.filter((t) => t.supplier_id === s.id);
          const next = dues.find((d) => d.supplierId === s.id && d.dueOn);
          const start = mine.find((t) => t.opening);
          return { ...s, opening: start?.total || 0, openingDue: start?.due_on || '', total: sum(mine, 'total'), paid: sum(mine, 'paid_now'), balance: money(sum(mine, 'total') - sum(mine, 'paid_now')), nextDue: next?.dueOn || '', nextDays: next?.days ?? null };
        }),
        rows, dues, owed: (() => {
          const part = (ok) => money(dues.filter(ok).reduce((s, d) => s + d.remaining, 0));
          return { total: part(() => true), late: part((d) => d.days !== null && d.days < 0), week: part((d) => d.days !== null && d.days >= 0 && d.days <= 7), month: part((d) => d.days > 7 && d.days <= 30), later: part((d) => d.days > 30), open: part((d) => d.days === null) };
        })(),
        alertDays: alertDays(), methods: METHODS, ingredients: all('SELECT id, name, unit FROM ingredients WHERE gone=0 ORDER BY name'),
      };
    }],
    saveSupplier: ['accountant', ({ id, name, phone, note, opening, openingDue }) => tx(db, () => {
      const clean = String(name || '').trim();
      if (!clean) fail('اكتب اسم المورد');
      if (get('SELECT 1 FROM suppliers WHERE name=? AND id<>?', clean, id || 0)) fail('المورد ده موجود');
      if (id) run('UPDATE suppliers SET name=?, phone=?, note=? WHERE id=?', clean, phone || '', note || '', id);
      else run('INSERT INTO suppliers (name, phone, note) VALUES (?,?,?)', clean, phone || '', note || '');
      log('حفظ مورد', clean);
      if (opening !== undefined) openingBalance(get('SELECT * FROM suppliers WHERE name=?', clean), opening, openingDue);
    })],
    // أرصدة كل الموردين مرة واحدة: المورد الموجود بيتعدل، والاسم الجديد بيتضاف
    saveSupplierBalances: ['accountant', ({ rows }) => tx(db, () => {
      if (!Array.isArray(rows) || rows.length > 1000) fail('مفيش أرصدة');
      let count = 0;
      for (const r of rows) {
        const name = String(r.name || '').trim();
        if (!r.id && !name) { if (Number(r.amount) > 0) fail('في رصيد من غير اسم مورد'); continue; }
        let supplier = r.id ? get('SELECT * FROM suppliers WHERE id=?', Number(r.id)) || fail('المورد مش موجود') : get('SELECT * FROM suppliers WHERE name=?', name);
        if (supplier && !r.id) fail(`${name} موجود في القايمة — اكتب رصيده في سطره`);
        if (!supplier) { run("INSERT INTO suppliers (name, phone, note) VALUES (?,'','')", name); log('حفظ مورد', name); supplier = get('SELECT * FROM suppliers WHERE name=?', name); count += 1; openingBalance(supplier, r.amount, r.dueOn); } else if (openingBalance(supplier, r.amount, r.dueOn)) count += 1;
      }
      return { count };
    })],
    addSupplierInvoice: ['accountant', (args) => tx(db, () => supplierInvoice(args))],
    // تعديل فاتورة مورد: المحاسب وصاحب الكافيه. فواتير المشتريات الجديدة بتتعدل الملاحظة والميعاد بس
    editSupplierInvoice: ['accountant', ({ id, total, dueOn, note, item }) => tx(db, () => {
      const t = get('SELECT * FROM supplier_txns WHERE id=? AND voided=0', id) || fail('الفاتورة مش موجودة');
      if (t.opening) fail('الرصيد السابق بيتعدل من «أرصدة الموردين»');
      const before = `${t.item}: ${t.total}${t.due_on ? ` — السداد ${t.due_on}` : ''}`;
      let value = t.total;
      let label = t.item;
      if (!t.purchase_id) {
        value = amountOf(total, 'قيمة الفاتورة');
        if (!value) fail('اكتب قيمة الفاتورة');
        if (value < t.paid) fail(`الفاتورة أقل من المدفوع (${t.paid}) — عدّل المدفوع الأول`);
        label = String(item || '').trim() || t.item;
      }
      const due = value > t.paid ? String(dueOn || t.due_on || '') : '';
      if (value > t.paid && !/^\d{4}-\d{2}-\d{2}$/.test(due)) fail('اختار ميعاد السداد');
      run('UPDATE supplier_txns SET item=?, total=?, due_on=?, note=? WHERE id=?', label, value, due, String(note ?? t.note ?? ''), id);
      if (!t.purchase_id && t.qty > 0 && value !== t.total) {
        const ing = get('SELECT id FROM ingredients WHERE name=?', t.item);
        if (ing) setCost(ing.id, value / t.qty, 'supplier', id, 'تعديل فاتورة مورد');
      }
      log('تعديل فاتورة مورد', `#${id} ${before} ← ${label}: ${value}${due ? ` — السداد ${due}` : ''}`);
    })],
    paySupplier: ['accountant', ({ supplierId, amount, method, fromDrawer, note, photo }) => tx(db, () => {
      const supplier = get('SELECT * FROM suppliers WHERE id=?', supplierId) || fail('اختار المورد من القايمة الأول');
      const value = amountOf(amount, 'المبلغ');
      if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
      const owed = supplierOwed(supplier.id);
      if (value > owed) fail(`الباقي للمورد ${owed} ج بس`);
      const expenseId = supplierExpense('دفعة لمورد', value, method, supplier.name, note, fromDrawer, photo);
      run('INSERT INTO supplier_txns (supplier_id, item, total, paid, method, expense_id, note, at, by) VALUES (?,?,0,?,?,?,?,?,?)',
        supplier.id, 'دفعة', value, method, expenseId, note || '', stamp(), user.name);
      log('دفع لمورد', `${supplier.name}: ${value} (${method})`);
    })],
    voidSupplierTxn: ['accountant', ({ id }) => tx(db, () => {
      const t = get('SELECT * FROM supplier_txns WHERE id=? AND voided=0', id) || fail('الحركة مش موجودة');
      if (t.purchase_id) fail('دي فاتورة مشتريات — إلغاؤها من شاشة المشتريات');
      if (t.opening) { openingBalance(get('SELECT * FROM suppliers WHERE id=?', t.supplier_id), 0); return; }
      const e = t.expense_id && get('SELECT * FROM expenses WHERE id=? AND voided=0', t.expense_id);
      if (e) {
        if (get('SELECT closed_at FROM shifts WHERE id=?', e.shift_id).closed_at) fail('اليوم ده اتقفل');
        reverseMoves('purchase_id', e.id);
        run('UPDATE expenses SET voided=1 WHERE id=?', e.id);
      }
      reverseMoves('purchase_id', -t.id);
      run('UPDATE supplier_txns SET voided=1 WHERE id=?', t.id);
      log('إلغاء حركة مورد', `${t.item}: ${t.total || t.paid}`);
    })],
    expenseLists: ['accountant', () => ({
      types: all('SELECT * FROM expense_types'),
      suppliers: supplierNames(),
      ingredients: all('SELECT id, name, unit FROM ingredients WHERE gone=0 ORDER BY name'),
      methods: METHODS,
      rows: all('SELECT * FROM expenses WHERE shift_id=? AND voided=0 ORDER BY id DESC', currentShift().id),
      
    })],
    addExpense: ['accountant', ({ category, amount, method, supplier, note, isPurchase, ingredientId, qty, dueOn, photo }) => tx(db, () => {
      const file = payProof(photo, method, 'expense') || proof(photo, 'expense');
      if (method === 'آجل') {
        if (!isPurchase) fail('الآجل للمشتريات بس');
        const from = get('SELECT id FROM suppliers WHERE name=?', supplier || '') || fail('اختار المورد من القائمة علشان الآجل');
        return supplierInvoice({ supplierId: from.id, ingredientId, item: category, qty, total: amount, terms: 'آجل', paid: 0, note, dueOn });
      }
      const value = amountOf(amount, 'المبلغ');
      if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
      if (!METHODS.includes(method)) fail('اختار طريقة الدفع');
      const ing = isPurchase && ingredientId ? get('SELECT * FROM ingredients WHERE id=?', ingredientId) : null;
      const quantity = ing ? amountOf(qty, 'الكمية') : null;
      if (ing && !quantity) fail('اكتب الكمية — رقم أكبر من صفر');
      const name = isPurchase ? ing?.name ?? category : category;
      if (!name) fail('اختار البند');
      const kind = isPurchase ? 'مشتريات' : get('SELECT kind FROM expense_types WHERE name=?', name)?.kind ?? 'متغير';
      const r = run('INSERT INTO expenses (category, kind, amount, method, supplier, note, is_purchase, ingredient_id, qty, shift_id, at, by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        name, kind, value, method, supplier || '', note || '', isPurchase ? 1 : 0, ing?.id ?? null, quantity, currentShift().id, stamp(), user.name);
      run('UPDATE expenses SET photo=? WHERE id=?', file, Number(r.lastInsertRowid));
      linkSupplier(Number(r.lastInsertRowid), supplier, name, quantity, value, method);
      if (ing) {
        moveStock(ing.id, quantity, { purchaseId: Number(r.lastInsertRowid) });
        setCost(ing.id, value / quantity, 'expense', Number(r.lastInsertRowid));
      }
      log(isPurchase ? 'مشتريات' : 'مصروف', `${name}: ${value} (${method})`);
    })],
    voidExpense: ['accountant', ({ id }) => tx(db, () => {
      const e = get('SELECT * FROM expenses WHERE id=? AND voided=0', id) || fail('البند مش موجود');
      if (e.purchase_ref) fail('ده جزء من فاتورة مشتريات — إلغاؤها من شاشة المشتريات');
      if (get('SELECT closed_at FROM shifts WHERE id=?', e.shift_id).closed_at) fail('اليوم ده اتقفل');
      reverseMoves('purchase_id', id);
      unlinkSupplier(id);
      run('UPDATE expenses SET voided=1 WHERE id=?', id);
      log('إلغاء مصروف', `${e.category}: ${e.amount}`);
    })],

    shift: ['accountant', () => shiftSummary(currentShift().id)],
    openingCash: ['cashier', ({ amount }) => {
      const value = amountOf(amount, 'العهدة');
      const shift = currentShift();
      if (!can('expenses') && shift.opening_cash) fail('العهدة اتسجلت، تعديلها من المحاسب');
      run('UPDATE shifts SET opening_cash=? WHERE id=?', value, shift.id);
      log('عهدة أول الوردية', String(value));
    }],
    closeShift: ['cashier', ({ actualCash, actualElectronic, note, count }) => tx(db, () => {
      // ترابيزات اتفتحت ومطلبوش حاجة: بتتقفل لوحدها وقت التقفيل
      for (const o of all("SELECT id, table_no, type FROM orders WHERE status='open' AND event_main=0 AND NOT EXISTS (SELECT 1 FROM order_items WHERE order_id=orders.id)")) {
        run("UPDATE orders SET status='cancelled', note='اتقفلت من غير طلب' WHERE id=?", o.id);
        log(o.type === 'تيك أواي' ? 'إلغاء تيك أواي فاضي' : 'قفل ترابيزة فاضية', `أوردر ${o.id}${o.table_no ? ` (ترابيزة ${o.table_no})` : ''} وقت التقفيل`);
      }
      const s = shiftSummary(currentShift().id);
      if (s.openOrders) fail(`في ${s.openOrders} أوردر لسه مفتوح`);
      // جرد الدرج بالفئات: لو اتكتب هو اللي بيتحسب
      const counted = Object.entries(count || {}).map(([d, n]) => [Number(d), Number(n)]).filter(([d, n]) => d > 0 && n > 0);
      const cash = counted.length ? money(counted.reduce((sum, [d, n]) => sum + d * n, 0)) : amountOf(actualCash, 'الكاش الفعلي');
      run('UPDATE shifts SET cash_count=? WHERE id=?', JSON.stringify(counted), s.id);
      const electronic = amountOf(actualElectronic, 'الإلكتروني الفعلي');
      run('UPDATE shifts SET closed_at=?, closed_by=?, expected_cash=?, actual_cash=?, expected_electronic=?, actual_electronic=?, note=? WHERE id=?',
        stamp(), user.name, s.expectedCash, cash, s.expectedElectronic, electronic, note || '', s.id);
      log('تقفيل اليوم', `كاش ${cash}/${s.expectedCash} — إلكتروني ${electronic}/${s.expectedElectronic}${s.heldTotal ? ` — ضيافة معلقة على الكاشير ${s.heldTotal}` : ''}${s.ownerCash ? ` — مسحوبات صاحب الكافيه ${s.ownerCash}` : ''}${s.creditTotal ? ` — آجل النهارده ${s.creditTotal}` : ''}${s.transferOut ? ` — اتحول من الدرج ${s.transferOut}` : ''}${s.transferIn ? ` — اتحول للدرج ${s.transferIn}` : ''}`);
      chargeShort(s, money(s.expectedCash - cash));
      return shiftSummary(s.id);
    })],

    report: ['accountant', report],
    books: ['accountant', books],
    recipe: ['accountant', ({ id }) => all('SELECT i.name, i.unit, r.qty, r.qty*i.unit_cost AS cost FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=?', id)],
    assets: ['accountant', () => assetList()],
    assetReport: ['accountant', assetReport],
    // بيع أو تخريد أصل: تكتب التاريخ واتباع بكام (صفر لو اتخرد من غير فلوس)
    disposeAsset: ['accountant', ({ id, on, value }) => {
      const a = get('SELECT * FROM assets WHERE id=?', id) || fail('الأصل ده مش موجود — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(on || '')) fail('اختار تاريخ البيع');
      if (on < a.bought_on) fail('تاريخ البيع قبل تاريخ الشراء');
      if (on > localDate()) fail('تاريخ البيع لسه مجاش');
      const price = amountOf(value === '' || value === undefined ? 0 : value, 'سعر البيع');
      run('UPDATE assets SET disposed_on=?, disposed_value=? WHERE id=?', on, price, id);
      const gain = disposalGain({ ...a, disposed_on: on, disposed_value: price });
      log(price ? 'بيع أصل' : 'تخريد أصل', `${a.name}: اتباع بـ ${price} — القيمة الدفترية ${bookValueAt(a, on)} — ${gain >= 0 ? 'ربح' : 'خسارة'} ${Math.abs(gain)}`);
      return { gain, bookValue: bookValueAt(a, on) };
    }],
    undisposeAsset: ['accountant', ({ id }) => {
      const a = get('SELECT * FROM assets WHERE id=?', id) || fail('الأصل ده مش موجود — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
      run('UPDATE assets SET disposed_on=NULL, disposed_value=NULL WHERE id=?', id);
      log('إلغاء بيع أصل', a.name);
    }],
    // أصل جديد أو تعديل أصل: التكلفة، مدة الإهلاك بالسنين، وقيمة الخردة اللي هيتباع بيها في الآخر
    saveAsset: ['accountant', ({ id, name, category, boughtOn, cost, lifeYears, salvage, note }) => {
      if (!String(name || '').trim()) fail('اكتب اسم الأصل');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(boughtOn || '')) fail('اختار تاريخ الشراء');
      const value = amountOf(cost, 'التكلفة');
      const life = amountOf(lifeYears, 'مدة الإهلاك بالسنين');
      if (!value || !life) fail('اكتب التكلفة ومدة الإهلاك');
      if (life > 50) fail('مدة الإهلاك من 1 شهر لـ 50 سنة');
      if (life * 12 < 1) fail('مدة الإهلاك أقل حاجة شهر');
      const scrap = salvage === '' || salvage === undefined || salvage === null ? 0 : amountOf(salvage, 'قيمة الخردة');
      if (scrap >= value) fail('قيمة الخردة لازم تكون أقل من التكلفة');
      if (id) {
        const a = get('SELECT * FROM assets WHERE id=?', id) || fail('الأصل ده مش موجود — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
        run('UPDATE assets SET name=?, category=?, bought_on=?, cost=?, life_years=?, salvage=?, note=? WHERE id=?', name.trim(), category || '', boughtOn, value, life, scrap, note || '', id);
        log('تعديل أصل', `${a.name}: ${a.cost} على ${a.life_years} سنة ← ${value} على ${life} سنة، خردة ${scrap}`);
        return;
      }
      run('INSERT INTO assets (name, category, bought_on, cost, life_years, salvage, note) VALUES (?,?,?,?,?,?,?)', name.trim(), category || '', boughtOn, value, life, scrap, note || '');
      log('إضافة أصل', `${name}: ${value} على ${life} سنة، خردة ${scrap}`);
    }],
    deleteAsset: ['accountant', ({ id }) => {
      const a = get('SELECT * FROM assets WHERE id=?', id) || fail('الأصل ده مش موجود — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
      run('DELETE FROM assets WHERE id=?', id);
      log('حذف أصل', `${a.name}: ${a.cost}`);
    }],
    drawer: ['cashier', () => {
      const s = shiftSummary(currentShift().id);
      const rows = all('SELECT id, category, supplier, amount, note, at, by, photo FROM expenses WHERE shift_id=? AND voided=0 AND from_drawer=1 AND method=\'كاش\' AND by=? ORDER BY id DESC', s.id, user.name);
      return { receipts: receiptsOf(s.id), deposits: s.deposits, depositCash: s.depositCash, credits: s.credits, creditTotal: s.creditTotal, collections: s.collections, collectedCash: s.collectedCash, owing: credit.owing(), id: s.id, business_date: s.business_date, opening_cash: s.opening_cash, payments: s.payments, cashSales: s.cashSales, cashSpent: s.cashSpent,
        chargesCashier: chargesCashier(), chargeTo: employeeOf(user.name)?.name || null,
        expectedCash: s.expectedCash, expectedElectronic: s.expectedElectronic, openOrders: s.openOrders, expenses: rows, held: s.held, heldTotal: s.heldTotal,
        owner: ownerRows(s.id), ownerCash: s.ownerCash,
        methods: [...METHODS], transfers: s.transfers, transferOut: s.transferOut, transferIn: s.transferIn, electronicLeft: s.electronicLeft,
        otherSpent: money(s.cashSpent - rows.reduce((sum, r) => sum + r.amount, 0)),
        types: all("SELECT name FROM expense_types WHERE name NOT IN ('مرتبات','إيجار','سلف')").map((t) => t.name),
        suppliers: supplierNames(),
        ingredients: all('SELECT id, name, unit FROM ingredients WHERE gone=0 ORDER BY name') };
    }],
    // خاص بصاحب الكافيه: مسحوبات شخصية (كاش بيخرج من الدرج) أو ضيافات (قيمتها مسجلة بس) بالتفاصيل
    addOwnerEntry: ['cashier', ({ kind, amount, details, note }) => tx(db, () => {
      if (!['مسحوبات شخصية', 'ضيافة'].includes(kind)) fail('اختار النوع');
      const value = amountOf(amount, 'المبلغ');
      if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
      if (!String(details || '').trim()) fail('اكتب التفاصيل (إيه اللي اتسحب أو اتضاف ولمين)');
      run('INSERT INTO owner_draws (shift_id, kind, amount, details, note, at, by) VALUES (?,?,?,?,?,?,?)', currentShift().id, kind, value, String(details).trim(), String(note || '').trim(), stamp(), user.name);
      log('خاص بصاحب الكافيه', `${kind}: ${value} — ${String(details).trim()}`);
    })],
    voidOwnerEntry: ['cashier', ({ id }) => tx(db, () => {
      const e = get('SELECT * FROM owner_draws WHERE id=? AND voided=0 AND shift_id=?', id, currentShift().id) || fail('مينفعش تلغي البند ده');
      if (e.by !== user.name && !can('expenses')) fail('تلغي اللي سجلته بس');
      run('UPDATE owner_draws SET voided=1 WHERE id=?', id);
      log('إلغاء خاص بصاحب الكافيه', `${e.kind}: ${e.amount}`);
    })],
    // الخدمة والضريبة المجمعة في الفترة (كل أوردر لوحده)
    taxService: ['accountant', ({ from, to }) => {
      const rows = all("SELECT o.id, o.paid_at AS at, o.table_no, o.type, o.paid_by AS by, o.total - o.service - o.tax AS net, o.service, o.tax, o.total FROM orders o JOIN shifts s ON s.id=o.shift_id WHERE o.status='paid' AND s.business_date BETWEEN ? AND ? AND (o.service>0 OR o.tax>0) ORDER BY o.paid_at", from, to);
      const days = {};
      for (const r of rows) { const d = r.at.slice(0, 10); (days[d] ||= { day: d, orders: 0, service: 0, tax: 0 }); days[d].orders++; days[d].service = money(days[d].service + r.service); days[d].tax = money(days[d].tax + r.tax); }
      return { service: money(rows.reduce((s, r) => s + r.service, 0)), tax: money(rows.reduce((s, r) => s + r.tax, 0)), orders: rows.length, days: Object.values(days), rows };
    }],
    // أيام فيها فرق أو ملاحظة: بتفتح منين جت
    shiftDiffs: ['accountant', ({ from, to }) => all('SELECT id, business_date, closed_by, closed_at, expected_cash, actual_cash, expected_electronic, actual_electronic, note FROM shifts WHERE closed_at IS NOT NULL AND business_date BETWEEN ? AND ? AND (actual_cash<>expected_cash OR actual_electronic<>expected_electronic OR COALESCE(note,\'\')<>\'\') ORDER BY business_date DESC, id DESC', from, to)
      .map((s) => ({ ...s, cashDiff: money(s.actual_cash - s.expected_cash), electronicDiff: money(s.actual_electronic - s.expected_electronic), owner: ownerRows(s.id), held: all("SELECT id, hosp_reason, hosp_by FROM orders WHERE status='hosp' AND shift_id=?", s.id) }))],
    addDrawerExpense: ['cashier', ({ category, amount, note, isPurchase, ingredientId, qty, supplier, photo }) => tx(db, () => {
      const file = proof(photo, 'drawer');
      const value = amountOf(amount, 'المبلغ');
      if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
      const ing = isPurchase && ingredientId ? get('SELECT * FROM ingredients WHERE id=?', ingredientId) || fail('الخامة مش موجودة') : null;
      const quantity = ing ? amountOf(qty, 'الكمية') : null;
      if (ing && !quantity) fail('اكتب الكمية — رقم أكبر من صفر');
      const name = isPurchase ? ing?.name ?? String(category || '').trim() : category;
      if (!name) fail(isPurchase ? 'اكتب اسم المشتريات' : 'اختار البند');
      if (!isPurchase && !get("SELECT 1 FROM expense_types WHERE name=? AND name NOT IN ('مرتبات','إيجار','سلف')", name)) fail('اختار البند');
      const r = run('INSERT INTO expenses (category, kind, amount, method, supplier, note, is_purchase, ingredient_id, qty, shift_id, at, by, from_drawer) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)',
        name, isPurchase ? 'مشتريات' : 'متغير', value, 'كاش', supplier || '', note || '', isPurchase ? 1 : 0, ing?.id ?? null, quantity, currentShift().id, stamp(), user.name);
      run('UPDATE expenses SET photo=? WHERE id=?', file, Number(r.lastInsertRowid));
      // المخزون بيزيد، وسعر الوحدة يفضل في إيد المحاسب علشان غلطة ما تغيرش الأسعار
      if (ing) moveStock(ing.id, quantity, { purchaseId: Number(r.lastInsertRowid) });
      linkSupplier(Number(r.lastInsertRowid), supplier, name, quantity, value, 'كاش');
      log(isPurchase ? 'مشتريات من الدرج' : 'مصروف من الدرج', `${name}: ${value}`);
    })],
    voidDrawerExpense: ['cashier', ({ id }) => tx(db, () => {
      const e = get('SELECT * FROM expenses WHERE id=? AND voided=0 AND from_drawer=1 AND by=? AND shift_id=?', id, user.name, currentShift().id) || fail('مينفعش تلغي البند ده');
      if (e.purchase_ref) fail('ده جزء من فاتورة مشتريات — إلغاؤها من شاشة المشتريات');
      reverseMoves('purchase_id', id);
      unlinkSupplier(id);
      run('UPDATE expenses SET voided=1 WHERE id=?', id);
      log('إلغاء من الدرج', `${e.category}: ${e.amount}`);
    })],
    alerts: [['cashier', 'hr', 'chef'], () => alertList()],
    clearAlert: [['cashier', 'hr', 'chef'], ({ key }) => { const i = flags.findIndex((f) => f.key === key); if (i >= 0) flags.splice(i, 1); }],
    markBilled: ['cashier', ({ orderId }) => { openOrder(orderId); const { due } = orderFull(orderId); run('UPDATE orders SET billed=?, billed_total=? WHERE id=?', stamp(), due, orderId); log('طباعة الحساب', `أوردر ${orderId}: ${due}`); }],
    dayReport: ['cashier', ({ shiftId }) => {
      const s = shiftSummary(shiftId);
      const kept = get('SELECT COALESCE(SUM(kept),0) AS v FROM events WHERE kept_shift=?', shiftId).v;
      if (!s.id) fail('اليوم مش موجود');
      if (!can('reports') && s.closed_at && s.closed_by !== user.name) fail('تقدر تطبع تقفيلك بس');
      const where = "o.shift_id=? AND o.status='paid'";
      return {
        ...s,
        count: JSON.parse(s.cash_count || '[]'),
        receipts: receiptsOf(shiftId),
        owner: ownerRows(shiftId),
        totals: get(`SELECT COUNT(*) AS orders, COALESCE(SUM(subtotal),0) AS gross, COALESCE(SUM(discount),0) AS discount, COALESCE(SUM(hospitality),0) AS hospitality, COALESCE(SUM(event_fee),0) + ? AS events, COALESCE(SUM(service),0) AS service, COALESCE(SUM(tax),0) AS tax, COALESCE(SUM(total - service - tax),0) + ? AS net FROM orders o WHERE ${where}`, kept, kept, shiftId),
        products: all(`SELECT i.name, SUM(i.qty) AS qty, SUM(i.price*i.qty) AS sales FROM order_items i JOIN orders o ON o.id=i.order_id WHERE ${where} GROUP BY i.name ORDER BY MAX(i.pack_id IS NULL) DESC, qty DESC`, shiftId),
        waiters: all(`SELECT COALESCE(o.waiter,'—') AS name, COUNT(*) AS orders, SUM(o.total - o.service - o.tax) AS sales FROM orders o WHERE ${where} GROUP BY 1 ORDER BY sales DESC`, shiftId),
        cashiers: all(`SELECT COALESCE(o.paid_by,'—') AS name, COUNT(*) AS orders, SUM(o.total - o.service - o.tax) AS sales FROM orders o WHERE ${where} GROUP BY 1 ORDER BY sales DESC`, shiftId),
// كل اللي اتصرف في اليوم بتفاصيله، من الدرج أو من أي خزنة تانية
        expenses: all(`SELECT e.category, e.amount, e.note, e.by, e.at, e.method, e.supplier, e.from_drawer, (SELECT GROUP_CONCAT(l.item, '، ') FROM purchase_lines l WHERE l.purchase_id=e.purchase_ref) AS items
          FROM expenses e WHERE e.shift_id=? AND e.voided=0 ORDER BY (e.method='كاش' AND e.from_drawer=1) DESC, e.id`, shiftId),
      };
    }],
    waiters: ['waiter', () => all('SELECT name FROM waiters WHERE active=1 ORDER BY name').map((w) => w.name)],
    saveWaiter: ['manager', ({ name }) => {
      const clean = String(name || '').trim() || fail('اكتب اسم الويتر');
      run('INSERT INTO waiters (name) VALUES (?) ON CONFLICT(name) DO UPDATE SET active=1', clean);
      log('إضافة ويتر', clean);
    }],
    removeWaiter: ['manager', ({ name }) => { run('UPDATE waiters SET active=0 WHERE name=?', name); log('إيقاف ويتر', name); }],
    setWaiter: ['cashier', ({ orderId, waiter }) => {
      const order = openOrder(orderId);
      checkWaiter(waiter);
      // تغيير الويتر بعد ما اتسجل بيأثر على الحوافز، فمحتاج المدير
      if (order.waiter && order.waiter !== waiter && !can('manage')) fail('تغيير الويتر من المدير');
      run('UPDATE orders SET waiter=? WHERE id=?', waiter, orderId);
      log('ويتر', `أوردر ${orderId}: ${waiter}`);
      return orderFull(orderId);
    }],
    audit: ['accountant', audit],
    // شيت المبيعات: كل أوردر بطرق دفعه وصورها، والأصناف، والمصروفات والمشتريات بصورها
    salesSheet: ['accountant', ({ from, to }) => {
      // أصناف ومدفوعات الفترة كلها مرة واحدة، بدل استعلامين لكل أوردر
      const inRange = "orders o JOIN shifts s ON s.id=o.shift_id WHERE o.status='paid' AND s.business_date BETWEEN ? AND ?";
      const group = (rows) => { const map = new Map(); for (const r of rows) { const list = map.get(r.order_id); if (list) list.push(r); else map.set(r.order_id, [r]); } return map; };
      const itemsOf = group(all(`SELECT i.order_id, i.name, i.qty, i.for_item FROM order_items i WHERE i.order_id IN (SELECT o.id FROM ${inRange}) ORDER BY i.order_id, COALESCE(i.for_item, i.id), i.id`, from, to));
      const paidOf = group(all(`SELECT p.order_id, p.method, p.amount, p.photo FROM payments p WHERE p.order_id IN (SELECT o.id FROM ${inRange}) ORDER BY p.id`, from, to));
      const orders = all(`SELECT o.*, s.business_date FROM ${inRange} ORDER BY o.paid_at, o.id`, from, to).map((o) => ({ ...o,
        items: (itemsOf.get(o.id) || []).map((i) => `${i.for_item ? '+ ' : ''}${i.name} × ${i.qty}`).join('، '),
        payments: (paidOf.get(o.id) || []).map(({ method, amount, photo }) => ({ method, amount, photo })) }));
      const expenses = all(`SELECT e.at, e.category, e.amount, e.method, e.supplier, e.note, e.is_purchase, e.by, e.from_drawer, COALESCE(e.photo, p.photo) AS photo, CASE WHEN e.photo<>p.photo THEN p.photo END AS invoice
        FROM expenses e JOIN shifts s ON s.id=e.shift_id LEFT JOIN purchases p ON p.id=e.purchase_ref WHERE e.voided=0 AND s.business_date BETWEEN ? AND ? ORDER BY e.at`, from, to);
      const products = all(`SELECT i.name, SUM(i.qty) AS qty, SUM(i.price*i.qty) AS sales FROM order_items i JOIN orders o ON o.id=i.order_id JOIN shifts s ON s.id=o.shift_id
        WHERE o.status='paid' AND s.business_date BETWEEN ? AND ? GROUP BY i.name ORDER BY MAX(i.pack_id IS NULL) DESC, qty DESC`, from, to);
      const deposits = all(`SELECT d.at, d.event_id, e.kind, e.customer, d.amount, d.method, d.by, d.photo, d.note, s.business_date ${DEPOSITS} AND s.business_date BETWEEN ? AND ? ORDER BY d.id`, from, to);
      const collections = all(`SELECT c.at, u.name AS customer, u.phone, c.amount, c.method, c.by, c.photo, c.note, s.business_date ${credit.PAID} AND s.business_date BETWEEN ? AND ? ORDER BY c.id`, from, to);
      for (const o of orders) o.customer = credit.nameOf(o.customer_id);
      return { from, to, methods: pays.within([...orders.flatMap((o) => o.payments), ...deposits, ...collections]), orders, expenses, products, deposits, collections };
    }],
    // صورة من الموبايل: الكاشير بيفتح كود، والموبايل بيصوّر ويبعت الصورة على نفس الكود
    photoSlot: [['waiter', 'hr'], () => {
      for (const [k, v] of slots) if (Date.now() - v.at > SLOT_LIFE) slots.delete(k);
      const token = crypto.randomBytes(12).toString('hex');
      slots.set(token, { at: Date.now(), photo: null });
      return { token };
    }],
    slotPhoto: [['waiter', 'hr'], ({ token }) => {
      const s = slots.get(String(token || ''));
      if (!s || Date.now() - s.at > SLOT_LIFE) fail('الكود انتهى — افتحه تاني');
      if (s.photo) slots.delete(String(token));
      return { photo: s.photo };
    }],
    // كل الفلوس الإلكترونية (فيزا وإنستاباي وفودافون كاش) داخلة وخارجة بصورها علشان تتراجع. الخارج بالسالب
    walletPayments: ['accountant', ({ from, to }) => all(`SELECT p.id, p.order_id, p.method, p.amount, p.photo, o.paid_at, o.paid_by, o.table_no, o.type FROM payments p JOIN orders o ON o.id=p.order_id
      WHERE o.status='paid' AND p.method<>'كاش' AND p.amount>0 AND o.paid_at BETWEEN ? AND ? || '~'
      UNION ALL SELECT 'd' || d.id, NULL, d.method, d.amount, d.photo, d.at, d.by, NULL, 'ديبوزيت حجز ' || e.customer ${DEPOSITS} AND d.method<>'كاش' AND d.at BETWEEN ? AND ? || '~'
      UNION ALL SELECT 'c' || c.id, NULL, c.method, c.amount, c.photo, c.at, c.by, NULL, 'تحصيل آجل ' || u.name ${credit.PAID} AND c.method<>'كاش' AND c.at BETWEEN ? AND ? || '~'
      UNION ALL SELECT 'e' || x.id, NULL, x.method, -x.amount, COALESCE(x.photo, u.photo), x.at, x.by, NULL, x.category || CASE WHEN COALESCE(x.supplier,'')<>'' THEN ' — ' || x.supplier ELSE '' END
        FROM expenses x LEFT JOIN purchases u ON u.id=x.purchase_ref WHERE x.voided=0 AND x.method NOT IN ('كاش','آجل') AND x.at BETWEEN ? AND ? || '~' ${can('payroll_view') ? '' : "AND x.category NOT IN ('مرتبات','سلف')"}
      ORDER BY 6 DESC, 1 DESC`, from, to, from, to, from, to, from, to)],
    // الكاشير بيعمل العمليات كلها، والمحاسب أو صاحب الكافيه بيراجعها (البيع العادي والدخول مش محتاجين مراجعة)
    cashierOps: ['accountant', ({ from, to, pending = true } = {}) => all(`SELECT a.* FROM audit_log a ${OPS_WHERE} AND a.at BETWEEN ? AND ? || '~' AND (? = 0 OR a.reviewed_at IS NULL) ORDER BY a.id DESC LIMIT 1000`, from || '2000-01-01', to || '2999-12-31', pending ? 1 : 0)],
    reviewOps: ['accountant', ({ ids }) => tx(db, () => {
      const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
      if (!list.length) fail('اختار العمليات اللي راجعتها');
      for (const id of list) run('UPDATE audit_log SET reviewed_by=?, reviewed_at=? WHERE id=? AND reviewed_at IS NULL', user.name, stamp(), id);
      return { reviewed: list.length };
    })],
    stock: ['accountant', () => all('SELECT * FROM ingredients WHERE gone=0 ORDER BY name')],
    saveIngredient: ['accountant', ({ id, stock, reorder_level, unit_cost, min_order, supplier_id }) => tx(db, () => {
      const value = Number(stock);
      if (!Number.isFinite(value)) fail('الرصيد لازم يكون رقم');
      if (Math.abs(value) > 9999999) fail('الرصيد كبير قوي — أقصى رقم 9,999,999');
      const was = get('SELECT * FROM ingredients WHERE id=?', id) || fail('الخامة مش موجودة — ممكن تكون اتمسحت، حدّث الصفحة');
      run('UPDATE ingredients SET stock=?, reorder_level=? WHERE id=?', value, amountOf(reorder_level, 'حد الطلب'), id);
      const cost = Math.max(0, Number(unit_cost) || 0);
      if (cost > 9999999) fail('السعر كبير قوي — أقصى رقم 9,999,999');
      setCost(id, cost, 'manual');
      log('تعديل خامة', `${was.name}: رصيد ${was.stock} ← ${value}${was.unit_cost !== cost ? `، تكلفة الوحدة ${was.unit_cost} ← ${cost}` : ''}${was.reorder_level !== Number(reorder_level || 0) ? `، حد الطلب ${was.reorder_level} ← ${Number(reorder_level || 0)}` : ''}`);
      supply.rules(id, { min_order, supplier_id });
    })],
    saveProduct: ['accountant', ({ id, name, name_en, category, price, active, sweet_choice }) => {
      if (!String(name || '').trim()) fail('اكتب اسم المنتج');
      const row = [name.trim(), menu.resolve(category), amountOf(price, 'السعر'), active ? 1 : 0];
      const was = id ? get('SELECT * FROM products WHERE id=?', id) : null;
      const twin = get('SELECT id FROM products WHERE name=?', row[0]);
      if (twin && twin.id !== Number(id)) fail(`في منتج تاني اسمه "${row[0]}" — اكتب اسم مختلف`);
      if (id) run('UPDATE products SET sort=CASE WHEN category=? THEN sort END, name=?, category=?, price=?, active=? WHERE id=?', row[1], ...row, id);
      else run('INSERT INTO products (name, category, price, active) VALUES (?,?,?,?)', ...row);
      run('UPDATE products SET name_en=? WHERE name=?', String(name_en || '').trim(), row[0]);
      if (sweet_choice !== undefined) run('UPDATE products SET sweet_choice=? WHERE name=? OR size_of=(SELECT id FROM products WHERE name=?)', [0, 2].includes(Number(sweet_choice)) ? Number(sweet_choice) : 1, row[0], row[0]);
      sizes.sync();
      if (was && !was.size_of) sizes.followLead(was, get('SELECT * FROM products WHERE id=?', id));
      if (!was) log('منتج جديد', `${row[0]} (${row[1]}): ${row[2]}`);
      else log('تعديل منتج', `${was.name}${was.name !== row[0] ? ` ← ${row[0]}` : ''}: السعر ${was.price} ← ${row[2]}${was.category !== row[1] ? `، القسم ${was.category} ← ${row[1]}` : ''}${was.active !== row[3] ? `، ${row[3] ? 'اتفتح للبيع' : 'اتوقف من البيع'}` : ''}`);
    }],
    // تفاصيل الباسوردات لصاحب الكافيه: مين، إمتى اتغير وبواسطة مين، قوته، وآخر دخول (الباسورد نفسه مشفر ومبيتعرضش)
    users: ['accountant', () => all('SELECT id, name, role, active, pw_changed_at, pw_changed_by, pw_strength, last_login FROM users ORDER BY active DESC, name').map((u) => ({ ...u, fixed: !!admin && top(u), employeeId: employeeOf(u.name)?.id || 0 }))],
    userEmployees: ['accountant', () => all('SELECT id, name, job FROM employees WHERE active=1 ORDER BY name')],
    // الحساب ده بتاع أنهي موظف: عجز الدرج بينزل عليه
    linkUser: ['accountant', ({ id, employeeId }) => {
      const target = get('SELECT * FROM users WHERE id=?', Number(id)) || fail('المستخدم مش موجود — حدّث الصفحة');
      mayManage(target);
      const e = Number(employeeId) ? get('SELECT id, name FROM employees WHERE id=? AND active=1', Number(employeeId)) || fail('اختار الموظف من القايمة الأول') : null;
      run('UPDATE users SET employee_id=? WHERE id=?', e ? e.id : 0, target.id);
      log('ربط حساب بموظف', `${target.name}: ${e ? e.name : 'مش موظف'}`);
    }],
    saveUser: ['accountant', (u) => { addUser(u); log('حفظ مستخدم', u.name); }],
    disableUser: ['accountant', ({ id }) => {
      const target = get('SELECT * FROM users WHERE id=?', id) || fail('المستخدم مش موجود — حدّث الصفحة');
      if (target.name === user.name) fail('مينفعش توقف نفسك');
      mayManage(target);
      run('UPDATE users SET active=0 WHERE id=?', id);
      log('إيقاف مستخدم', target.name);
    }],
    settings: ['waiter', settingsObject],
    saveSettings: ['accountant', (values) => {
      const was = settingsObject();
      if ('tableCount' in values) {
        const n = Number(values.tableCount);
        if (!Number.isInteger(n) || n < 1 || n > 200) fail('عدد الترابيزات من 1 لـ 200');
        if (get("SELECT 1 FROM orders WHERE status='open' AND table_no>?", n)) fail('في ترابيزة مفتوحة برقم أكبر من العدد الجديد');
      }
      for (const key of ['wasteFirstPct', 'wasteSecondPct', 'wasteThirdPct']) if (key in values && values[key] !== '' && !(Number(values[key]) >= 0 && Number(values[key]) <= 100)) fail('نسبة التحميل من 0 لـ 100');
      if ('countReviewPct' in values && !(Number(values.countReviewPct) >= 1 && Number(values.countReviewPct) <= 100)) fail('نسبة مراجعة الجرد من 1 لـ 100');
      if ('expiryAlertDays' in values && !(Number.isInteger(Number(values.expiryAlertDays)) && Number(values.expiryAlertDays) >= 0 && Number(values.expiryAlertDays) <= 365)) fail('أيام تنبيه الصلاحية من 0 لـ 365');
      for (const key of ['serviceRate', 'taxRate']) if (key in values && values[key] !== '' && !(Number(values[key]) >= 0 && Number(values[key]) <= 100)) fail('النسبة من 0 لـ 100');
      // مفتوحة من غير نسبة = صفر على كل حساب من غير ما حد ياخد باله
      for (const [on, rate, label] of [['serviceOn', 'serviceRate', 'الخدمة'], ['taxOn', 'taxRate', 'الضريبة']]) {
        const next = { ...was, ...values };
        if ([on, rate].some((k) => k in values && String(values[k] ?? '') !== (was[k] ?? '')) && next[on] === '1' && !(Number(next[rate]) > 0)) fail(`اكتب نسبة ${label} — من غيرها مش هتتحسب على العميل`);
      }
      if ('backupAt' in values && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(values.backupAt))) fail('اكتب ساعة النسخة اليومية');
      if ('guestRing' in values && !['0', '1', '2', '3'].includes(String(values.guestRing))) fail('اختار الرنة من القايمة');
      if ('dueAlertDays' in values && !(Number.isInteger(Number(values.dueAlertDays)) && Number(values.dueAlertDays) >= 0 && Number(values.dueAlertDays) <= 60)) fail('أيام التنبيه من 0 لـ 60');
      for (const key of ['cashierCharge', 'posParts', 'guestReviews', 'dueAlertDays', 'guestOrders', 'guestOnline', 'staffOnline', 'guestApproval', 'guestRing', 'waiterRing', 'hostIp', 'tablets', 'port', 'cafeName', 'footer', 'footerEn', 'width', 'cashierPrinter', 'kitchenPrinter', 'a4Printer', 'tableCount', 'serviceOn', 'serviceRate', 'serviceTakeaway', 'taxOn', 'taxRate', 'taxOnService', 'requirePhotos', 'payPhotos', 'wasteCharge', 'wasteBasis', 'wasteFirstPct', 'wasteSecondPct', 'wasteThirdPct', 'expiryAlertDays', 'countCharge', 'countReviewPct', 'eventTaxed', 'backupAt']) {
        if (key in values) run('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(values[key] ?? ''));
      }
      const now = settingsObject();
      const diff = Object.keys(now).filter((k) => k in values && (was[k] ?? '') !== now[k]).map((k) => `${SETTING_LABELS[k] || k}: ${settingText(was[k])} ← ${settingText(now[k])}`);
      if (diff.length) log('تعديل الإعدادات', diff.join('، '));
    }],
  };

  const boxes = require('./boxes')({ db, all, get, run, log, fail, money, stamp, amountOf, tx, currentShift, user: () => user, methodsWithin: (rows) => pays.within(rows) });
  Object.assign(handlers, events.handlers, credit.handlers, transfers.handlers, boxes.handlers, require('./cancelled')({ db, all, run, fail, stamp, tx, user: () => user }).handlers);
  const policy = require('./policy')({ get, run, fail });
  const backOffice = require('./back-office')({ hashPin, db, all, get, run, log, fail, amountOf, money, stamp, localDate, currentShift, moveStock, reverseMoves, tx, METHODS, user: () => user, policy, can, payProof, sectionOf: (c) => menu.resolve(c), ownPacks: (...a) => packing.ownPacks(...a), pinMilk: (id) => extras.milk.pin(id), sweet: () => extras.sweet, milk: () => extras.milk, isBaseMilk: (id) => extras.milk.base()?.id === id, sizes: () => sizes, addons: () => addons });
  Object.assign(handlers, backOffice, require('./recipe-sheet')({ all, run, log, tx, db, fail, backOffice, extras: () => extras }));
  const purchases = require('./purchases')({ db, all, get, run, log, fail, amountOf, money, stamp, localDate, currentShift, moveStock, reverseMoves, tx, METHODS, user: () => user, isBoss: () => can('expenses'), can, policy, setCost, proof, payProof });
  Object.assign(handlers, purchases.handlers);

  // تنبيهات الحاجات الغلط
  const flags = [];
  const flag = (text) => flags.push({ key: `flag-${Date.now()}-${flags.length}`, text, dismiss: true });
  function alertList() {
    const list = [...flags];
    const add = (key, text) => list.push({ key, text });
    const pendingLeaves = hr.pendingFor(user);
    if (pendingLeaves) add(`leaves-${pendingLeaves}`, `في ${pendingLeaves} طلب إجازة مستني موافقتك — من شؤون العاملين`);
    // طلبات صرف مرتبات أكتر من المتاح: للي يقدر يوافق، والرد للكاشير اللي طلبها
    if (on('payroll_pay')) {
      const waiting = get("SELECT COUNT(*) AS n FROM payout_requests WHERE status='pending'").n;
      if (waiting) add(`payouts-${waiting}`, `في ${waiting} طلب صرف مرتب أكتر من المتاح مستني موافقتك — من المرتبات والإيجارات`);
    }
    for (const r of all("SELECT p.id, p.status, p.amount, p.decided_by, p.decision_note, e.name FROM payout_requests p JOIN employees e ON e.id=p.employee_id WHERE p.requested_by=? AND p.status IN ('approved','rejected') AND p.decided_at >= date('now','localtime')", user.name)) {
      add(`payout-${r.id}-${r.status}`, r.status === 'approved'
        ? `${r.decided_by} وافق على صرف ${r.amount} ج لـ ${r.name} — اصرفها من الدرج`
        : `${r.decided_by} رفض صرف ${r.amount} ج لـ ${r.name}${r.decision_note ? `: ${r.decision_note}` : ''}`);
    }
    if (on('guest_orders')) {
      const waiting = extras.pending();
      if (waiting.length) add(`guest-${waiting.at(-1).id}`, `في ${waiting.length} طلب من موبايل عميل مستني موافقتك — من البيع`);
    }
    if (on('reviews')) for (const r of reviews.badOnes()) add(`review-${r.id}`, `تقييم «وحش» من ${r.tableNo ? `ترابيزة ${r.tableNo}` : 'تيك أواي'} على: ${r.names}`);
    if (!on('pos') && !on('drawer') && !on('purchases') && !on('reports')) return withTargets(list);
    const s = shiftSummary(currentShift().id);
    if (s.expectedCash < 0) add('drawer', `المصروف من الدرج أكتر من اللي فيه (${s.expectedCash} ج) — اتأكد من العهدة`);
    const old = all("SELECT id, table_no FROM orders WHERE status='open' AND +created_at < datetime('now','localtime','-3 hours')");
    if (old.length) add(`old-${old.length}`, `أوردرات مفتوحة من أكتر من 3 ساعات: ${old.map((o) => (o.table_no ? `ترابيزة ${o.table_no}` : `#${o.id}`)).join('، ')}`);
    const low = all('SELECT name FROM ingredients WHERE gone=0 AND (stock < 0 OR (reorder_level > 0 AND stock <= reorder_level)) ORDER BY name');
    if (low.length) add(`stock-${low.length}`, `خامات خلصت أو قربت (${low.length}): ${low.slice(0, 6).map((i) => i.name).join('، ')}${low.length > 6 ? '…' : ''}`);
    // سعر شرا بعيد عن المعتاد = غالباً الكمية أو المبلغ غلط
    for (const p of all(`SELECT e.id, e.category, e.amount, e.qty, i.unit_cost, i.unit FROM expenses e JOIN ingredients i ON i.id=e.ingredient_id
      WHERE e.voided=0 AND e.shift_id=? AND e.qty > 0 AND i.unit_cost > 0`, s.id)) {
      if (Math.abs(p.amount / p.qty - p.unit_cost) > p.unit_cost * 0.3) add(`price-${p.id}`, `راجع مشتريات ${p.category}: ${p.amount} ج على ${p.qty} ${p.unit} — سعر غير معتاد`);
    }
    for (const l of purchases.unusualLines(s.id)) {
      add(`pline-${l.id}`, `راجع فاتورة مشتريات #${l.purchaseId}: ${l.item} ${l.total} ج على ${l.qty} ${l.unit} — سعر غير معتاد`);
    }
    if (on('reports')) {
      const last = get('SELECT * FROM shifts WHERE closed_at IS NOT NULL ORDER BY id DESC LIMIT 1');
      const diff = last ? money(last.actual_cash - last.expected_cash + last.actual_electronic - last.expected_electronic) : 0;
      const short = last ? money(last.expected_cash - last.actual_cash) : 0;
      if (short > 0 && chargesCashier() && !last.charge_id) add(`short-${last.id}`, `عجز الدرج ${short} ج يوم ${last.business_date} منزلش على حد: حساب ${last.closed_by} مش مربوط بموظف (الإعدادات ← المستخدمين)`);
      if (diff) add(`close-${last.id}`, `تقفيل ${last.business_date} فيه ${diff < 0 ? 'عجز' : 'زيادة'} ${Math.abs(diff)} ج (${last.closed_by})`);
    }
    const unpaid = all("SELECT id, table_no FROM orders WHERE status='open' AND billed < datetime('now','localtime','-30 minutes')");
    if (unpaid.length) add(`billed-${unpaid.length}`, `حساب اتطبع من أكتر من نص ساعة ولسه متسجلش دفعه: ${unpaid.map((o) => (o.table_no ? `ترابيزة ${o.table_no}` : `#${o.id}`)).join('، ')}`);
    if (on('orders')) for (const s of supply.dueToday()) add(`supply-${s.id ?? 0}-${localDate()}`, `النهارده ميعاد طلبية ${s.name}: ${s.items.length} صنف وصل لحد الطلب`);
    // مواعيد سداد الموردين: للمحاسب بس
    if (on('suppliers')) {
      const soon = new Map();
      for (const d of openDues().filter((x) => x.days !== null && x.days <= alertDays())) {
        const g = soon.get(d.supplierId) || { ...d, remaining: 0 };
        g.remaining = money(g.remaining + d.remaining);
        soon.set(d.supplierId, g);
      }
      for (const g of soon.values()) {
        const key = `due-${g.supplierId}-${g.dueOn}-${g.remaining}`;
        if (g.days < 0) add(key, `سداد متأخر للمورد ${g.supplier}: ${g.remaining} ج — كان ميعاده ${g.dueOn}`);
        else if (g.days === 0) add(key, `النهارده ميعاد سداد ${g.remaining} ج للمورد ${g.supplier}`);
        else add(key, `فاضل ${g.days} يوم على سداد ${g.remaining} ج للمورد ${g.supplier} (${g.dueOn})`);
      }
    }
    // مشروب بالسالب أو مكسبه أقل من النسبة اللي المحاسب كاتبها
    if (on('recipes')) {
      const bad = pricing.margins().rows.filter((r) => r.status === 'بالسالب' || r.status === 'أقل من النسبة');
      const negative = bad.filter((r) => r.status === 'بالسالب');
      if (negative.length) add(`margin-neg-${negative.length}`, `مشروبات بتتباع بخسارة (${negative.length}): ${negative.slice(0, 5).map((r) => `${r.name} (سعر ${r.price} وتكلفة ${r.cost})`).join('، ')}${negative.length > 5 ? '…' : ''}`);
      const low = bad.length - negative.length;
      if (low) add(`margin-low-${low}`, `مشروبات مكسبها أقل من ${pricing.margins().min}%: ${bad.filter((r) => r.status === 'أقل من النسبة').slice(0, 5).map((r) => `${r.name} (${r.margin}%)`).join('، ')}${low > 5 ? '…' : ''}`);
    }
    if (on('discount')) {
      const hosp = get("SELECT COUNT(*) AS n FROM orders WHERE status='hosp' AND hosp_status='pending'").n;
      if (hosp) add(`hosp-${hosp}`, `في ${hosp} طلب ضيافة مستني موافقتك — شاشة البيع (ضيافة معلقة)`);
    }
    for (const o of all("SELECT id, hosp_reason FROM orders WHERE status='open' AND hosp_status='rejected' AND hosp_by=?", user?.name ?? '')) add(`hosprej-${o.id}`, `طلب الضيافة على أوردر #${o.id} اترفض: ${o.hosp_reason}`);
    if (on('waste')) {
      const exp = waste.expiringSoon();
      if (exp.length) add(`expiry-${exp.length}`, `في ${exp.length} صنف انتهت صلاحيته أو قربت: ${exp.slice(0, 5).map((l) => `${l.name} (${l.expires_on})`).join('، ')}${exp.length > 5 ? '…' : ''}`);
    }
    const pendingPrices = purchases.pendingPriceReviews();
    const ops = on('expenses') ? get(`SELECT COUNT(*) AS n FROM audit_log a ${OPS_WHERE} AND a.reviewed_at IS NULL`).n : 0;
    if (ops) add(`ops-${ops}`, `في ${ops} عملية من الكاشير مستنية مراجعتك`);
    if (pendingPrices && on('expenses')) add(`pricerev-${pendingPrices}`, `في ${pendingPrices} سعر اتغير عن آخر توريد مستني مراجعتك — فواتير المشتريات`);
    const settings = settingsObject();
    if (!settings.cashierPrinter || !settings.kitchenPrinter) add('printers', 'طابعة الكاشير أو المطبخ مش متحددة — من الإعدادات');
    return withTargets(list);
  }

  // كل تنبيه بيفتح الشاشة اللي منها بتتصلح المشكلة (التبويب والقسم الفرعي)
  const TARGETS = { review: ['reviews'], leaves: ['hr', 'الإجازات'], payouts: ['payroll', 'قبض الشهر'], payout: ['drawer'], drawer: ['drawer'], old: ['pos'], billed: ['pos'], guest: ['pos'], stock: ['settings', 'المخزن'],
    price: ['expenses'], ops: ['review'], hosp: ['pos'], hosprej: ['pos'], expiry: ['recipes', 'هالك وتواريخ صلاحية'], pricerev: ['purchases'], margin: ['recipes', 'الأسعار والمكسب'], pline: ['purchases'], close: ['reports', 'التقفيل اليومي'], due: ['suppliers'], supply: ['orders'], printers: ['settings', 'الإيصال والطابعات'] };
  const withTargets = (list) => list.map((a) => ({ ...a, go: (a.key.startsWith('stock-') && on('orders') ? ['orders'] : TARGETS[a.key.split('-')[0]]) || null }));

  const asUser = (who, fn) => {
    const previous = user;
    user = who;
    try {
      return fn();
    } finally {
      user = previous;
    }
  };
  const packing = require('./packing')({ db, all, get, run, log, fail, tx, money, moveStock, orderFull, currentShift, recipeOf });
  const addons = require('./addons')({ db, all, get, run, log, fail, tx, amountOf, priceFor: (p) => extras.priceFor(p, null, null), resolve: (c) => menu.resolve(c), saveRecipe: (a) => handlers.saveRecipe[1](a), deleteProduct: (a) => handlers.deleteProduct[1](a), hasSizes: (id) => sizes.hasSizes(id) });
  const sizes = require('./sizes')({ db, all, get, run, log, fail, tx, amountOf, isPack: packing.isPack, isAddon: addons.is, names: () => extras.names(), copySweet: (...a) => { extras.sweet.copy(...a); extras.milk.copy(...a); } });
  Object.assign(handlers, supply.handlers, packing.handlers);
  const extras = require('./extras')({ db, all, get, run, log, fail, stamp, localDate, currentShift, recipeOf, tx, asUser, hashPin, photos, sizes, addons, english: pays.english });
  Object.assign(handlers, pays.handlers, extras.milk.handlers);
  const menu = require('./menu')({ db, all, get, run, log, fail, tx, amountOf, names: extras.names, sizes, addons, sweetChooser: extras.sweet.chooser });
  Object.assign(handlers, sizes.handlers, addons.handlers);
  Object.assign(handlers, extras.handlers);
  const inventory = require('./inventory')({ db, all, get, run, log, fail, money, amountOf, stamp, localDate, tx, user: () => user, setCost, photos });
  Object.assign(handlers, inventory.handlers);
  const waste = require('./waste')({ db, all, get, run, log, fail, money, amountOf, stamp, localDate, tx, user: () => user, recipeOf, priceOf: (p) => extras.priceFor(p, null, null), moveStock, reverseMoves, currentShift, settings: settingsObject });
  Object.assign(handlers, waste.handlers);
  Object.assign(handlers, require('./accounts')({ all, get, run, log, fail, money, tx, db, report, assetList }).handlers);
  // هالك من الأوردر: صنف اتعمل غلط. يا إما يتعمل تاني للعميل (الحساب زي ما هو)، يا إما يتشال من الحساب
  handlers.wasteItem = ['cashier', ({ itemId, qty = 1, kind = 'خطأ', employeeId, note, remake = true }) => tx(db, () => {
    if (!String(note || '').trim()) fail('اكتب سبب الهالك');
    const item = get('SELECT * FROM order_items WHERE id=?', itemId) || fail('الصنف ده مش موجود في الأوردر — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
    openOrder(item.order_id);
    if (!item.sent) fail('الصنف لسه متبعتش للمطبخ — قلله من الأوردر عادي');
    if (item.for_item) fail('سجّل الهالك على الصنف نفسه، وإضافاته بتتحسب معاه');
    const q = Number(qty);
    if (!Number.isInteger(q) || q < 1 || q > item.qty) fail(`العدد من 1 لـ ${item.qty}`);
    const w = waste.record({ kind, ...(item.special ? { special: item } : item.pack_id ? { ingredientId: item.pack_id } : { productId: item.product_id, orderId: item.order_id, plus: addons.kids(item.id).map((k) => ({ productId: k.product_id, per: k.qty / item.qty })) }), qty: q, employeeId: kind === 'خطأ' ? employeeId : undefined, note: `أوردر ${item.order_id}${remake ? ' (اتعمل تاني)' : ' (اتشال من الحساب)'}${String(note || '').trim() ? ` — ${String(note).trim()}` : ''}` });
    const plus = addons.part(item, q);
    if (!remake) {
      addons.scale(item, item.qty - q);
      if (q === item.qty) run('DELETE FROM order_items WHERE id=?', itemId);
      else run('UPDATE order_items SET qty=qty-? WHERE id=?', q, itemId);
    }
    log('هالك من الأوردر', `أوردر ${item.order_id}: ${item.name} × ${q} (${kind === 'خطأ' ? 'غلط موظف' : 'هالك طبيعي'})${remake ? ' — اتعمل تاني' : ' — اتشال من الحساب'}`);
    return { order: orderFull(item.order_id), charge: w.charge, nth: w.nth, items: remake ? extras.withIngredients([{ ...item, qty: q, note: ['هالك — اعمله تاني', item.note].filter(Boolean).join(' · ') }, ...plus]) : [] };
  })];
  const pricing = require('./pricing')({ all, get, run, log, fail, money, extras });
  Object.assign(handlers, pricing.handlers);
  Object.assign(handlers, menu.handlers, extras.partsHandlers, extras.sweet.handlers);
  Object.assign(handlers, require('./units')({ db, all, get, run, log, fail, tx, MILK_WHERE: extras.MILK_WHERE }));
  const hr = require('./hr')({ db, all, get, run, log, fail, money, amountOf, stamp, localDate, tx, hashPin, photos, user: () => user, policy });
  Object.assign(handlers, hr.handlers);
  // مفتاح الكيو آر ميطلعش لأي حد
  handlers.settings = [['waiter', 'hr', 'chef'], () => {
    const { qrSecret, ...rest } = settingsObject();
    return rest;
  }];

  // الصلاحية: دور واحد (وكل اللي فوقه) أو قايمة أدوار. صاحب البيزنس مسموح له كل حاجة
  const allowed = (need, role) => tops.includes(role) || (role === 'owner' && need !== 'owner') || (role === 'custom' && [].concat(need).some((r) => r === 'waiter' || r === 'cashier')) || [].concat(need).some((r) => r !== 'owner' && (r === role || (ROLES.includes(r) && ROLES.indexOf(role) >= ROLES.indexOf(r))));

  // البرنامج المتصفّر بيبدأ بجرد أول المدة: قبله مفيش بيع ولا مشتريات ولا حركة مخزن
  const needsOpening = () => get("SELECT value FROM settings WHERE key='openingRequired'")?.value === '1' && !get("SELECT 1 FROM settings WHERE key='openingAt'");
  const BEFORE_OPENING = new Set(['newOrder', 'addItem', 'addSpecial', 'addEventPurchase', 'pay', 'openingCash', 'addPurchase', 'addExpense', 'addSupplierInvoice', 'applyCount', 'addWaste', 'wasteItem', 'makeBatch']);
  // أي عملية غيّرت في الداتا ومسجلتش نفسها بتتسجل باسمها هنا، فمفيش حاجة بتعدي من غير أثر
  const changes = () => get('SELECT total_changes() AS n').n;
  const plain = (args) => Object.entries(args || {}).filter(([k, v]) => ['string', 'number', 'boolean'].includes(typeof v) && v !== '' && String(v).length < 80 && !/pin|pass|photo|token|key/i.test(k)).map(([, v]) => v).slice(0, 6).join('، ');
  function tracked(name, fn, args) {
    const before = changes(); const count = logged;
    const result = fn(args);
    if (logged === count && !QUIET.has(name) && changes() !== before) log(labelOf(name), plain(args));
    return result;
  }
  const denied = (name, message) => { log('محاولة مرفوضة', `${labelOf(name)} — مش من صلاحياته`); fail(message); };
  const closedText = (feature) => `"${perms.label(feature)}" مقفولة من السيستم — الأدمن يقدر يفتحها من الصلاحيات`;
  function call(name, args = {}) {
    const entry = Object.hasOwn(handlers, name) ? handlers[name] : fail('العملية دي مش موجودة في النسخة دي من البرنامج — اقفل البرنامج وافتحه تاني، ولو على موبايل حدّث الصفحة');
    if (BEFORE_OPENING.has(name) && needsOpening()) fail('البرنامج لسه مفتحش: لازم جرد أول المدة الأول (المحاسب)');
    const [role, fn] = entry;
    // لو الحساب اتوقف أو صلاحيته اتغيرت، الجلسة تقف
    if (user && !get('SELECT 1 FROM users WHERE name=? AND role=? AND active=1', user.name, user.role)) user = null;
    if (role !== 'public' && !user) fail('سجّل الدخول الأول');
    const feature = perms.FEATURE_OF[name];
    if (feature) {
      // الشيف بيعمل شغل الوصفات بصلاحيته هو، من غير باقي شاشة الوصفات والأسعار
      if (perms.CHEF.has(name) && on('chef')) return tracked(name, fn, args);
      if (!perms.isOpen(feature) && !perms.SHARED.has(name)) fail(closedText(feature));
      if (!can(feature)) denied(name, `مش مسموح لك بـ "${perms.label(feature)}" — الأدمن يقدر يفتحها من الصلاحيات`);
      return tracked(name, fn, args);
    }
    if (role !== 'public' && !allowed(role, user.role)) {
      const min = [].concat(role)[0];
      denied(name, min === 'owner' ? 'العملية دي للأدمن بس' : min === 'accountant' ? 'العملية دي للمحاسب بس' : min === 'manager' ? 'العملية دي للمدير بس' : min === 'hr' ? 'العملية دي لشؤون العاملين' : 'العملية دي من الكاشير');
    }
    return tracked(name, fn, args);
  }

  // كل تابلت ليه دخوله المستقل. العمليات متزامنة فتبديل المستخدم آمن
  function createSession(where = 'موبايل / تابلت') {
    let mine = null;
    const active = () => !!mine && !!get('SELECT 1 FROM users WHERE name=? AND role=? AND active=1', mine.name, mine.role);
    return {
      active,
      can: (feature) => active() && perms.featuresOf(mine).includes(feature),
      log(action, details) {
        const desktop = user;
        const at = device;
        user = mine;
        device = where;
        try { log(action, details); } finally { user = desktop; device = at; }
      },
      call(name, args) {
        const desktop = user;
        const at = device;
        user = mine;
        device = where;
        try {
          return call(name, args);
        } finally {
          mine = user;
          user = desktop;
          device = at;
        }
      },
    };
  }

  handlers.permissions = ['owner', () => ({ ...perms.read(), features: perms.FEATURES.map(({ id, label }) => ({ id, label, core: perms.CORE.includes(id) })), groups: perms.GROUPS, needs: perms.NEEDS, roles_labels: perms.ROLE_LABELS, owner_role: !!admin,
    users: all('SELECT id, name, role FROM users WHERE active=1 ORDER BY name').map((u) => ({ ...u, top: top(u) })), custom: perms.read().users })];
  // حساب جديد بأي اسم وصلاحياته من نفس الشاشة، أو تعديل صلاحيات وباسورد حساب موجود
  handlers.saveAccess = ['owner', ({ name, pin, features, fresh }) => tx(db, () => {
    const clean = String(name || '').trim();
    if (!clean) fail('اكتب اسم الحساب');
    if (clean.length > 40) fail('اسم الحساب طويل — 40 حرف بالكتير');
    const was = get('SELECT * FROM users WHERE name=? AND active=1', clean);
    if (fresh && was) fail('فيه حساب بنفس الاسم ده — اختار اسم تاني');
    if (!fresh && !was) fail('الحساب ده مش موجود أو موقوف — حدّث الصفحة');
    if (top(was)) fail('الأدمن ليه كل الصلاحيات دايماً');
    const list = perms.complete(features);
    if (!list.some((f) => f !== 'remote')) fail('اختار صلاحية واحدة على الأقل يشتغل بيها');
    if (fresh || pin) addUser({ name: clean, pin, role: was?.role || 'custom' });
    perms.save({ users: { ...perms.read().users, [clean]: list } });
    log(fresh ? 'حساب جديد' : 'تعديل صلاحيات حساب', `${clean}: ${list.map((f) => perms.label(f)).join('، ')}${!fresh && pin ? ' — واتغير الباسورد' : ''}`);
    return clean;
  })];
  handlers.savePermissions = ['owner', (values) => tx(db, () => {
    const was = perms.read();
    if ((values.closed || []).includes('discount') && !was.closed.includes('discount') && get("SELECT 1 FROM orders WHERE status='hosp'")) fail('في ضيافة معلقة مستنية قرار — وافق عليها أو ارفضها قبل ما تقفل الخصم والضيافة');
    const now = perms.save(values);
    const names = (list) => list.map((f) => perms.label(f)).join('، ');
    const shut = now.closed.filter((f) => !was.closed.includes(f));
    const opened = was.closed.filter((f) => !now.closed.includes(f));
    const hid = now.hidden.filter((h) => !was.hidden.includes(h));
    const shown = was.hidden.filter((h) => !now.hidden.includes(h));
    const pages = (list) => list.map((h) => h.split('/')[1]).join('، ');
    log('تعديل الصلاحيات', [shut.length && `قفل: ${names(shut)}`, opened.length && `فتح: ${names(opened)}`, hid.length && `إخفاء صفحات: ${pages(hid)}`, shown.length && `إظهار صفحات: ${pages(shown)}`].filter(Boolean).join(' — '));
  })];

  // العميل أو الموظف من موبايله: من غير دخول، وبرضه بيتسجل
  function guestOrder(a) {
    if (needsOpening()) fail('الطلب من الموبايل هيشتغل بعد ما الكافيه يفتح');
    const { held } = guestMenu(a);
    if (held) fail(`آسفين، ترابيزة ${Number(a.table)} محجوزة دلوقتي. ${held.free.length ? `الترابيزات المتاحة: ${held.free.join('، ')}` : 'مفيش ترابيزات فاضية دلوقتي، اسأل الويتر'}`);
    return extras.public.guestOrder(a);
  }
  // بموافقة الكاشير: نفس الشروط، بس بيستنى الكاشير
  function guestRequest(a) {
    if (needsOpening()) fail('الطلب من الموبايل هيشتغل بعد ما الكافيه يفتح');
    const { held } = guestMenu(a);
    if (held) fail(`آسفين، ترابيزة ${Number(a.table)} محجوزة دلوقتي. ${held.free.length ? `الترابيزات المتاحة: ${held.free.join('، ')}` : 'مفيش ترابيزات فاضية دلوقتي، اسأل الويتر'}`);
    if (!perms.isOpen('guest_orders')) fail('الطلب من الموبايل مقفول دلوقتي — اطلب من الويتر');
    return extras.public.guestRequest(a);
  }
  const reviews = require('./reviews')({ db, all, get, run, log, fail, tx, stamp, sign: extras.sign, isOpen: perms.isOpen, names: extras.names });
  Object.assign(handlers, reviews.handlers);
  const withTable = (fn) => (a) => { extras.checkTable(a.table, a.key); return fn(a); };
  // التيك أواي بيتقيّم بعد الموافقة، والترابيزة لما تطلب الحساب
  const guestStatus = (a) => { const r = extras.public.guestStatus(a); return r.order ? { ...r, review: reviews.ticket(r.order) } : r; };
  // آخر طلب وصل من موبايل عميل (واي فاي أو باقة): الكاشير بيرن لما الرقم يزيد
  const lastGuest = { n: 0, table: 0, waiting: false };
  const rang = (fn, waiting) => (a) => { const r = fn(a); lastGuest.n += 1; lastGuest.table = Number(a.table); lastGuest.waiting = waiting; return r; };
  handlers.guestPing = ['cashier', () => ({ ...lastGuest, pending: extras.pending().length, ring: get("SELECT value FROM settings WHERE key='guestRing'")?.value || '1' })];
  // نداء الويتر من الترابيزة: بيفضل ظاهر عند الويترات والكاشير لحد ما حد يرد عليه (أو 20 دقيقة)
  const waiterCalls = new Map(); // رقم الترابيزة → النداء، و«رقم-حساب» → طلب الحساب
  let callCount = 0;
  const liveCalls = () => {
    for (const [id, c] of waiterCalls) if (Date.now() - c.ms > 20 * 60000) waiterCalls.delete(id);
    return [...waiterCalls.values()];
  };
  function callWaiter(a) {
    extras.checkTable(a.table, a.key);
    if (!a.table) fail('اسأل الكاشير');
    return ring(a.table, false);
  }
  const callId = (table, bill) => (bill ? `${table}-حساب` : table);
  function ring(table, bill) {
    liveCalls();
    const now = waiterCalls.get(callId(table, bill));
    // نفس الترابيزة بتنادي تاني: بيرن من جديد بعد دقيقة، من غير ما يتكرر في القايمة
    if (now && Date.now() - now.rangAt < 60000) return { waiting: true };
    callCount += 1;
    waiterCalls.set(callId(table, bill), { table, bill, ms: now?.ms ?? Date.now(), rangAt: Date.now(), n: callCount });
    return { waiting: true };
  }
  // العميل طلب الحساب: الكاشير والويتر بيوصلهم، والعميل بتفتح له صفحة التقييم
  function askBill(a) {
    extras.checkTable(a.table, a.key);
    const order = a.table ? extras.openTable(a.table) : null;
    if (!order) fail('لسه مفيش حساب على الترابيزة دي');
    ring(a.table, true);
    return { waiting: true, review: reviews.ticket(order.id) };
  }
  const waiterStatus = (a) => { extras.checkTable(a.table, a.key); return { waiting: liveCalls().some((c) => c.table === a.table && !c.bill) }; };
  handlers.waiterCalls = ['waiter', () => ({ last: callCount, ring: get("SELECT value FROM settings WHERE key='waiterRing'")?.value !== '0', calls: liveCalls().map((c) => ({ table: c.table, minutes: Math.floor((Date.now() - c.ms) / 60000), ...(c.bill && { bill: true }) })) })];
  handlers.answerWaiter = ['waiter', ({ table, bill }) => {
    const c = liveCalls().find((x) => x.table === Number(table) && x.bill === !!bill);
    if (!c) return false; // حد تاني رد قبله
    waiterCalls.delete(callId(c.table, c.bill));
    log(c.bill ? 'رد على طلب الحساب' : 'رد على نداء ترابيزة', `ترابيزة ${c.table} — بعد ${Math.floor((Date.now() - c.ms) / 60000)} دقيقة`);
    return true;
  }];
  handlers.guestRequests = ['cashier', () => extras.pending()];
  // أي رد على الترابيزة بيشيل نداها من عند الكل: موافقة أو رفض طلبها، أو أي شغل على أوردرها
  const answered = (table, billToo) => { waiterCalls.delete(Number(table)); if (billToo) waiterCalls.delete(callId(Number(table), true)); };
  handlers.decideGuest = ['cashier', (a) => { const table = get('SELECT table_no FROM guest_requests WHERE id=?', Number(a.id))?.table_no; const out = extras.decideGuest(a, user.name, guestOrder); answered(table); return out; }];
  const BILL_DONE = new Set(['markBilled', 'pay', 'closeEmptyOrder', 'cancelOrder']); // طلب الحساب بيختفي لما الحساب يتطبع أو يتدفع
  for (const name of ['addItem', 'addSpecial', 'addPacking', 'sendKitchen', 'markBilled', 'pay', 'closeEmptyOrder', 'cancelOrder']) {
    const [need, fn] = handlers[name];
    handlers[name] = [need, (a) => { const out = fn(a); const table = get('SELECT table_no FROM orders WHERE id=?', Number(a.orderId))?.table_no; if (table) answered(table, BILL_DONE.has(name)); return out; }];
  }
  const guestApproval = () => get("SELECT value FROM settings WHERE key='guestApproval'")?.value !== '0';
  // الترابيزة المحجوزة: اعتذار والترابيزات المتاحة بدل المنيو، من غير اسم صاحب الحجز
  function guestMenu(a) {
    const menu = extras.public.guestMenu(a);
    const held = events.heldFor(menu.table);
    return held ? { table: menu.table, held } : { ...menu, bill: true };
  }
  function fromPhone(name, fn, args) {
    const at = device;
    device = 'موبايل (من غير دخول)';
    try {
      const before = changes(); const count = logged;
      const result = fn(args);
      if (logged === count && changes() !== before && name !== 'guestMenu') log(labelOf(name), [result?.action, result?.name].filter(Boolean).join(' — '));
      return result;
    } finally { device = at; }
  }

  const usersWith = (feature) => all('SELECT name, role FROM users WHERE active=1').filter((u) => perms.featuresOf(u).includes(feature)).map((u) => u.name);

  return { call, log, flag, createSession, guestApproval, usersWith, currentUser: () => user, can: on, has: (name) => Object.hasOwn(handlers, name),
    public: Object.fromEntries(Object.entries({ ...extras.public, guestMenu, guestOrder: rang(guestOrder, false), guestRequest: rang(guestRequest, true), callWaiter, waiterStatus, guestStatus, askBill, reviewForm: withTable(reviews.public.reviewForm), sendReview: withTable(reviews.public.sendReview), ...hr.public, punch: (a) => { if (!perms.isOpen('attendance')) fail('تسجيل الحضور مقفول من السيستم — اسأل صاحب الكافيه'); return extras.public.punch(a); }, uploadSlot }).map(([name, fn]) => [name, (args) => fromPhone(name, fn, args)])), withIngredients: extras.withIngredients };
}

module.exports = { createApi, localDate };
