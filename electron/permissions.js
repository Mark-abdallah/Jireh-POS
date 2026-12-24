// الصلاحيات: صاحب البيزنس بيختار لكل دور (أو لكل مستخدم لوحده) يفتح إيه ويعمل إيه
const FEATURES = [
  { id: 'pos', label: 'البيع والأوردرات', handlers: ['menu', 'openOrders', 'order', 'eventsToday', 'newOrder', 'addItem', 'setQty', 'sendKitchen', 'setWaiter', 'waiters', 'closeEmptyOrder'] },
  { id: 'pay', label: 'تحصيل الحساب والأوردرات السابقة وضيافة العاملين', handlers: ['pay', 'billableEvents', 'setOrderEvent', 'markBilled', 'recentOrders', 'staffAllowances', 'requestHospitality'] },
  { id: 'discount', label: 'الخصم والضيافة والموافقة على طلبات الضيافة', handlers: ['setOrderDiscount', 'hospitalityRequests', 'decideHospitality'] },
  { id: 'manage', label: 'إلغاء الأوردرات والأصناف بعد المطبخ وتغيير الويتر', handlers: ['cancelOrder', 'saveWaiter', 'removeWaiter'] },
  { id: 'events', label: 'الحجوزات والمناسبات', handlers: ['events', 'quoteEvent', 'saveEvent', 'cancelEvent'] },
  { id: 'sales', label: 'المبيعات والفريق', handlers: ['salesReport'] },
  { id: 'purchases', label: 'فواتير المشتريات', handlers: ['purchaseLists', 'checkPurchase', 'addPurchase', 'voidPurchase', 'proofPhoto'] },
  { id: 'drawer', label: 'الدرج وتقفيل اليوم', handlers: ['drawer', 'addDrawerExpense', 'voidDrawerExpense', 'drawerSalaries', 'drawerSalary', 'payPayout', 'openingCash', 'closeShift', 'dayReport', 'addOwnerEntry', 'voidOwnerEntry'] },
  { id: 'expenses', label: 'المصروفات ومراجعة المشتريات والعهدة', handlers: ['expenseLists', 'addExpense', 'voidExpense', 'shift', 'reviewPriceLine', 'cashierOps', 'reviewOps', 'walletPayments', 'saveAccount', 'mergeAccount', 'deleteAccount'] },
  { id: 'waste_add', label: 'تسجيل الهالك', handlers: ['wasteLists', 'addWaste', 'wasteItem'] },
  { id: 'waste', label: 'مراجعة الهالك وتواريخ الصلاحية والخصم من المرتب', handlers: ['wasteReport', 'voidWaste', 'deductWaste', 'expiryLots', 'addLot', 'removeLot', 'expireLot'] },
  { id: 'inventory', label: 'الجرد وأسعار الخامات', handlers: ['ingredientPrices', 'setIngredientPrice', 'priceHistory', 'stockCountData', 'applyCount'] },
  { id: 'suppliers', label: 'الموردين والآجل', handlers: ['suppliers', 'saveSupplier', 'addSupplierInvoice', 'paySupplier', 'voidSupplierTxn', 'editSupplierInvoice'] },
  { id: 'payroll_view', label: 'عرض المرتبات والسلف', handlers: ['payroll'] },
  { id: 'payroll_pay', label: 'صرف المرتبات والسلف والإيجارات', handlers: ['addAdjustment', 'voidAdjustment', 'paySalary', 'payRent', 'payoutRequests', 'decidePayout'] },
  { id: 'employees', label: 'شؤون العاملين: الموظفين والهيكل والإجازات وتقريرهم', handlers: ['employeesList', 'saveEmployee', 'disableEmployee', 'leaves', 'decideLeaveDesk', 'addLeaveDesk', 'leaveFileDesk', 'hrReport', 'saveHrPolicy'] },
  { id: 'attendance', label: 'سجل الحضور والانصراف', handlers: ['attendance', 'attendancePhoto'] },
  { id: 'reports', label: 'التقارير والأرباح والتكلفة', handlers: ['report', 'books', 'salesSheet', 'accountTree', 'accountEntries', 'taxService', 'shiftDiffs', 'assets', 'saveAsset', 'deleteAsset', 'assetReport', 'disposeAsset', 'undisposeAsset', 'audit'] },
  { id: 'recipes', label: 'الوصفات والمخزن والمنتجات والأسعار', handlers: ['kitchenData', 'pricingData', 'saveRise', 'saveMinMargin', 'setProductPrice', 'saveEventPricing', 'saveRecipe', 'createRecipe', 'addIngredient', 'savePrep', 'makeBatch', 'deleteBatch', 'renameIngredient', 'deleteIngredient', 'deleteProduct', 'recipe', 'stock', 'saveIngredient', 'saveProduct'] },
  { id: 'settings', label: 'الإعدادات والمستخدمين والطابعات والنسخ الاحتياطي', handlers: ['users', 'saveUser', 'disableUser', 'saveSettings', 'tableKeys'] },
];
const ALL = FEATURES.map((f) => f.id);
// زي ما البرنامج كان شغال قبل الصلاحيات
const DEFAULTS = {
  waiter: ['pos'],
  cashier: ['pos', 'pay', 'events', 'purchases', 'drawer', 'waste_add'],
  manager: ['pos', 'pay', 'discount', 'manage', 'events', 'sales', 'attendance', 'waste_add'],
  accountant: ALL,
  hr: ['payroll_view', 'employees', 'attendance', 'waste'],
};
const ROLE_LABELS = { programmer: 'مبرمج', owner: 'صاحب البيزنس', accountant: 'محاسب', manager: 'مدير', cashier: 'كاشير', waiter: 'ويتر', hr: 'شؤون العاملين' };
const FEATURE_OF = Object.fromEntries(FEATURES.flatMap((f) => f.handlers.map((h) => [h, f.id])));

module.exports = ({ get, run, fail }) => {
  function read() {
    let saved = {};
    try { saved = JSON.parse(get("SELECT value FROM settings WHERE key='permissions'")?.value || '{}'); } catch { saved = {}; }
    return { roles: { ...DEFAULTS, ...(saved.roles || {}) }, users: saved.users || {} };
  }
  // صلاحيات المستخدم: الخاصة بيه لو متحددة، وإلا بتاعة دوره. صاحب البيزنس كل حاجة دايماً
  const featuresOf = (u) => {
    if (!u) return [];
    if (u.role === 'owner' || u.role === 'programmer') return ALL;
    const p = read();
    return (p.users[u.name] || p.roles[u.role] || []).filter((f) => ALL.includes(f));
  };
  const clean = (list) => [...new Set((Array.isArray(list) ? list : []).filter((f) => ALL.includes(f)))];
  function save({ roles = {}, users = {} }) {
    const current = read();
    const next = { roles: { ...current.roles }, users: {} };
    for (const [role, list] of Object.entries(roles)) if (!['owner', 'programmer'].includes(role) && ROLE_LABELS[role]) next.roles[role] = clean(list);
    for (const [name, list] of Object.entries(users)) if (list) next.users[name] = clean(list);
    // لازم حد غير صاحب البيزنس يقدر يدخل الإعدادات أو يفضل صاحب البيزنس موجود
    if (!get("SELECT 1 FROM users WHERE role IN ('owner','programmer') AND active=1")) fail('اعمل حساب صاحب البيزنس الأول');
    run("INSERT INTO settings VALUES ('permissions', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(next));
    return next;
  }
  return { FEATURES, ROLE_LABELS, FEATURE_OF, read, save, featuresOf, label: (id) => FEATURES.find((f) => f.id === id)?.label || id };
};
