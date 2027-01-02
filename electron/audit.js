// سجل العمليات: كل عملية بتغيّر حاجة في البرنامج بتتسجل، وبحث وتقارير على السجل
const LABELS = {
  setup: 'أول تشغيل', renewLicense: 'تفعيل البرنامج', newOrder: 'فتح أوردر', askBill: 'طلب الحساب من الموبايل', reviewForm: 'صفحة التقييم', sendReview: 'تقييم عميل', reviews: 'تقييمات العملاء', saveReviewTopics: 'أسئلة التقييم', toTable: 'قلب تيك أواي لترابيزة', counterKey: 'كود طلب التيك أواي', addItem: 'إضافة صنف', setQty: 'تعديل كمية', sendKitchen: 'إرسال للمطبخ', pay: 'دفع', markBilled: 'طباعة الحساب', closeEmptyOrder: 'قفل ترابيزة فاضية',
  userEmployees: 'موظفين المستخدمين', linkUser: 'ربط حساب بموظف', recipeSheet: 'شيت الوصفات', checkRecipes: 'مراجعة شيت الوصفات', importRecipes: 'استيراد وصفات من إكسيل', readRecipes: 'استيراد وصفات من إكسيل', exportRecipes: 'تصدير الوصفات لإكسيل', salesToClear: 'مسح عمليات البيع', clearSales: 'مسح عمليات البيع', recipeMilk: 'لبن الوصفة', customers: 'حسابات العملاء', saveCustomer: 'حفظ عميل', deleteCustomer: 'مسح عميل', collectCredit: 'تحصيل آجل', voidCollection: 'إلغاء تحصيل آجل',
  setOrderEvent: 'رسوم الحجز على الفاتورة', newEvent: 'حجز', saveEvent: 'تسجيل حجز', cancelEvent: 'إلغاء حجز', saveEventPricing: 'تسعير المناسبات', saveEventPolicy: 'سياسة الديبوزيت والشيفتات', addEventDeposit: 'ديبوزيت حجز', voidEventDeposit: 'إلغاء ديبوزيت', refundEventDeposit: 'رد ديبوزيت', addEventPurchase: 'مشتريات مناسبة', voidEventPurchase: 'إلغاء مشتريات مناسبة', eventHint: 'متوسط مبيعات اليوم', eventReceipt: 'ريسيت حجز', addSpecial: 'منتج اسبيشيال', events: 'الحجوزات', quoteEvent: 'حساب سعر الحجز',
  requestHospitality: 'طلب ضيافة', guestRequests: 'طلبات العملاء المستنية', decideGuest: 'قرار طلب عميل', guestRequest: 'طلب عميل مستني موافقة', guestStatus: 'حالة طلب العميل', decideHospitality: 'قرار ضيافة', cancelOrder: 'إلغاء أوردر', recentOrders: 'الأوردرات السابقة', salesReport: 'تقرير المبيعات',
  saveSupplier: 'حفظ مورد', saveSupplierBalances: 'أرصدة الموردين', guestPing: 'رنة أوردر الترابيزة', waiterCalls: 'نداءات الترابيزات', answerWaiter: 'رد على نداء ترابيزة', callWaiter: 'نداء الويتر', waiterStatus: 'حالة نداء الويتر', supplyOrders: 'طلبات الموردين', supplierList: 'قايمة الموردين', saveSupplyRules: 'بيانات طلب خامة', saveSupplyDays: 'مواعيد طلبات الموردين', sendSupplyOrder: 'طلبية مورد', cancelSupplyOrder: 'إلغاء طلبية مورد', addSupplierInvoice: 'فاتورة مورد', editSupplierInvoice: 'تعديل فاتورة مورد', paySupplier: 'دفع لمورد', voidSupplierTxn: 'إلغاء حركة مورد', suppliers: 'الموردين',
  addExpense: 'تسجيل مصروف', voidExpense: 'إلغاء مصروف', openingCash: 'عهدة أول الوردية', closeShift: 'تقفيل اليوم', report: 'التقارير', books: 'التقارير',
  saveAsset: 'حفظ أصل', disposeAsset: 'بيع أو تخريد أصل', undisposeAsset: 'إلغاء بيع أصل', deleteAsset: 'مسح أصل', drawer: 'الدرج', addDrawerExpense: 'مصروف من الدرج', voidDrawerExpense: 'إلغاء مصروف من الدرج',
  cancelledOrders: 'الأوردرات الملغية', reviewCancelled: 'مراجعة أوردرات ملغية',
  boxes: 'إجمالي الخزن', boxMoves: 'حركة خزنة', setBox: 'ظبط رصيد خزنة',
  addTransfer: 'تحويل من خزنة لخزنة', voidTransfer: 'إلغاء تحويل من خزنة لخزنة', addOwnerEntry: 'خاص بصاحب الكافيه', voidOwnerEntry: 'إلغاء خاص بصاحب الكافيه', saveWaiter: 'إضافة ويتر', removeWaiter: 'إيقاف ويتر', setWaiter: 'تغيير الويتر', reviewOps: 'مراجعة عمليات الكاشير', cashierOps: 'مراجعة عمليات الكاشير',
  saveIngredient: 'تعديل خامة', saveProduct: 'تعديل منتج', productSizes: 'أحجام المنتج', saveSizes: 'أحجام المنتج', addonSetup: 'الإضافات', saveAddon: 'حفظ إضافة', addAddons: 'منتجات بقت إضافات', saveAddonTargets: 'الإضافات مع المنتجات', removeAddon: 'شيل إضافة', users: 'المستخدمين', saveUser: 'حفظ مستخدم', payMethods: 'طرق الدفع', savePayMethods: 'طرق الدفع', milkTypes: 'أنواع اللبن', saveMilkTypes: 'أنواع اللبن', restoreBackup: 'استرجاع نسخة احتياطية', checkBackup: 'فحص نسخة احتياطية', saveAccess: 'حفظ حساب وصلاحياته', disableUser: 'إيقاف مستخدم', saveSettings: 'تعديل الإعدادات', permissions: 'الصلاحيات', savePermissions: 'تعديل الصلاحيات',
  payroll: 'المرتبات', addAdjustment: 'سلفة أو خصم أو إضافي', voidAdjustment: 'إلغاء سلفة أو خصم', paySalary: 'صرف مرتب', payRent: 'دفع إيجار', payoutRequests: 'طلبات الصرف', decidePayout: 'قرار صرف مرتب', payPayout: 'صرف طلب مرتب', drawerSalary: 'مرتب من الدرج', drawerSalaries: 'المرتبات من الدرج',
  saveEmployee: 'حفظ موظف', disableEmployee: 'إيقاف موظف', decideLeaveDesk: 'قرار إجازة', addLeaveDesk: 'تسجيل إجازة', saveHrPolicy: 'قواعد شؤون العاملين', punch: 'حضور وانصراف', requestLeave: 'طلب إجازة', decideLeave: 'قرار إجازة', cancelLeave: 'إلغاء إجازة',
  addPurchase: 'فاتورة مشتريات', voidPurchase: 'إلغاء فاتورة مشتريات', reviewPriceLine: 'مراجعة سعر توريد', setIngredientPrice: 'تغيير سعر خامة', applyCount: 'جرد', applyOpening: 'رصيد أول المدة',
  setOrderDiscount: 'خصم على أوردر', addWaste: 'هالك', wasteItem: 'هالك من الأوردر', voidWaste: 'إلغاء هالك', deductWaste: 'خصم هالك', addLot: 'تاريخ انتهاء', removeLot: 'مسح تاريخ انتهاء', expireLot: 'هالك صلاحية',
  saveRise: 'رفع الأسعار', saveMinMargin: 'نسبة مكسب المشروب', setProductPrice: 'تسعير منتج', saveRecipe: 'تعديل وصفة', addToRecipes: 'خامة لكذا وصفة', createRecipe: 'وصفة جديدة', addIngredient: 'إضافة خامة', savePrep: 'تعديل تحضير', makeBatch: 'طبخة', deleteBatch: 'مسح طبخة',
  renameIngredient: 'تغيير اسم خامة', changeUnit: 'تغيير وحدة خامة', saveMenuOrder: 'ترتيب المنيو', saveSweetness: 'التحلية ودرجاتها', addPacking: 'تغليف', savePacking: 'إعدادات التغليف', savePackRules: 'التغليف التلقائي', saveGuestParts: 'المكونات في منيو العميل', saveSection: 'حفظ قسم', deleteSection: 'مسح قسم', deleteIngredient: 'مسح خامة', deleteProduct: 'مسح منتج', saveAccount: 'حفظ حساب', mergeAccount: 'دمج حساب', deleteAccount: 'حذف حساب', audit: 'سجل العمليات', stock: 'المخزن', menu: 'المنيو', login: 'دخول', logout: 'خروج', guestOrder: 'طلب من العميل',
  print: 'طباعة', printReport: 'طباعة تقرير', printQr: 'طباعة أكواد QR', exportReport: 'تصدير التقارير Excel', exportSales: 'تصدير شيت المبيعات', exportCount: 'تصدير ورقة الجرد', importCount: 'قراءة ورقة الجرد', exportTable: 'تصدير Excel', importSheet: 'استيراد من الشيت', backup: 'نسخة احتياطية',
  printers: 'قايمة الطابعات', network: 'حالة الشبكة', qrCodes: 'أكواد QR', photoQr: 'كود التصوير بالموبايل', uploadSlot: 'إرسال صورة من الموبايل',
};
const labelOf = (name) => LABELS[name] || 'العملية دي';

// العمليات اللي بتتفرج بس (ممكن تفتح وردية اليوم من ورا الستار) متتسجلش
const QUIET = new Set(['cancelledOrders', 'boxes', 'boxMoves', 'userEmployees', 'recipeSheet', 'checkRecipes', 'recipeMilk', 'customers', 'ingredientUse', 'recipeSweet', 'productSizes', 'addonSetup', 'payMethods', 'milkTypes', 'reviews', 'reviewForm', 'askBill', 'packing', 'packingSetup', 'packingRecipes', 'unitPlan', 'sweetness', 'guestParts', 'menuLayout', 'guestPing', 'waiterCalls', 'callWaiter', 'waiterStatus', 'saveSettings', 'status', 'login', 'logout', 'alerts', 'clearAlert', 'drawer', 'shift', 'dayReport', 'recentOrders', 'menu', 'openOrders', 'guestRequests', 'order', 'report', 'books', 'photoSlot', 'slotPhoto', 'tableKeys', 'wasteLists', 'expenseLists', 'purchaseLists', 'reviewOps']);

module.exports = ({ all, get }) => {
  // البحث ميفرقش بين أ وإ وا، ولا ة وه، ولا ى وي
  const PAIRS = [['أ', 'ا'], ['إ', 'ا'], ['آ', 'ا'], ['ة', 'ه'], ['ى', 'ي']];
  const flat = (v) => PAIRS.reduce((s, [a, b]) => s.replaceAll(a, b), String(v ?? '').toLowerCase());
  const col = (name) => PAIRS.reduce((s, [a, b]) => `replace(${s},'${a}','${b}')`, `lower(COALESCE(${name},''))`);
  const TEXT = `(${['at', 'user', 'action', 'details', 'role', 'device'].map(col).join(" || ' ' || ")})`;

  function audit({ from, to, user, action, q, limit = 200, offset = 0 } = {}) {
    const where = ["at BETWEEN ? AND ? || '~'"];
    const args = [from || '2000-01-01', to || '2999-12-31'];
    if (user) { where.push("COALESCE(user,'')=?"); args.push(String(user)); }
    if (action) { where.push('action=?'); args.push(String(action)); }
    // كل كلمة في البحث لازم تكون موجودة، بأي ترتيب
    for (const word of flat(q).split(/\s+/).filter(Boolean).slice(0, 8)) { where.push(`instr(${TEXT}, ?) > 0`); args.push(word); }
    const W = `WHERE ${where.join(' AND ')}`;
    const max = Math.min(20000, Math.max(1, Number(limit) || 200));
    const days = [from || '2000-01-01', to || '2999-12-31'];
    return {
      total: get(`SELECT COUNT(*) AS n FROM audit_log ${W}`, ...args).n,
      rows: all(`SELECT * FROM audit_log ${W} ORDER BY id DESC LIMIT ? OFFSET ?`, ...args, max, Math.max(0, Number(offset) || 0)),
      byUser: all(`SELECT COALESCE(NULLIF(user,''),'—') AS name, COUNT(*) AS count, MIN(at) AS first, MAX(at) AS last FROM audit_log ${W} GROUP BY 1 ORDER BY count DESC`, ...args),
      byAction: all(`SELECT action AS name, COUNT(*) AS count, MAX(at) AS last FROM audit_log ${W} GROUP BY 1 ORDER BY count DESC`, ...args),
      users: all("SELECT DISTINCT user AS name FROM audit_log WHERE at BETWEEN ? AND ? || '~' AND COALESCE(user,'')<>'' ORDER BY 1", ...days).map((r) => r.name),
      actions: all("SELECT DISTINCT action AS name FROM audit_log WHERE at BETWEEN ? AND ? || '~' ORDER BY 1", ...days).map((r) => r.name),
    };
  }
  return { audit };
};
Object.assign(module.exports, { LABELS, labelOf, QUIET });
