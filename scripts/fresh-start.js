// بداية جديدة قبل الافتتاح: بيمسح كل العمليات (مبيعات، مدفوعات، مشتريات، مصروفات، مرتبات، حضور، هالك، جرد، سجل)
// ويسيب المنيو والأسعار والوصفات والتحضيرات والخامات وتكلفتها والإعدادات والمستخدمين والموظفين والموردين والأصول الثابتة.
// بياخد نسخة احتياطي الأول. الاستخدام: node scripts/fresh-start.js "%APPDATA%\JirehPOS"   (البرنامج لازم يكون مقفول)
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const OPERATIONS = ['order_items', 'payments', 'orders', 'shifts', 'stock_moves', 'expenses', 'purchase_lines', 'purchases', 'supplier_txns',
  'adjustments', 'salaries', 'rents', 'attendance', 'leaves', 'audit_log', 'owner_draws', 'transfers', 'box_counts', 'waste', 'expiry_lots', 'payout_requests',
  'stock_counts', 'price_history', 'batches', 'events', 'event_deposits', 'customer_payments',
  'guest_requests', 'reviews', 'review_scores', 'supply_lines', 'supply_orders'];

// "المنيو بس": بيمسح كمان المستخدمين والموظفين والموردين والويترز وأنواع المصروفات والإعدادات،
// ويفضل المنيو والوصفات والتحضيرات والخامات اللي الوصفات مبنية عليها. البرنامج بيفتح على شاشة أول تشغيل
const PEOPLE_AND_SETTINGS = ['users', 'employees', 'suppliers', 'customers', 'waiters', 'expense_types', 'settings', 'assets'];

function freshStart(dir, stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'), { menuOnly = false } = {}) {
  const file = path.join(dir, 'jireh.db');
  if (!fs.existsSync(file)) throw new Error(`مفيش داتا في ${file}`);
  const keep = path.join(dir, 'backups', `before-launch-${stamp}`);
  fs.mkdirSync(keep, { recursive: true });
  // VACUUM INTO بياخد نسخة كاملة حتى لو في تعديلات لسه في ملف الـ WAL
  const before = new DatabaseSync(file);
  before.exec(`VACUUM INTO '${path.join(keep, 'jireh.db').replace(/'/g, "''")}'`);
  before.close();
  // صور الحضور وإثباتات الدفع القديمة بتتنقل للنسخة الاحتياطي
  for (const folder of ['attendance', 'proofs', 'problems.log', 'jireh-backup.db']) {
    const from = path.join(dir, folder);
    if (fs.existsSync(from)) fs.renameSync(from, path.join(keep, folder));
  }
  const db = new DatabaseSync(file);
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
  db.exec('BEGIN');
  const wipe = menuOnly ? [...OPERATIONS, ...PEOPLE_AND_SETTINGS] : OPERATIONS;
  for (const t of wipe) if (tables.has(t)) db.exec(`DELETE FROM ${t}`);
  // المخزون بيبدأ من صفر: الرصيد الافتتاحي بيتدخل بجرد أو بفاتورة شراء
  db.exec('UPDATE ingredients SET stock=0');
  // أرقام الأوردرات والفواتير تبدأ من 1
  if (tables.has('sqlite_sequence')) db.exec(`DELETE FROM sqlite_sequence WHERE name IN (${wipe.map((t) => `'${t}'`).join(',')})`);
  db.exec("DELETE FROM settings WHERE key IN ('lastBackup', 'openingAt', 'openingValue', 'openingBy')");
  db.exec("INSERT OR REPLACE INTO settings VALUES ('openingRequired', '1')");
  db.exec('COMMIT');
  db.exec('VACUUM');
  db.close();
  return keep;
}

if (require.main === module) {
  const dir = process.argv[2];
  const menuOnly = process.argv.includes('--menu-only');
  if (!dir) { console.error('اكتب فولدر الداتا'); process.exit(1); }
  console.log('النسخة الاحتياطي:', freshStart(dir, undefined, { menuOnly }));
}
module.exports = { freshStart, OPERATIONS, PEOPLE_AND_SETTINGS };
