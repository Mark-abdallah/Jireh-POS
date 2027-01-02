const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, role TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, category TEXT NOT NULL DEFAULT 'أخرى', price REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS ingredients (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, unit TEXT, unit_cost REAL NOT NULL DEFAULT 0, stock REAL NOT NULL DEFAULT 0, reorder_level REAL NOT NULL DEFAULT 0, sweetener_dose REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS recipes (product_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL);
CREATE TABLE IF NOT EXISTS shifts (id INTEGER PRIMARY KEY, business_date TEXT NOT NULL, opened_at TEXT NOT NULL, opened_by TEXT, opening_cash REAL NOT NULL DEFAULT 0, closed_at TEXT, closed_by TEXT, expected_cash REAL, actual_cash REAL, expected_electronic REAL, actual_electronic REAL, note TEXT);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, type TEXT NOT NULL, table_no INTEGER, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, created_by TEXT, shift_id INTEGER, paid_at TEXT, subtotal REAL DEFAULT 0, discount REAL DEFAULT 0, hospitality REAL DEFAULT 0, total REAL DEFAULT 0, cost REAL DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS order_items (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, product_id INTEGER NOT NULL, name TEXT NOT NULL, price REAL NOT NULL, qty INTEGER NOT NULL, milk_id INTEGER, sweetener_id INTEGER, options TEXT, note TEXT, sent INTEGER NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS stock_moves (id INTEGER PRIMARY KEY, order_id INTEGER, purchase_id INTEGER, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, method TEXT NOT NULL, amount REAL NOT NULL);
CREATE TABLE IF NOT EXISTS expense_types (name TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'متغير');
CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY, category TEXT NOT NULL, kind TEXT, amount REAL NOT NULL, method TEXT NOT NULL, supplier TEXT, note TEXT, is_purchase INTEGER NOT NULL DEFAULT 0, ingredient_id INTEGER, qty REAL, shift_id INTEGER, at TEXT NOT NULL, by TEXT, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS assets (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT, bought_on TEXT NOT NULL, cost REAL NOT NULL, life_years REAL NOT NULL, note TEXT);
CREATE TABLE IF NOT EXISTS preps (ingredient_id INTEGER PRIMARY KEY, yield_qty REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS prep_items (prep_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL);
CREATE TABLE IF NOT EXISTS batches (id INTEGER PRIMARY KEY, prep_id INTEGER NOT NULL, count REAL NOT NULL, produced REAL NOT NULL, cost REAL NOT NULL, at TEXT NOT NULL, by TEXT);
CREATE TABLE IF NOT EXISTS employees (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, job TEXT, phone TEXT, base_salary REAL NOT NULL DEFAULT 0, hired_on TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS adjustments (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL, month TEXT NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL, note TEXT, at TEXT NOT NULL, by TEXT NOT NULL, expense_id INTEGER, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS salaries (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL, month TEXT NOT NULL, base REAL NOT NULL, bonus REAL NOT NULL, deductions REAL NOT NULL, advance REAL NOT NULL, net REAL NOT NULL, note TEXT, expense_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rents (id INTEGER PRIMARY KEY, title TEXT NOT NULL, landlord TEXT, month TEXT NOT NULL, amount REAL NOT NULL, note TEXT, expense_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS suppliers (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, phone TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS supplier_txns (id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL, item TEXT NOT NULL, qty REAL, total REAL NOT NULL, paid REAL NOT NULL, method TEXT, expense_id INTEGER, note TEXT, at TEXT NOT NULL, by TEXT, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS menu_sections (name TEXT PRIMARY KEY, name_en TEXT NOT NULL DEFAULT '', sort INTEGER);
CREATE TABLE IF NOT EXISTS sweet_levels (id INTEGER PRIMARY KEY, name TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '', ratio REAL NOT NULL DEFAULT 1, base INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS product_sweets (product_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, level_id INTEGER NOT NULL, qty REAL NOT NULL, PRIMARY KEY (product_id, ingredient_id, level_id));
CREATE TABLE IF NOT EXISTS product_milks (product_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL, PRIMARY KEY (product_id, ingredient_id));
CREATE TABLE IF NOT EXISTS sweet_hidden (kind TEXT NOT NULL, ingredient_id INTEGER NOT NULL, PRIMARY KEY (kind, ingredient_id));
CREATE TABLE IF NOT EXISTS sweet_level_qty (level_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL, PRIMARY KEY (level_id, ingredient_id));
CREATE TABLE IF NOT EXISTS product_packs (product_id INTEGER NOT NULL, place TEXT NOT NULL, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL DEFAULT 1, once INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (product_id, place, ingredient_id));
CREATE TABLE IF NOT EXISTS pack_groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL, cups INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS pack_group_items (group_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL DEFAULT 1, once INTEGER NOT NULL DEFAULT 0, dine INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (group_id, ingredient_id));
CREATE TABLE IF NOT EXISTS addons (product_id INTEGER PRIMARY KEY, kitchen INTEGER NOT NULL DEFAULT 1, stopped INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS addon_targets (addon_id INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, PRIMARY KEY (addon_id, kind, ref));
CREATE TABLE IF NOT EXISTS waiters (name TEXT PRIMARY KEY, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS attendance (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL, day TEXT NOT NULL, shift TEXT NOT NULL, from_time TEXT NOT NULL, to_time TEXT NOT NULL, in_at TEXT NOT NULL, in_ms INTEGER NOT NULL, in_photo TEXT, out_at TEXT, out_ms INTEGER, out_photo TEXT);
CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, user TEXT, action TEXT NOT NULL, details TEXT);
CREATE TABLE IF NOT EXISTS purchases (id INTEGER PRIMARY KEY, supplier_id INTEGER, supplier_name TEXT NOT NULL, total REAL NOT NULL, paid REAL NOT NULL, payments TEXT, due_on TEXT, note TEXT, shift_id INTEGER NOT NULL, at TEXT NOT NULL, by TEXT, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS purchase_lines (id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL, ingredient_id INTEGER, item TEXT NOT NULL, unit TEXT, qty REAL, total REAL NOT NULL, unusual INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS price_history (id INTEGER PRIMARY KEY, ingredient_id INTEGER NOT NULL, price REAL NOT NULL, prev_price REAL, at TEXT NOT NULL, by TEXT, source TEXT NOT NULL, ref INTEGER, note TEXT);
CREATE TABLE IF NOT EXISTS stock_counts (id INTEGER PRIMARY KEY, at TEXT NOT NULL, by TEXT, ingredient_id INTEGER NOT NULL, system_qty REAL NOT NULL, actual_qty REAL NOT NULL, unit_cost REAL NOT NULL);
CREATE TABLE IF NOT EXISTS owner_draws (id INTEGER PRIMARY KEY, shift_id INTEGER NOT NULL, kind TEXT NOT NULL, amount REAL NOT NULL, details TEXT NOT NULL, note TEXT, at TEXT NOT NULL, by TEXT, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS transfers (id INTEGER PRIMARY KEY, shift_id INTEGER NOT NULL, method TEXT NOT NULL, to_method TEXT NOT NULL, amount REAL NOT NULL, reason TEXT NOT NULL, taken_by TEXT NOT NULL, at TEXT NOT NULL, by TEXT, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS box_counts (id INTEGER PRIMARY KEY, method TEXT NOT NULL, amount REAL NOT NULL, diff REAL NOT NULL, note TEXT, at TEXT NOT NULL, by TEXT);
CREATE TABLE IF NOT EXISTS waste (id INTEGER PRIMARY KEY, at TEXT NOT NULL, shift_id INTEGER, kind TEXT NOT NULL, product_id INTEGER, ingredient_id INTEGER, item TEXT NOT NULL, qty REAL NOT NULL, unit TEXT, cost REAL NOT NULL DEFAULT 0, employee_id INTEGER, employee_name TEXT, nth INTEGER NOT NULL DEFAULT 0, pct REAL NOT NULL DEFAULT 0, charge REAL NOT NULL DEFAULT 0, adjustment_id INTEGER, note TEXT, by TEXT, lot_id INTEGER, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS expiry_lots (id INTEGER PRIMARY KEY, ingredient_id INTEGER NOT NULL, qty REAL NOT NULL, expires_on TEXT NOT NULL, note TEXT, at TEXT NOT NULL, by TEXT, status TEXT NOT NULL DEFAULT 'active', waste_id INTEGER);
CREATE TABLE IF NOT EXISTS payout_requests (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL, month TEXT NOT NULL, amount REAL NOT NULL, available REAL NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'pending', requested_by TEXT NOT NULL, requested_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT, decision_note TEXT, adjustment_id INTEGER);
CREATE TABLE IF NOT EXISTS guest_requests (id INTEGER PRIMARY KEY, table_no INTEGER NOT NULL, items TEXT NOT NULL, total REAL NOT NULL, lang TEXT, ms INTEGER NOT NULL, at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', reason TEXT, decided_by TEXT, decided_at TEXT, order_id INTEGER);
CREATE TABLE IF NOT EXISTS review_topics (id INTEGER PRIMARY KEY, name TEXT NOT NULL, name_en TEXT, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
INSERT INTO review_topics (name, name_en, sort) SELECT * FROM (VALUES ('الموظفين', 'Staff', 0), ('وقت تحضير الأوردر', 'Order time', 1), ('المكان', 'The place', 2), ('النظافة', 'Cleanliness', 3)) WHERE NOT EXISTS (SELECT 1 FROM review_topics);
CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, table_no INTEGER, waiter TEXT, comment TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS review_scores (review_id INTEGER NOT NULL, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, name TEXT NOT NULL, score INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS review_scores_review ON review_scores (review_id);
CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, note TEXT, at TEXT, by TEXT);
CREATE TABLE IF NOT EXISTS customer_payments (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL, amount REAL NOT NULL, method TEXT NOT NULL, shift_id INTEGER NOT NULL, at TEXT NOT NULL, by TEXT, photo TEXT, note TEXT, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS event_deposits (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL, amount REAL NOT NULL, method TEXT NOT NULL, shift_id INTEGER NOT NULL, at TEXT NOT NULL, by TEXT, photo TEXT, note TEXT, voided INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, customer TEXT NOT NULL, phone TEXT, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, hours REAL NOT NULL, tables TEXT NOT NULL, guests INTEGER NOT NULL, cake INTEGER NOT NULL DEFAULT 0, food INTEGER NOT NULL DEFAULT 0, breakdown TEXT, quoted REAL NOT NULL DEFAULT 0, fee REAL NOT NULL DEFAULT 0, min_person REAL NOT NULL DEFAULT 0, note TEXT, status TEXT NOT NULL DEFAULT 'active', cancel_reason TEXT, at TEXT NOT NULL, by TEXT);
CREATE TABLE IF NOT EXISTS supply_orders (id INTEGER PRIMARY KEY, supplier_id INTEGER, at TEXT NOT NULL, by TEXT, cancelled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS supply_lines (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, ingredient_id INTEGER NOT NULL, item TEXT NOT NULL, unit TEXT, qty REAL NOT NULL, received TEXT);
CREATE INDEX IF NOT EXISTS audit_at ON audit_log (at);
CREATE TABLE IF NOT EXISTS leaves (id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL, type TEXT NOT NULL, from_day TEXT NOT NULL, to_day TEXT NOT NULL, days INTEGER NOT NULL, reason TEXT, attachment TEXT, status TEXT NOT NULL DEFAULT 'pending', requested_at TEXT NOT NULL, requested_by TEXT, decided_by TEXT, decided_at TEXT, decision_note TEXT);
`;

// فهارس: من غيرها كل تقرير كان بيقرا الجداول كلها لكل أوردر، فالبرنامج كان بيقف ثواني لما البيع يكتر
const INDEXES = {
  order_items: ['order_id', 'product_id'], payments: ['order_id'], orders: ['shift_id, status', 'paid_at', 'created_at', 'event_id', 'staff_id', 'customer_id'], customer_payments: ['customer_id', 'shift_id'],
  stock_moves: ['order_id', 'ingredient_id, at', 'at'],
  expenses: ['shift_id', 'at', 'purchase_ref'], purchases: ['shift_id', 'at', 'supplier_id'], purchase_lines: ['purchase_id', 'ingredient_id'], supplier_txns: ['supplier_id', 'purchase_id', 'expense_id'],
  recipes: ['product_id', 'ingredient_id'], prep_items: ['prep_id'], batches: ['prep_id', 'at'], products: ['size_of'],
  waste: ['shift_id', 'at', 'employee_id'], adjustments: ['employee_id, month', 'expense_id'], attendance: ['employee_id, day', 'day'], leaves: ['employee_id'], salaries: ['employee_id, month', 'expense_id'], rents: ['expense_id'],
  price_history: ['ingredient_id'], stock_counts: ['at', 'ingredient_id'], expiry_lots: ['ingredient_id'], owner_draws: ['shift_id'], transfers: ['shift_id'], guest_requests: ['status', 'ms', 'order_id'], reviews: ['order_id', 'at'],
  event_deposits: ['event_id', 'shift_id'], events: ['starts_at'], shifts: ['business_date', 'closed_at'], supply_lines: ['order_id', 'ingredient_id'],
};
// اللي مفتوح والمستني عدد صغير وسط كل الأوردرات والسجل، فليه فهرس لوحده
const WAITING = ["orders_open ON orders (table_no) WHERE status='open'", "orders_hosp ON orders (hosp_status) WHERE status='hosp'", 'audit_unreviewed ON audit_log (action, user, reviewed_at) WHERE reviewed_at IS NULL',
  ...['purchase_id', 'invoice_id', 'batch_id', 'waste_id'].map((c) => `stock_moves_${c} ON stock_moves (${c}) WHERE ${c} IS NOT NULL`)];

const DEFAULT_EXPENSES = [
  ['إيجار', 'ثابت'], ['مرتبات', 'ثابت'], ['سلف', 'ثابت'], ['كهرباء', 'متغير'], ['مياه', 'متغير'], ['غاز', 'متغير'],
  ['إنترنت وتليفون', 'ثابت'], ['يوميات عمال', 'متغير'], ['صيانة', 'متغير'], ['نظافة ومنظفات', 'متغير'],
  ['مناديل وتغليف', 'متغير'], ['أخرى', 'متغير'],
];

// خامات التغليف الناقصة بتتضاف مرة واحدة للكافيه اللي عنده خامات، ولو اتمسحت مبترجعش
// بتتنادى مع فتح الداتا ومع استيراد المنيو، علشان الجهاز الجديد يبقى عنده التغليف من أول تشغيل
function readyPacking(db) {
  const packs = Number(db.prepare("SELECT value FROM settings WHERE key='packingReady'").get()?.value) || 0;
  if (packs < 2 && db.prepare('SELECT 1 FROM ingredients LIMIT 1').get()) {
    for (const name of [...(packs ? [] : ['طبق تغليف', 'كفر']), 'كب هولدر', 'كيس تغليف']) db.prepare("INSERT OR IGNORE INTO ingredients (name, unit) VALUES (?,'قطعة')").run(name);
    // تغليف التيك أواي التلقائي: كل كوباية = كب هولدر، والأوردر كله كيس واحد، وكل حلويات = طبق وكفر وكيس. الصالة بطبق وكوباية داخلية، والكفر بس اللي بيتصرف فيها
    if (!db.prepare('SELECT 1 FROM pack_groups LIMIT 1').get()) {
      const group = (name, cups, items) => {
        const id = Number(db.prepare('INSERT INTO pack_groups (name, cups) VALUES (?,?)').run(name, cups).lastInsertRowid);
        for (const item of items) db.prepare('INSERT INTO pack_group_items (group_id, ingredient_id, qty, once, dine) SELECT ?, id, 1, ?, ? FROM ingredients WHERE name=?').run(id, cups && item === 'كيس تغليف' ? 1 : 0, item === 'كفر' ? 1 : 0, item);
        return id;
      };
      group('المشروبات', 1, ['كب هولدر', 'كيس تغليف']);
      const sweets = group('الحلويات', 0, ['طبق تغليف', 'كفر', 'كيس تغليف']);
      for (const word of ['حلو', 'سينابون', 'وافل', 'كيك', 'دونات', 'كرواسون']) db.prepare('UPDATE products SET pack_group=? WHERE category LIKE ?').run(sweets, `%${word}%`);
    }
    db.exec("INSERT INTO settings VALUES ('packingReady','2') ON CONFLICT(key) DO UPDATE SET value='2'");
  }
}

function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
  db.exec(SCHEMA);
  // ترقية قاعدة بيانات النسخة القديمة
  if (!db.prepare('PRAGMA table_info(expenses)').all().some((c) => c.name === 'from_drawer')) {
    db.exec('ALTER TABLE expenses ADD COLUMN from_drawer INTEGER NOT NULL DEFAULT 1');
  }
  for (const [table, column] of [['orders', 'waiter'], ['orders', 'guest'], ['orders', 'billed'], ['products', 'name_en'], ['supplier_txns', 'due_on'], ['orders', 'pay_method'], ['employees', 'pin_salt'], ['employees', 'pin_hash'], ['orders', 'paid_by'], ['shifts', 'cash_count']]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
  }
  // فواتير المشتريات والهيكل ومواعيد الموظفين
  for (const [table, column, type] of [['review_scores', 'note', 'TEXT'], ['products', 'size_of', 'INTEGER'], ['products', 'size_name', 'TEXT'], ['products', 'size_name_en', 'TEXT'], ['products', 'size_title', 'TEXT'], ['products', 'size_title_en', 'TEXT'], ['products', 'size_sort', 'INTEGER'], ['order_items', 'for_item', 'INTEGER'], ['products', 'sort', 'INTEGER'], ['products', 'pack_group', 'INTEGER'], ['products', 'pack_own', 'INTEGER NOT NULL DEFAULT 0'], ['ingredients', 'packing', 'INTEGER'], ['ingredients', 'gone', 'INTEGER NOT NULL DEFAULT 0'], ['ingredients', 'milk_extra', 'REAL'], ['products', 'milk_choice', 'INTEGER NOT NULL DEFAULT 1'], ['products', 'sweet_kind', 'TEXT'], ['sweet_levels', 'kind', "TEXT NOT NULL DEFAULT ''"], ['ingredients', 'milk', 'INTEGER'], ['order_items', 'pack_id', 'INTEGER'], ['order_items', 'packed', 'INTEGER NOT NULL DEFAULT 0'], ['ingredients', 'guest_show', 'INTEGER'], ['order_items', 'sweet_level', 'INTEGER'], ['ingredients', 'guest_name', 'TEXT'], ['ingredients', 'guest_name_en', 'TEXT'], ['products', 'sweet_choice', 'INTEGER NOT NULL DEFAULT 1'], ['events', 'decor', 'TEXT'], ['events', 'decor_price', 'REAL NOT NULL DEFAULT 0'], ['events', 'decor_cost', 'REAL NOT NULL DEFAULT 0'], ['events', 'span', 'TEXT'], ['events', 'kept', 'REAL NOT NULL DEFAULT 0'], ['events', 'kept_shift', 'INTEGER'], ['events', 'cancelled_at', 'TEXT'],
    ['orders', 'cancel_log', 'INTEGER'], ['orders', 'cancel_total', 'REAL'], ['orders', 'customer_id', 'INTEGER'], ['orders', 'credit', 'REAL NOT NULL DEFAULT 0'],
    ['orders', 'deposit', 'REAL NOT NULL DEFAULT 0'], ['purchases', 'event_id', 'INTEGER'], ['order_items', 'special', 'INTEGER NOT NULL DEFAULT 0'], ['order_items', 'supply_cost', 'REAL NOT NULL DEFAULT 0'],
    ['expenses', 'purchase_ref', 'INTEGER'], ['supplier_txns', 'purchase_id', 'INTEGER'], ['supplier_txns', 'opening', 'INTEGER NOT NULL DEFAULT 0'], ['ingredients', 'min_order', 'REAL NOT NULL DEFAULT 0'], ['ingredients', 'supplier_id', 'INTEGER'], ['suppliers', 'order_day', 'INTEGER'], ['stock_moves', 'invoice_id', 'INTEGER'], ['stock_moves', 'batch_id', 'INTEGER'], ['stock_moves', 'waste_id', 'INTEGER'], ['waste', 'sale', 'REAL NOT NULL DEFAULT 0'], ['orders', 'service', 'REAL NOT NULL DEFAULT 0'], ['purchases', 'discount', 'REAL NOT NULL DEFAULT 0'], ['purchases', 'photo', 'TEXT'], ['expenses', 'photo', 'TEXT'], ['payments', 'photo', 'TEXT'],
    ['purchase_lines', 'prev_cost', 'REAL'], ['purchase_lines', 'unit_price', 'REAL'], ['purchase_lines', 'changed', 'INTEGER NOT NULL DEFAULT 0'], ['purchase_lines', 'review', 'TEXT'], ['purchase_lines', 'reviewed_by', 'TEXT'], ['purchase_lines', 'reviewed_at', 'TEXT'], ['purchase_lines', 'review_note', 'TEXT'],
    ['audit_log', 'reviewed_by', 'TEXT'], ['audit_log', 'reviewed_at', 'TEXT'], ['users', 'pw_changed_at', 'TEXT'], ['users', 'pw_changed_by', 'TEXT'], ['users', 'pw_strength', 'TEXT'], ['users', 'last_login', 'TEXT'], ['orders', 'hosp_status', 'TEXT'], ['orders', 'hosp_by', 'TEXT'], ['orders', 'hosp_reason', 'TEXT'], ['orders', 'tax', 'REAL NOT NULL DEFAULT 0'],
    ['employees', 'manager_id', 'INTEGER'], ['employees', 'meal_allowance', 'REAL NOT NULL DEFAULT 0'], ['orders', 'staff_id', 'INTEGER'], ['employees', 'work_from', "TEXT NOT NULL DEFAULT '09:00'"], ['employees', 'work_to', "TEXT NOT NULL DEFAULT '17:00'"], ['assets', 'salvage', 'REAL NOT NULL DEFAULT 0'], ['assets', 'disposed_on', 'TEXT'], ['assets', 'disposed_value', 'REAL'], ['orders', 'discount_reason', 'TEXT'], ['orders', 'discount_pct', 'REAL'], ['orders', 'event_id', 'INTEGER'], ['orders', 'billed_total', 'REAL'], ['orders', 'lang', 'TEXT'], ['orders', 'event_main', 'INTEGER NOT NULL DEFAULT 0'], ['orders', 'event_fee', 'REAL NOT NULL DEFAULT 0'], ['audit_log', 'role', 'TEXT'], ['audit_log', 'device', 'TEXT'], ['users', 'employee_id', 'INTEGER'], ['shifts', 'charge_id', 'INTEGER']]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  for (const [table, lists] of Object.entries(INDEXES)) for (const columns of lists) db.exec(`CREATE INDEX IF NOT EXISTS ${table}_by_${columns.replace(/\W+/g, '_')} ON ${table} (${columns})`);
  for (const index of WAITING) db.exec(`CREATE INDEX IF NOT EXISTS ${index}`);
  if (!db.prepare("SELECT 1 FROM users WHERE role IN ('accountant','owner','programmer')").get()) {
    db.exec("UPDATE users SET role='accountant' WHERE id=(SELECT MIN(id) FROM users WHERE role='manager' AND active=1)");
  }
  // درجات التحلية الجاهزة: الأساسية هي كمية «مظبوط»، والباقي نسبة منها لحد ما صاحب الكافيه يكتب كمياته
  if (!db.prepare('SELECT 1 FROM sweet_levels LIMIT 1').get()) {
    const level = db.prepare('INSERT INTO sweet_levels (name, name_en, ratio, base, sort) VALUES (?,?,?,?,?)');
    for (const row of [['سادة', 'No sugar', 0, 0, 1], ['مظبوط', 'Medium', 1, 1, 2], ['زيادة', 'Sweet', 1.5, 0, 3], ['فوق الزيادة', 'Extra sweet', 2, 0, 4]]) level.run(...row);
  }
  // درجات القهوة التركي لوحدها. الدرجة اللي ليها نفس الاسم في العادي بتبدأ بنفس كمياته، فمفيش كمية بتتغير مع التحديث
  if (!db.prepare("SELECT 1 FROM sweet_levels WHERE kind='turkish'").get()) {
    for (const [name, en, ratio, base, sort] of [['سادة', 'No sugar', 0, 0, 1], ['ع الريحة', 'A hint of sugar', 0.5, 0, 2], ['مانو', 'Mano', 0.75, 0, 3], ['مظبوط', 'Medium', 1, 2, 4], ['زيادة', 'Sweet', 1.5, 0, 5]]) {
      const same = db.prepare("SELECT id, ratio, base FROM sweet_levels WHERE kind='' AND name=?").get(name);
      const id = Number(db.prepare("INSERT INTO sweet_levels (name, name_en, ratio, base, sort, kind) VALUES (?,?,?,?,?,'turkish')").run(name, en, same && !same.base ? same.ratio : ratio, base, sort).lastInsertRowid);
      if (same) db.prepare('INSERT INTO sweet_level_qty SELECT ?, ingredient_id, qty FROM sweet_level_qty WHERE level_id=?').run(id, same.id);
    }
  }
  readyPacking(db);
  if (!db.prepare('SELECT 1 FROM expense_types LIMIT 1').get()) {
    const ins = db.prepare('INSERT INTO expense_types VALUES (?, ?)');
    for (const row of DEFAULT_EXPENSES) ins.run(...row);
  }
  // حسابات بيستخدمها البرنامج نفسه (المرتبات والسلف والإيجار) لازم تبقى موجودة في الشجرة
  for (const [name, kind] of [['مرتبات', 'ثابت'], ['إيجار', 'ثابت'], ['سلف', 'ثابت']]) db.prepare('INSERT OR IGNORE INTO expense_types VALUES (?, ?)').run(name, kind);
  // الكلمتين اتغيروا في البرنامج (الزبون = العميل، المحل = الكافيه)، فاللي متسجل بيهم من قبل بيتغير مرة واحدة
  if (db.prepare('PRAGMA user_version').get().user_version < 1) {
    tx(db, () => {
      db.exec(`UPDATE orders SET created_by='عميل' WHERE created_by='زبون';
        UPDATE audit_log SET user='عميل' WHERE user='زبون';
        UPDATE audit_log SET action=REPLACE(REPLACE(action, 'الزباين', 'العملاء'), 'زبون', 'عميل') WHERE action LIKE '%زبون%' OR action LIKE '%زباين%';
        UPDATE rents SET title='إيجار الكافيه' WHERE title='إيجار المحل';
        PRAGMA user_version = 1`);
    });
  }
  // الأوردرات اللي اتلغت قبل صفحة «الأوردرات الملغية»: بتترابط بسطرها في سجل العمليات مرة واحدة
  if (db.prepare('PRAGMA user_version').get().user_version < 2) {
    tx(db, () => {
      db.exec(`UPDATE orders SET cancel_log=(SELECT MAX(a.id) FROM audit_log a WHERE a.action='إلغاء أوردر' AND a.at>=orders.created_at AND a.details LIKE 'أوردر ' || orders.id || ' (%') WHERE status='cancelled' AND cancel_log IS NULL;
        UPDATE orders SET cancel_total=(SELECT CAST(substr(a.details, instr(a.details, '(') + 1) AS REAL) FROM audit_log a WHERE a.id=orders.cancel_log) WHERE cancel_log IS NOT NULL AND cancel_total IS NULL;
        PRAGMA user_version = 2`);
    });
  }
  return db;
}

// المعاملة جوه معاملة بتبقى نقطة حفظ، فلو فشلت بترجع لوحدها
const depths = new WeakMap();
function tx(db, fn) {
  const depth = depths.get(db) || 0;
  const point = `sp${depth}`;
  db.exec(depth ? `SAVEPOINT ${point}` : 'BEGIN IMMEDIATE');
  depths.set(db, depth + 1);
  try {
    const result = fn();
    db.exec(depth ? `RELEASE ${point}` : 'COMMIT');
    return result;
  } catch (e) {
    db.exec(depth ? `ROLLBACK TO ${point}; RELEASE ${point}` : 'ROLLBACK');
    throw e;
  } finally {
    depths.set(db, depth);
  }
}

module.exports = { openDb, tx, readyPacking };
