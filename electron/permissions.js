// الصلاحيات: صاحب البيزنس بيختار لكل دور (أو لكل مستخدم لوحده) يفتح إيه ويعمل إيه
const FEATURES = [
  { id: 'pos', label: 'البيع والأوردرات', handlers: ['menu', 'waiterCalls', 'answerWaiter', 'openOrders', 'order', 'eventsToday', 'newOrder', 'addItem', 'setQty', 'sendKitchen', 'setWaiter', 'waiters', 'closeEmptyOrder'] },
  { id: 'pay', label: 'تحصيل الحساب والأوردرات السابقة وضيافة العاملين', handlers: ['pay', 'toTable', 'packing', 'addPacking', 'guestPing', 'billableEvents', 'setOrderEvent', 'markBilled', 'recentOrders', 'staffAllowances', 'requestHospitality'] },
  { id: 'credit', label: 'آجل العملاء: تسجيل حساب على عميل وتحصيله', handlers: ['customers', 'saveCustomer', 'deleteCustomer', 'collectCredit', 'voidCollection'] },
  { id: 'special', label: 'منتج اسبيشيال: إضافة منتج مش في المنيو بسعره وتوريده', handlers: ['addSpecial'] },
  { id: 'discount', label: 'الخصم والضيافة والموافقة على طلبات الضيافة', handlers: ['setOrderDiscount', 'hospitalityRequests', 'decideHospitality'] },
  { id: 'guest_orders', label: 'الموافقة على طلبات العملاء من الموبايل', handlers: ['guestRequests', 'decideGuest'] },
  { id: 'cancel', label: 'إلغاء أوردر لسه متحاسبش (بسبب إجباري)', handlers: ['cancelOrder'] },
  { id: 'cancelled', label: 'صفحة الأوردرات الملغية ومراجعتها', handlers: ['cancelledOrders', 'reviewCancelled'] },
  { id: 'manage', label: 'إلغاء الأصناف بعد المطبخ والأوردرات اللي اتحاسبت وتغيير الويتر', handlers: ['saveWaiter', 'removeWaiter'] },
  { id: 'events', label: 'الحجوزات والمناسبات', handlers: ['events', 'quoteEvent', 'saveEvent', 'cancelEvent', 'eventHint', 'eventReceipt', 'addEventDeposit', 'voidEventDeposit', 'refundEventDeposit', 'addEventPurchase', 'voidEventPurchase'] },
  { id: 'sales', label: 'المبيعات والفريق', handlers: ['salesReport'] },
  { id: 'purchases', label: 'فواتير المشتريات', handlers: ['purchaseLists', 'checkPurchase', 'addPurchase', 'voidPurchase', 'proofPhoto'] },
  { id: 'drawer', label: 'الدرج وتقفيل اليوم', handlers: ['drawer', 'addDrawerExpense', 'voidDrawerExpense', 'drawerSalaries', 'drawerSalary', 'payPayout', 'openingCash', 'closeShift', 'dayReport', 'addOwnerEntry', 'voidOwnerEntry', 'addTransfer', 'voidTransfer'] },
  { id: 'boxes', label: 'إجمالي الخزن: كل خزنة فيها كام وحركتها', handlers: ['boxes', 'boxMoves', 'setBox'] },
  { id: 'expenses', label: 'المصروفات ومراجعة المشتريات والعهدة', handlers: ['expenseLists', 'addExpense', 'voidExpense', 'shift', 'reviewPriceLine', 'cashierOps', 'reviewOps', 'walletPayments', 'saveAccount', 'mergeAccount', 'deleteAccount'] },
  { id: 'waste_add', label: 'تسجيل الهالك', handlers: ['wasteLists', 'addWaste', 'wasteItem'] },
  { id: 'waste', label: 'مراجعة الهالك وتواريخ الصلاحية والخصم من المرتب', handlers: ['wasteReport', 'voidWaste', 'deductWaste', 'expiryLots', 'addLot', 'removeLot', 'expireLot'] },
  { id: 'inventory', label: 'الجرد وأسعار الخامات', handlers: ['ingredientPrices', 'setIngredientPrice', 'priceHistory', 'stockCountData', 'applyCount'] },
  { id: 'suppliers', label: 'الموردين والآجل', handlers: ['suppliers', 'saveSupplier', 'saveSupplierBalances', 'addSupplierInvoice', 'paySupplier', 'voidSupplierTxn', 'editSupplierInvoice'] },
  { id: 'orders', label: 'طلبات الموردين: المطلوب من كل مورد وحد الطلب وأقل كمية', handlers: ['supplyOrders', 'saveSupplyRules', 'saveSupplyDays', 'sendSupplyOrder', 'cancelSupplyOrder'] },
  { id: 'payroll_view', label: 'عرض المرتبات والسلف', handlers: ['payroll'] },
  { id: 'payroll_pay', label: 'صرف المرتبات والسلف والإيجارات', handlers: ['addAdjustment', 'voidAdjustment', 'paySalary', 'payRent', 'payoutRequests', 'decidePayout'] },
  { id: 'employees', label: 'شؤون العاملين: الموظفين والهيكل والإجازات وتقريرهم', handlers: ['employeesList', 'saveEmployee', 'disableEmployee', 'leaves', 'decideLeaveDesk', 'addLeaveDesk', 'leaveFileDesk', 'hrReport', 'saveHrPolicy'] },
  { id: 'attendance', label: 'سجل الحضور والانصراف', handlers: ['attendance', 'attendancePhoto'] },
  { id: 'reports', label: 'التقارير والأرباح والتكلفة', handlers: ['report', 'books', 'salesSheet', 'accountTree', 'accountEntries', 'taxService', 'shiftDiffs', 'assets', 'saveAsset', 'deleteAsset', 'assetReport', 'disposeAsset', 'undisposeAsset', 'audit'] },
  { id: 'recipes', label: 'الوصفات والمخزن والمنتجات والأسعار', handlers: ['recipeSheet', 'checkRecipes', 'importRecipes', 'milkTypes', 'saveMilkTypes', 'kitchenData', 'addToRecipes', 'pricingData', 'saveRise', 'saveMinMargin', 'setProductPrice', 'saveEventPricing', 'saveEventPolicy', 'saveRecipe', 'createRecipe', 'addIngredient', 'savePrep', 'makeBatch', 'deleteBatch', 'renameIngredient', 'unitPlan', 'changeUnit', 'ingredientUse', 'deleteIngredient', 'deleteProduct', 'recipe', 'stock', 'saveIngredient', 'saveProduct', 'productSizes', 'saveSizes', 'addonSetup', 'saveAddon', 'addAddons', 'saveAddonTargets', 'removeAddon', 'guestParts', 'saveGuestParts', 'recipeSweet', 'recipeMilk', 'sweetness', 'saveSweetness', 'packingSetup', 'packingRecipes', 'savePacking', 'savePackRules', 'menuLayout', 'saveMenuOrder', 'saveSection', 'deleteSection'] },
  { id: 'reviews', label: 'تقييمات العملاء وأسئلتها', handlers: ['reviews', 'saveReviewTopics'] },
  { id: 'chef', label: 'شغل الشيف: الوصفات والتحضيرات والطبخات والتغليف، من غير أسعار البيع', handlers: [] },
  { id: 'settings', label: 'الإعدادات والمستخدمين والطابعات والنسخ الاحتياطي', handlers: ['payMethods', 'savePayMethods', 'users', 'userEmployees', 'linkUser', 'saveUser', 'disableUser', 'saveSettings', 'tableKeys', 'counterKey', 'supplierList'] },
  { id: 'remote', label: 'الدخول من بعيد (من جهاز بره الكافيه)', handlers: [] },
];
const ALL = FEATURES.map((f) => f.id);
// المجموعات اللي بتظهر في شاشة الصلاحيات. screens: الشاشات اللي جواها صفحات ينفع تتخفي
const GROUPS = [
  { id: 'sell', label: 'البيع والطلبات', features: ['pos', 'pay', 'credit', 'special', 'discount', 'cancel', 'manage', 'cancelled', 'sales', 'reviews'], screens: ['sales'] },
  { id: 'events', label: 'الحجوزات والمناسبات', features: ['events'], screens: [] },
  { id: 'buy', label: 'المشتريات والموردين', features: ['orders', 'purchases', 'suppliers'], screens: ['orders'] },
  { id: 'stock', label: 'المخزن والوصفات والهالك', features: ['recipes', 'chef', 'inventory', 'waste_add', 'waste'], screens: ['recipes'] },
  { id: 'money', label: 'الدرج والمصروفات والتقارير', features: ['drawer', 'boxes', 'expenses', 'reports'], screens: ['reports'] },
  { id: 'staff', label: 'العاملين والمرتبات', features: ['employees', 'attendance', 'payroll_view', 'payroll_pay'], screens: ['payroll', 'hr'] },
  { id: 'phone', label: 'الموبايل والدخول من بعيد', features: ['guest_orders', 'remote'], screens: [] },
  { id: 'system', label: 'الإعدادات والنظام', features: ['settings'], screens: [] },
];
// من غيرهم الكافيه ميقدرش يبيع أو يقفل اليوم أو يرجع يفتح اللي اتقفل
const CORE = ['pos', 'pay', 'drawer', 'settings'];
// عمليات بتستخدمها شاشات تانية غير شاشتها، فبتفضل شغالة لو ميزتها اتقفلت
const SHARED = new Set(['proofPhoto', 'saveAccount', 'mergeAccount', 'deleteAccount', 'voidExpense', 'recipe', 'stock', 'saveIngredient', 'renameIngredient', 'unitPlan', 'changeUnit', 'ingredientUse', 'deleteIngredient', 'saveProduct', 'productSizes', 'saveSizes', 'addonSetup', 'saveAddon', 'addAddons', 'saveAddonTargets', 'removeAddon', 'deleteProduct', 'guestParts', 'saveGuestParts', 'milkTypes', 'saveMilkTypes', 'recipeSweet', 'recipeMilk', 'sweetness', 'saveSweetness', 'packingSetup', 'packingRecipes', 'savePacking', 'savePackRules', 'menuLayout', 'saveMenuOrder', 'saveSection', 'deleteSection', 'saveEventPolicy', 'saveEventPricing', 'saveWaiter', 'removeWaiter', 'disableEmployee']);
// زي ما البرنامج كان شغال قبل الصلاحيات
const DEFAULTS = {
  owner: ALL,
  waiter: ['pos'],
  cashier: ['pos', 'pay', 'cancel', 'credit', 'guest_orders', 'special', 'events', 'purchases', 'drawer', 'waste_add'],
  manager: ['pos', 'pay', 'cancel', 'credit', 'guest_orders', 'special', 'discount', 'manage', 'events', 'sales', 'reviews', 'attendance', 'waste_add'],
  accountant: ALL.filter((f) => f !== 'remote'),
  hr: ['payroll_view', 'employees', 'attendance', 'waste'],
  chef: ['chef'],
  custom: [], // حساب باسم مخصوص (زي «القائم بالأعمال»): صلاحياته متحددة ليه هو بس
};
// ميزة ملهاش شاشة لوحدها: لازم معاها واحدة من دول، وإلا بتتضاف أول واحدة
const NEEDS = { pay: ['pos'], special: ['pos'], discount: ['pos'], cancel: ['pos'], manage: ['pos'], guest_orders: ['pos'], payroll_pay: ['payroll_view'], inventory: ['chef', 'recipes'] };
// صلاحيات اتضافت بعد أول نسخة: لو الصلاحيات متسجلة من قبلها، بتاخد الوضع الافتراضي لحد ما تتحفظ تاني
const ADDED = ['credit', 'special', 'remote', 'guest_orders', 'orders', 'chef', 'reviews', 'boxes', 'cancel', 'cancelled'];
const ROLE_LABELS = { programmer: 'أدمن', owner: 'صاحب البيزنس', accountant: 'محاسب', manager: 'مدير', cashier: 'كاشير', waiter: 'ويتر', hr: 'شؤون العاملين', chef: 'شيف', custom: 'صلاحيات خاصة' };
// اللي الشيف يقدر يعمله من شاشة الوصفات
const CHEF = new Set(['kitchenData', 'recipeSweet', 'recipeMilk', 'recipe', 'saveRecipe', 'addToRecipes', 'addIngredient', 'savePrep', 'makeBatch', 'deleteBatch', 'packingRecipes', 'packingSetup', 'savePacking', 'savePackRules']);
const FEATURE_OF = Object.fromEntries(FEATURES.flatMap((f) => f.handlers.map((h) => [h, f.id])));

// tops: اللي فوق الصلاحيات. لو فيه أدمن واحد، صاحب البيزنس بيبقى دور عادي بيتحدد من الشاشة
module.exports = ({ get, run, fail, tops = ['owner', 'programmer'] }) => {
  const cleanClosed = (list) => clean(list).filter((f) => !CORE.includes(f));
  const cleanHidden = (list) => [...new Set((Array.isArray(list) ? list : []).filter((h) => typeof h === 'string' && h.length < 80 && GROUPS.some((g) => g.screens.includes(h.split('/')[0]))))].slice(0, 100);
  function read() {
    let saved = {};
    try { saved = JSON.parse(get("SELECT value FROM settings WHERE key='permissions'")?.value || '{}'); } catch { saved = {}; }
    const known = saved.known || ALL.filter((f) => !ADDED.includes(f));
    const fresh = ALL.filter((f) => !known.includes(f));
    const plus = (role, list) => [...list, ...fresh.filter((f) => ((DEFAULTS[role] || []).includes(f) || (f === 'cancel' && list.includes('manage'))) && !list.includes(f))]; // الإلغاء كان جزء من manage
    const roles = Object.fromEntries(Object.entries(saved.roles || {}).map(([role, list]) => [role, plus(role, list)]));
    const users = Object.fromEntries(Object.entries(saved.users || {}).map(([name, list]) => [name, plus(get('SELECT role FROM users WHERE name=?', name)?.role, list)]));
    return { roles: { ...DEFAULTS, ...roles }, users, closed: cleanClosed(saved.closed), hidden: cleanHidden(saved.hidden) };
  }
  // صلاحيات المستخدم: الخاصة بيه لو متحددة، وإلا بتاعة دوره. صاحب البيزنس كل حاجة دايماً
  const grantsOf = (u) => {
    if (!u) return [];
    if (tops.includes(u.role)) return ALL;
    const p = read();
    return (p.users[u.name] || p.roles[u.role] || []).filter((f) => ALL.includes(f));
  };
  // المقفول من السيستم بيتقفل على الكل، حتى صاحب البيزنس
  const isOpen = (feature) => !read().closed.includes(feature);
  const featuresOf = (u) => { const { closed } = read(); return grantsOf(u).filter((f) => !closed.includes(f)); };
  const clean = (list) => [...new Set((Array.isArray(list) ? list : []).filter((f) => ALL.includes(f)))];
  const complete = (list) => clean(list).reduce((out, f) => (!NEEDS[f] || NEEDS[f].some((n) => out.includes(n)) ? out : [...out, NEEDS[f][0]]), clean(list));
  function save({ roles = {}, users = {}, closed, hidden }) {
    const current = read();
    const next = { roles: { ...current.roles }, users: {}, known: ALL, closed: closed ? cleanClosed(closed) : current.closed, hidden: hidden ? cleanHidden(hidden) : current.hidden };
    for (const [role, list] of Object.entries(roles)) if (!tops.includes(role) && ROLE_LABELS[role]) next.roles[role] = clean(list);
    for (const [name, list] of Object.entries(users)) if (list) next.users[name] = clean(list);
    // لازم حد غير صاحب البيزنس يقدر يدخل الإعدادات أو يفضل صاحب البيزنس موجود
    if (!get("SELECT 1 FROM users WHERE role IN ('owner','programmer') AND active=1")) fail('اعمل حساب صاحب البيزنس الأول');
    run("INSERT INTO settings VALUES ('permissions', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(next));
    return next;
  }
  return { FEATURES, GROUPS, CORE, NEEDS, complete, SHARED, CHEF, ROLE_LABELS, FEATURE_OF, read, save, featuresOf, grantsOf, isOpen, label: (id) => FEATURES.find((f) => f.id === id)?.label || id };
};
