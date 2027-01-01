// الوصفات والتحضيرات والمرتبات والإيجارات — كلها للمحاسب بس
const crypto = require('node:crypto');

module.exports = ({ hashPin, db, all, get, run, log, fail, amountOf, money, stamp, localDate, currentShift, moveStock, reverseMoves, tx, METHODS, user, policy, can, payProof, sectionOf, ownPacks, pinMilk, sweet, milk, isBaseMilk, sizes, addons }) => {
  const required = (value, message) => String(value || '').trim() || fail(message);
  const monthOf = (value) => (/^\d{4}-\d{2}$/.test(value || '') ? value : fail('اختار الشهر'));

  // خامة جديدة مكتوبة باسمها جوه الوصفة: بتتضاف للمخزن (أو بتتاخد لو موجودة بنفس الاسم)
  const { MENU_ORDER } = require('./menu');
const UNITS = ['جرام', 'كيلو', 'مل', 'لتر', 'قطعة', 'فتلة', 'معلقة', 'علبة', 'كيس', 'زجاجة', 'كرتونة'];
  const newIngredient = ({ newName, unit, unitCost }) => {
    const clean = required(newName, 'اكتب اسم الخامة الجديدة');
    const found = get('SELECT id FROM ingredients WHERE name=?', clean);
    if (found) return found;
    const id = Number(run('INSERT INTO ingredients (name, unit, unit_cost) VALUES (?,?,?)', clean, UNITS.includes(unit) ? unit : 'جرام', Number(unitCost) > 0 ? Number(unitCost) : 0).lastInsertRowid);
    log('إضافة خامة', clean);
    return { id };
  };
  const lines = (rows, selfId) => (rows || []).map((r) => {
    const ingredient = (r.ingredientId === 'new' ? newIngredient(r) : get('SELECT id FROM ingredients WHERE id=? AND gone=0', Number(r.ingredientId))) || fail('اختار الخامة في كل سطر');
    if (ingredient.id === selfId) fail('الصنف مينفعش يكون مكوّن لنفسه');
    const qty = amountOf4(r.qty);
    return [ingredient.id, qty];
  });
  const amountOf4 = (v) => (Number(v) > 0 ? Number(v) : fail('الكمية لازم تكون أكبر من صفر'));

  const batchCost = (prepId) => all('SELECT p.qty, i.unit_cost FROM prep_items p JOIN ingredients i ON i.id=p.ingredient_id WHERE p.prep_id=?', prepId)
    .reduce((s, r) => s + r.qty * r.unit_cost, 0);

  const USED_IN = [['stock_moves'], ['purchase_lines'], ['supply_lines'], ['stock_counts'], ['waste'], ['expiry_lots'], ['expenses'], ['batches', 'prep_id'], ['order_items', 'milk_id'], ['order_items', 'sweetener_id'], ['order_items', 'pack_id']];
  const useOf = (ing) => ({
    id: ing.id, name: ing.name, stock: ing.stock,
    products: all('SELECT DISTINCT p.name FROM recipes r JOIN products p ON p.id=r.product_id WHERE r.ingredient_id=? ORDER BY p.name', ing.id).map((p) => p.name),
    preps: all('SELECT DISTINCT i.name FROM prep_items p JOIN ingredients i ON i.id=p.prep_id WHERE p.ingredient_id=? ORDER BY i.name', ing.id).map((p) => p.name),
    isPrep: !!get('SELECT 1 FROM preps WHERE ingredient_id=?', ing.id),
    baseMilk: isBaseMilk(ing.id),
    history: USED_IN.some(([table, column = 'ingredient_id']) => !!get(`SELECT 1 FROM ${table} WHERE ${column}=? LIMIT 1`, ing.id)),
  });

  // تكلفة الوحدة المحضّرة بتتنقل لسعر الخامة، ولو في تحضير داخل في تحضير بتتحدّث بالترتيب
  function recost() {
    const preps = all('SELECT * FROM preps WHERE yield_qty > 0');
    for (let pass = 0; pass < 3; pass++) {
      for (const p of preps) {
        const cost = batchCost(p.ingredient_id);
        if (cost > 0) run('UPDATE ingredients SET unit_cost=? WHERE id=?', cost / p.yield_qty, p.ingredient_id);
      }
    }
  }

  const payExpense = ({ category, amount, method, supplier, note, fromDrawer, photo }) => {
    if (!METHODS.includes(method)) fail('اختار طريقة الدفع');
    const r = run('INSERT INTO expenses (category, kind, amount, method, supplier, note, shift_id, at, by, from_drawer, photo) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      category, 'ثابت', amount, method, supplier, note, currentShift().id, stamp(), user().name, fromDrawer ? 1 : 0, payProof(photo, method));
    return Number(r.lastInsertRowid);
  };

  const KINDS = ['سلفة', 'مكافأة', 'خصم', 'زيادة'];
  // أيام الراحة المدفوعة في الشهر من الإعدادات، وأي غياب بعدها بيتخصم بالمرتب ÷ 30
  const absence = (employee, period, base) => {
    const none = { absent: 0, absenceCut: 0 };
    // من غير أي تسجيل للموظف منقدرش نعتبره غايب
    if (!get('SELECT 1 FROM attendance WHERE employee_id=?', employee.id)) return none;
    const [year, month] = period.split('-').map(Number);
    const monthEnd = `${period}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
    const before = new Date(`${localDate()}T12:00:00`);
    before.setDate(before.getDate() - 1);
    const yesterday = before.toLocaleDateString('en-CA');
    // العدّ من أول يوم اشتغل فيه نظام الحضور أو تاريخ التعيين، ولحد امبارح
    const first = get('SELECT MIN(day) AS d FROM attendance').d;
    const from = [`${period}-01`, first, employee.hired_on || ''].sort().at(-1);
    const to = monthEnd < yesterday ? monthEnd : yesterday;
    if (from > to) return none;
    const days = Number(to.slice(8)) - Number(from.slice(8)) + 1;
    const present = get('SELECT COUNT(DISTINCT day) AS n FROM attendance WHERE employee_id=? AND day BETWEEN ? AND ?', employee.id, from, to).n;
    // أيام الإجازات الموافق عليها مش غياب
    const onLeave = leaveDaysIn(employee.id, from, to);
    const absent = Math.max(0, days - present - onLeave);
    return { absent, absenceCut: Math.min(base, money(Math.max(0, absent - policy.read().offDays) * base / 30)) };
  };
  // عدد أيام الإجازات الموافق عليها جوه فترة (من غير أيام حضر فيها)
  const leaveDaysIn = (employeeId, from, to) => {
    let n = 0;
    for (const l of all("SELECT from_day, to_day FROM leaves WHERE employee_id=? AND status='approved' AND from_day<=? AND to_day>=?", employeeId, to, from)) {
      const d = new Date(`${l.from_day > from ? l.from_day : from}T12:00:00`);
      const end = l.to_day < to ? l.to_day : to;
      for (; d.toLocaleDateString('en-CA') <= end; d.setDate(d.getDate() + 1)) {
        if (!get('SELECT 1 FROM attendance WHERE employee_id=? AND day=?', employeeId, d.toLocaleDateString('en-CA'))) n++;
      }
    }
    return n;
  };
  const salaryOf = (employeeId, month) => get('SELECT s.* FROM salaries s JOIN expenses e ON e.id=s.expense_id WHERE e.voided=0 AND s.employee_id=? AND s.month=?', employeeId, month);
  const adjustmentSums = (employeeId, month) => {
    const rows = all(`SELECT a.kind, SUM(a.amount) AS total FROM adjustments a LEFT JOIN expenses e ON e.id=a.expense_id
      WHERE a.voided=0 AND COALESCE(e.voided, 0)=0 AND a.employee_id=? AND a.month=? GROUP BY a.kind`, employeeId, month);
    return Object.fromEntries(KINDS.map((k) => [k, rows.find((r) => r.kind === k)?.total || 0]));
  };

  // المتاح للموظف في الشهر = اللي استحقه عن أيام شغله الفعلية، ناقص أيام متعلقة لآخر الشهر، ناقص اللي خده
  const advanceLimit = (employee, period) => {
    const worked = get('SELECT COUNT(DISTINCT day) AS n FROM attendance WHERE employee_id=? AND day LIKE ?', employee.id, `${period}-%`).n;
    const hold = policy.read().advanceHoldDays;
    const taken = adjustmentSums(employee.id, period)['سلفة'];
    return { worked, hold, taken, limit: money(Math.max(0, (employee.base_salary / 30) * (worked - hold) - taken)) };
  };
  // صرف جزء من المرتب (بيتسجل سلفة وبيتخصم من المرتب آخر الشهر)
  const recordAdvance = ({ employee, period, value, note, method, fromDrawer }) => {
    const expenseId = payExpense({ category: 'سلف', amount: value, method, supplier: employee.name, note: `${period} ${note || ''}`.trim(), fromDrawer });
    const id = Number(run('INSERT INTO adjustments (employee_id, month, kind, amount, note, at, by, expense_id) VALUES (?,?,?,?,?,?,?,?)',
      employee.id, period, 'سلفة', value, note || '', stamp(), user().name, expenseId).lastInsertRowid);
    log('سلفة', `${employee.name} ${period}: ${value}`);
    return id;
  };
  const thisMonth = () => localDate().slice(0, 7);
  const activeEmployee = (id) => get('SELECT * FROM employees WHERE id=? AND active=1', Number(id)) || fail('اختار الموظف من القايمة الأول');
  const payoutRow = (r) => ({ ...r, name: get('SELECT name FROM employees WHERE id=?', r.employee_id)?.name });

  const handlers = {
    // الكاشير: صرف مرتبات من الدرج
    drawerSalaries: () => ({
      employees: all('SELECT * FROM employees WHERE active=1 ORDER BY name').map((e) => ({ id: e.id, name: e.name, job: e.job, available: salaryOf(e.id, thisMonth()) ? 0 : advanceLimit(e, thisMonth()).limit })),
      requests: all("SELECT * FROM payout_requests WHERE requested_by=? AND (status IN ('pending','approved') OR requested_at >= ?) ORDER BY id DESC", user().name, `${localDate()} 00:00`).map(payoutRow),
    }),
    drawerSalary: ({ employeeId, amount, note }) => tx(db, () => {
      const employee = activeEmployee(employeeId);
      const period = thisMonth();
      const value = amountOf(amount, 'المبلغ');
      if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
      if (salaryOf(employee.id, period)) fail(`مرتب ${employee.name} للشهر ده اتصرف خلاص`);
      const { limit } = advanceLimit(employee, period);
      if (value <= limit) {
        recordAdvance({ employee, period, value, note, method: 'كاش', fromDrawer: true });
        return { paid: true, available: money(limit - value) };
      }
      if (get("SELECT 1 FROM payout_requests WHERE employee_id=? AND status IN ('pending','approved')", employee.id)) fail(`فيه طلب صرف لـ ${employee.name} لسه مخلصش — استنى الرد عليه أو اصرفه الأول`);
      run('INSERT INTO payout_requests (employee_id, month, amount, available, note, requested_by, requested_at) VALUES (?,?,?,?,?,?,?)',
        employee.id, period, value, limit, note || '', user().name, stamp());
      log('طلب صرف مرتب', `${employee.name}: ${value} (المتاح ${limit})`);
      return { pending: true, available: limit };
    }),
    // بعد الموافقة: الكاشير بيدفع الفلوس من الدرج
    payPayout: ({ id }) => tx(db, () => {
      const r = get("SELECT * FROM payout_requests WHERE id=? AND status='approved' AND requested_by=?", id, user().name) || fail('الطلب ده مش متوافق عليه أو مش بتاعك');
      const employee = activeEmployee(r.employee_id);
      if (salaryOf(employee.id, r.month)) fail(`مرتب ${employee.name} للشهر ده اتصرف خلاص`);
      const adjustmentId = recordAdvance({ employee, period: r.month, value: r.amount, note: `بموافقة ${r.decided_by} ${r.note || ''}`.trim(), method: 'كاش', fromDrawer: true });
      run("UPDATE payout_requests SET status='paid', adjustment_id=? WHERE id=?", adjustmentId, r.id);
    }),
    // المحاسب أو صاحب البيزنس: طلبات الصرف اللي أكتر من المتاح
    payoutRequests: () => all("SELECT * FROM payout_requests WHERE status='pending' OR requested_at >= date('now','localtime','-30 days') ORDER BY status='pending' DESC, id DESC").map(payoutRow),
    decidePayout: ({ id, approve, note }) => {
      const r = get("SELECT * FROM payout_requests WHERE id=? AND status='pending'", id) || fail('الطلب ده اتاخد فيه قرار خلاص');
      if (!approve && !String(note || '').trim()) fail('اكتب سبب الرفض');
      run('UPDATE payout_requests SET status=?, decided_by=?, decided_at=?, decision_note=? WHERE id=?', approve ? 'approved' : 'rejected', user().name, stamp(), note || '', r.id);
      log(approve ? 'موافقة صرف مرتب' : 'رفض صرف مرتب', `${payoutRow(r).name}: ${r.amount}`);
    },
    kitchenData: () => ({
      products: all("SELECT id, name, COALESCE(name_en, '') AS nameEn, category, price, size_name FROM products ORDER BY " + MENU_ORDER).map(({ size_name, ...p }) => ({ ...p, size: sizes().label({ ...p, size_name }) || '' })),
      ingredients: all('SELECT id, name, unit, unit_cost, stock FROM ingredients WHERE gone=0 ORDER BY name'),
      recipes: all('SELECT product_id AS id, ingredient_id AS ingredientId, qty FROM recipes'),
      preps: all('SELECT p.ingredient_id AS id, i.name, i.unit, p.yield_qty AS yieldQty, i.unit_cost AS unitCost, i.stock FROM preps p JOIN ingredients i ON i.id=p.ingredient_id ORDER BY i.name')
        .map((p) => ({ ...p, batchCost: money(batchCost(p.id)), items: all('SELECT ingredient_id AS ingredientId, qty FROM prep_items WHERE prep_id=?', p.id) })),
      batches: all('SELECT b.*, i.name, i.unit FROM batches b JOIN ingredients i ON i.id=b.prep_id ORDER BY b.id DESC LIMIT 100'),
    }),
    saveRecipe: ({ productId, rows, packs, sweet: sugar, milk: milks }) => tx(db, () => {
      const product = get('SELECT * FROM products WHERE id=?', productId) || fail('المنتج مش موجود');
      const parsed = ownPacks(productId, packs, lines(rows));
      run('DELETE FROM recipes WHERE product_id=?', productId);
      for (const [ingredientId, qty] of parsed) run('INSERT INTO recipes VALUES (?,?,?)', productId, ingredientId, qty);
      if (sugar) sweet().save(product.id, sugar);
      if (milks) milk().save(product.id, milks);
      log('تعديل وصفة', `${product.name}: ${parsed.length} مكوّن${sugar ? `، التحلية ${sugar.types?.length ? 'مفتوحة' : 'مقفولة'}` : ''}${milks ? `، اختيار اللبن ${milks.types?.length ? 'مفتوح' : 'مقفول'}` : ''}`);
    }),
    // خامة واحدة لكذا وصفة مرة واحدة. existing: لو الخامة موجودة في الوصفة — keep تسيب كميتها، replace تكتب الجديدة، remove تشيل الخامة
    addToRecipes: ({ productIds, existing = 'keep', ...row }) => tx(db, () => {
      if (!['keep', 'replace', 'remove'].includes(existing)) fail('اختار هتعمل إيه في الخامة الموجودة');
      const products = [...new Set((productIds || []).map(Number))].map((id) => get('SELECT id, name FROM products WHERE id=?', id) || fail('المنتج مش موجود'));
      if (!products.length) fail('اختار منتج واحد على الأقل');
      const remove = existing === 'remove';
      const [ingredientId, qty] = remove ? [Number(row.ingredientId), 0] : lines([row])[0];
      const ing = get('SELECT name, unit FROM ingredients WHERE id=?', ingredientId) || fail('اختار الخامة');
      const done = { added: [], changed: [], kept: [], removed: [] };
      for (const p of products) {
        // الشيل بيشمل خانات التغليف في الوصفة
        const packed = remove && run('DELETE FROM product_packs WHERE product_id=? AND ingredient_id=?', p.id, ingredientId).changes > 0;
        const has = get('SELECT 1 FROM recipes WHERE product_id=? AND ingredient_id=?', p.id, ingredientId) || packed;
        if (has && existing === 'keep') { done.kept.push(p.name); continue; }
        if (has) run('DELETE FROM recipes WHERE product_id=? AND ingredient_id=?', p.id, ingredientId);
        if (!remove) run('INSERT INTO recipes VALUES (?,?,?)', p.id, ingredientId, qty);
        if (remove) milk().drop('product_id=? AND ingredient_id=?', p.id, ingredientId);
        if (remove) { if (has) done.removed.push(p.name); } else done[has ? 'changed' : 'added'].push(p.name);
      }
      const touched = [...done.added, ...done.changed, ...done.removed];
      const names = touched.slice(0, 15).join('، ') + (touched.length > 15 ? '…' : '');
      if (touched.length) log(remove ? 'شيل خامة من وصفات' : 'خامة لكذا وصفة', `${ing.name}${remove ? '' : ` ${qty} ${ing.unit}`} — ${touched.length} منتج: ${names}`);
      return Object.fromEntries(Object.entries(done).map(([k, v]) => [k, v.length]));
    }),
    // وصفة جديدة: منتج جديد باسمه العربي والإنجليزي، وقسمه وسعره، ومكوناته بمقاديرها
    createRecipe: ({ name, nameEn, category, price, rows, packs, sweet: sugar, milk: milks }) => tx(db, () => {
      const clean = required(name, 'اكتب اسم الوصفة بالعربي');
      const english = required(nameEn, 'اكتب اسم الوصفة بالإنجليزي');
      if (get('SELECT 1 FROM products WHERE name=?', clean)) fail('فيه منتج بنفس الاسم ده');
      if (!(rows || []).length) fail('ضيف مكوّن واحد على الأقل');
      const id = Number(run('INSERT INTO products (name, name_en, category, price) VALUES (?,?,?,?)', clean, english, sectionOf(category), amountOf(price, 'السعر')).lastInsertRowid);
      const parsed = ownPacks(id, packs, lines(rows));
      for (const [ingredientId, qty] of parsed) run('INSERT INTO recipes VALUES (?,?,?)', id, ingredientId, qty);
      if (sugar) sweet().save(id, sugar);
      if (milks) milk().save(id, milks);
      log('وصفة جديدة', `${clean}: ${parsed.length} مكوّن`);
      return id;
    }),
    addIngredient: ({ name, unit, unitCost, stock }) => {
      const clean = required(name, 'اكتب اسم الخامة');
      if (get('SELECT 1 FROM ingredients WHERE name=?', clean)) fail('الخامة موجودة بالفعل');
      const r = run('INSERT INTO ingredients (name, unit, unit_cost, stock) VALUES (?,?,?,?)', clean, unit || 'جرام', Number(unitCost) > 0 ? Number(unitCost) : 0, amountOf(stock || 0, 'الرصيد'));
      log('إضافة خامة', clean);
      return Number(r.lastInsertRowid);
    },
    savePrep: ({ id, yieldQty, rows }) => tx(db, () => {
      const output = get('SELECT * FROM ingredients WHERE id=?', Number(id)) || fail('اختار الصنف المحضّر');
      const parsed = lines(rows, output.id);
      run('INSERT INTO preps VALUES (?,?) ON CONFLICT(ingredient_id) DO UPDATE SET yield_qty=excluded.yield_qty', output.id, amountOf(yieldQty || 0, 'كمية الناتج'));
      run('DELETE FROM prep_items WHERE prep_id=?', output.id);
      for (const [ingredientId, qty] of parsed) run('INSERT INTO prep_items VALUES (?,?,?)', output.id, ingredientId, qty);
      recost();
      log('تعديل تحضير', output.name);
    }),
    makeBatch: ({ id, count }) => tx(db, () => {
      const prep = get('SELECT p.*, i.name FROM preps p JOIN ingredients i ON i.id=p.ingredient_id WHERE p.ingredient_id=?', id) || fail('التحضير مش موجود');
      const times = amountOf4(count);
      const parts = all('SELECT * FROM prep_items WHERE prep_id=?', id);
      if (!parts.length || !(prep.yield_qty > 0)) fail('اكتب المكونات وكمية الناتج الأول');
      const cost = money(batchCost(id) * times);
      const batchId = Number(run('INSERT INTO batches (prep_id, count, produced, cost, at, by) VALUES (?,?,?,?,?,?)', id, times, prep.yield_qty * times, cost, stamp(), user().name).lastInsertRowid);
      for (const part of parts) moveStock(part.ingredient_id, -part.qty * times, { batchId });
      moveStock(id, prep.yield_qty * times, { batchId });
      log('طبخة', `${prep.name} × ${times}`);
    }),
    // مسح طبخة: الخامات اللي اتخصمت ترجع، والناتج بيتشال من المخزن، وبتختفي من سجل الإنتاج والاستهلاك
    deleteBatch: ({ id }) => tx(db, () => {
      const b = get('SELECT b.*, i.name FROM batches b JOIN ingredients i ON i.id=b.prep_id WHERE b.id=?', id) || fail('الطبخة مش موجودة');
      if (get('SELECT 1 FROM stock_moves WHERE batch_id=?', b.id)) reverseMoves('batch_id', b.id);
      else {
        // طبخات قديمة من قبل ما الحركات تتسجل: بنرجّع بمكونات التحضير الحالية
        for (const part of all('SELECT * FROM prep_items WHERE prep_id=?', b.prep_id)) run('UPDATE ingredients SET stock = stock + ? WHERE id=?', part.qty * b.count, part.ingredient_id);
        run('UPDATE ingredients SET stock = stock - ? WHERE id=?', b.produced, b.prep_id);
      }
      run('DELETE FROM batches WHERE id=?', b.id);
      log('مسح طبخة', `${b.name} × ${b.count} (${b.at})`);
    }),
    // خامة: الاسم بيتعدّل هنا، والوحدة من units.js علشان الأرقام تتحول معاها
    renameIngredient: ({ id, name }) => {
      const ing = get('SELECT * FROM ingredients WHERE id=?', id) || fail('الخامة مش موجودة');
      const clean = required(name, 'اكتب اسم الخامة');
      if (get('SELECT 1 FROM ingredients WHERE name=? AND id<>?', clean, id)) fail('فيه خامة بنفس الاسم ده');
      pinMilk(ing.id);
      run('UPDATE ingredients SET name=? WHERE id=?', clean, id);
      log('تعديل خامة', `${ing.name} ← ${clean}`);
    },
    // الخامة داخلة في إيه: بيتعرض قبل المسح
    ingredientUse: ({ id }) => useOf(get('SELECT * FROM ingredients WHERE id=? AND gone=0', Number(id)) || fail('الخامة مش موجودة')),
    // المسح بيشيلها من الوصفات والتحضيرات. لو ليها حركات قديمة (بيع، شراء، جرد…) سطرها بيفضل مخفي، فالتقارير القديمة متتغيرش
    // seen: عدد الوصفات والتحضيرات اللي المستخدم شافها ووافق عليها
    deleteIngredient: ({ id, seen = 0 }) => tx(db, () => {
      const ing = get('SELECT * FROM ingredients WHERE id=? AND gone=0', Number(id)) || fail('الخامة مش موجودة');
      const use = useOf(ing);
      const count = use.products.length + use.preps.length;
      if (count !== Number(seen)) fail(`الخامة دي داخلة في ${count} وصفة أو تحضير — افتح المسح تاني وراجعهم الأول`);
      if (get('SELECT 1 FROM supply_lines l JOIN supply_orders o ON o.id=l.order_id WHERE o.cancelled=0 AND l.received IS NULL AND l.ingredient_id=?', ing.id)) fail('الخامة دي في طلبية مستنية توصل — الغي الطلبية الأول');
      for (const table of ['recipes', 'prep_items', 'pack_group_items', 'product_packs', 'sweet_level_qty']) run(`DELETE FROM ${table} WHERE ingredient_id=?`, ing.id);
      sweet().drop('ingredient_id=?', ing.id);
      milk().drop('ingredient_id=?', ing.id);
      run('DELETE FROM prep_items WHERE prep_id=?', ing.id);
      run('DELETE FROM preps WHERE ingredient_id=?', ing.id);
      if (use.history) {
        run("UPDATE expiry_lots SET status='removed' WHERE ingredient_id=? AND status='active'", ing.id);
        // الاسم بيتفضى علشان خامة جديدة بنفس الاسم تتضاف عادي
        let old = `${ing.name} (ممسوحة)`;
        for (let n = 2; get('SELECT 1 FROM ingredients WHERE name=?', old); n++) old = `${ing.name} (ممسوحة ${n})`;
        run('UPDATE ingredients SET gone=1, name=?, milk=0, sweetener_dose=0, reorder_level=0 WHERE id=?', old, ing.id);
      } else {
        run('DELETE FROM price_history WHERE ingredient_id=?', ing.id);
        run('DELETE FROM ingredients WHERE id=?', ing.id);
      }
      recost();
      log('مسح خامة', `${ing.name}${count ? ` — اتشالت من: ${[...use.products, ...use.preps].join('، ')}` : ''}`.slice(0, 1500));
    }),
    deleteProduct: ({ id }) => tx(db, () => {
      const p = get('SELECT * FROM products WHERE id=?', id) || fail('المنتج مش موجود');
      if (get('SELECT 1 FROM order_items WHERE product_id=?', id)) fail('المنتج ده اتباع قبل كده — اخفيه من المنيو بدل ما تمسحه (ظاهر في المنيو ← لأ)');
      if (sizes().hasSizes(p.id)) fail('المنتج ده ليه أحجام — شيل أحجامه الأول، أو اخفيه من المنيو');
      run('DELETE FROM recipes WHERE product_id=?', id);
      run('DELETE FROM product_sweets WHERE product_id=?', id);
      run('DELETE FROM product_milks WHERE product_id=?', id);
      run('DELETE FROM product_packs WHERE product_id=?', id);
      addons().forget(p.id);
      run('DELETE FROM products WHERE id=?', id);
      sizes().tidy();
      log('مسح منتج', p.name);
    }),

    payroll: ({ month } = {}) => {
      const period = month ? monthOf(month) : localDate().slice(0, 7);
      const employees = all(`SELECT e.id, e.name, e.job, e.phone, e.base_salary, e.hired_on, e.pin_hash IS NOT NULL AS hasPin, e.manager_id, e.work_from, e.work_to, e.meal_allowance, m.name AS manager
        FROM employees e LEFT JOIN employees m ON m.id=e.manager_id WHERE e.active=1 ORDER BY e.name`);
      const summary = employees.map((e) => {
        const sums = adjustmentSums(e.id, period);
        const paid = salaryOf(e.id, period);
        // الشفتات والساعات من وقت صورة الحضور لوقت صورة الانصراف
        const work = get(`SELECT COUNT(out_ms) AS shifts, COUNT(DISTINCT day) AS days, COALESCE(SUM(out_ms - in_ms), 0) AS ms,
          COUNT(*) - COUNT(out_ms) AS missingOut FROM attendance WHERE employee_id=? AND day LIKE ?`, e.id, `${period}-%`);
        const base = paid ? paid.base : e.base_salary;
        const bonus = paid ? paid.bonus : money(sums['مكافأة']);
        const { absent, absenceCut } = absence(e, period, base);
        const deductions = paid ? paid.deductions : money(sums['خصم'] + absenceCut);
        const advance = paid ? paid.advance : money(sums['سلفة']);
        return { id: e.id, name: e.name, base, bonus, deductions, advance, raise: money(sums['زيادة']), absent, absenceCut, otherCuts: money(sums['خصم']), net: money(base + bonus - deductions - advance),
          paid: !!paid, shifts: work.shifts, days: work.days, minutes: Math.round(work.ms / 60000), missingOut: work.missingOut };
      });
      return {
        employees,
        summary,
        adjustments: all(`SELECT a.*, m.name FROM adjustments a JOIN employees m ON m.id=a.employee_id LEFT JOIN expenses e ON e.id=a.expense_id
          WHERE a.voided=0 AND COALESCE(e.voided, 0)=0 AND a.month=? ORDER BY a.id DESC`, period),
        salaries: all('SELECT s.*, m.name, m.job, e.method, e.at, e.by FROM salaries s JOIN employees m ON m.id=s.employee_id JOIN expenses e ON e.id=s.expense_id WHERE e.voided=0 ORDER BY s.month DESC, s.id DESC'),
        // شؤون العاملين ملهاش دعوة بالإيجارات
        rents: !can('payroll_pay') ? [] : all('SELECT r.*, e.method, e.at, e.by FROM rents r JOIN expenses e ON e.id=r.expense_id WHERE e.voided=0 ORDER BY r.month DESC, r.id DESC'),
        methods: METHODS,
        month: period,
      };
    },
    addAdjustment: ({ employeeId, month, kind, amount, note, method, fromDrawer, photo }) => tx(db, () => {
      const employee = get('SELECT * FROM employees WHERE id=? AND active=1', employeeId) || fail('اختار الموظف من القايمة الأول');
      if (!KINDS.includes(kind)) fail('اختار النوع');
      const period = monthOf(month);
      const value = amountOf(amount, 'المبلغ');
      if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
      if (salaryOf(employee.id, period)) fail('مرتب الشهر ده اتصرف — سجّلها على الشهر اللي بعده');
      // السلفة فلوس بتخرج دلوقتي، الباقي بيتحسب مع المرتب
      // السلفة متعديش اللي استحقه عن أيام شغله الفعلية، ويفضل أيام متعلقة لآخر الشهر
      if (kind === 'سلفة') {
        const { worked, hold, taken, limit } = advanceLimit(employee, period);
        if (value > limit) {
          fail(`أقصى سلفة لـ ${employee.name} دلوقتي ${limit} ج (اشتغل ${worked} يوم، وبيفضل ${hold} يوم متعلق${taken ? `، وخد ${taken} ج قبل كده` : ''})`);
        }
      }
      const expenseId = kind === 'سلفة'
        ? payExpense({ category: 'سلف', amount: value, method, supplier: employee.name, note: `${period} ${note || ''}`.trim(), fromDrawer, photo })
        : null;
      if (kind === 'زيادة') {
        if (employee.base_salary + value > 9999999) fail('المرتب بعد الزيادة أكبر من 9,999,999');
        run('UPDATE employees SET base_salary = base_salary + ? WHERE id=?', value, employee.id);
      }
      run('INSERT INTO adjustments (employee_id, month, kind, amount, note, at, by, expense_id) VALUES (?,?,?,?,?,?,?,?)',
        employee.id, period, kind, value, note || '', stamp(), user().name, expenseId);
      log(kind, `${employee.name} ${period}: ${value}`);
    }),
    voidAdjustment: ({ id }) => tx(db, () => {
      const row = get('SELECT * FROM adjustments WHERE id=? AND voided=0', id) || fail('الخصم أو المكافأة دي مش موجودة — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
      if (salaryOf(row.employee_id, row.month)) fail('مرتب الشهر ده اتصرف — الغي المرتب الأول');
      if (row.expense_id) run('UPDATE expenses SET voided=1 WHERE id=?', row.expense_id);
      if (row.kind === 'زيادة') run('UPDATE employees SET base_salary = base_salary - ? WHERE id=?', row.amount, row.employee_id);
      run('UPDATE adjustments SET voided=1 WHERE id=?', id);
      log('إلغاء ' + row.kind, `${row.employee_id}: ${row.amount}`);
    }),
    saveEmployee: ({ id, name, job, phone, baseSalary, hiredOn, pin, managerId, workFrom, workTo, mealAllowance }) => {
      if (pin) require('./passwords').check(pin, { get, fail }, name);
      const time = /^([01]\d|2[0-3]):[0-5]\d$/;
      const from = workFrom || '09:00';
      const to = workTo || '17:00';
      if (!time.test(from) || !time.test(to)) fail('اكتب ميعاد الشغل من كام لكام');
      // المدير المباشر: مينفعش يكون هو نفسه ولا حد تحته
      const boss = managerId ? Number(managerId) : null;
      if (boss) {
        if (!get('SELECT 1 FROM employees WHERE id=? AND active=1', boss)) fail('المدير المباشر مش موجود');
        for (let at = boss, guard = 0; at; at = get('SELECT manager_id FROM employees WHERE id=?', at)?.manager_id, guard++) {
          if (at === Number(id) || guard > 100) fail('الهيكل كده هيلف على نفسه — اختار مدير تاني');
        }
      }
      // الوظيفة من التصنيف اللي في القواعد (القديمة المتسجلة بتفضل زي ما هي)
      const clean = String(job || '').trim();
      if (clean && !policy.read().jobs.includes(clean) && clean !== (id ? get('SELECT job FROM employees WHERE id=?', id)?.job : null)) fail(`اختار الوظيفة: ${policy.read().jobs.join('، ')}`);
      const row = [required(name, 'اكتب اسم الموظف'), clean, phone || '', amountOf(baseSalary || 0, 'المرتب'), hiredOn || '', boss, from, to, amountOf(mealAllowance || 0, 'ضيافة أيام العمل')];
      if (get('SELECT 1 FROM employees WHERE name=? AND id<>?', row[0], id || 0)) fail('الاسم موجود بالفعل');
      if (id) run('UPDATE employees SET name=?, job=?, phone=?, base_salary=?, hired_on=?, manager_id=?, work_from=?, work_to=?, meal_allowance=? WHERE id=?', ...row, id);
      else run('INSERT INTO employees (name, job, phone, base_salary, hired_on, manager_id, work_from, work_to, meal_allowance) VALUES (?,?,?,?,?,?,?,?,?)', ...row);
      if (pin) {
        const salt = crypto.randomBytes(16).toString('hex');
        run('UPDATE employees SET pin_salt=?, pin_hash=? WHERE name=?', salt, hashPin(pin, salt), row[0]);
      }
      log('حفظ موظف', `${row[0]}: ${row[3]}`);
    },
    disableEmployee: ({ id }) => {
      if (get('SELECT 1 FROM employees WHERE manager_id=? AND active=1', id)) fail('في موظفين تحته — غيّر مديرهم المباشر الأول');
      run('UPDATE employees SET active=0 WHERE id=?', id);
      log('إيقاف موظف', String(id));
    },
    paySalary: ({ employeeId, month, base, bonus, deductions, advance, method, note, fromDrawer, photo }) => tx(db, () => {
      const employee = get('SELECT * FROM employees WHERE id=? AND active=1', employeeId) || fail('اختار الموظف من القايمة الأول');
      const period = monthOf(month);
      if (salaryOf(employee.id, period)) fail('المرتب ده اتصرف قبل كده');
      const sums = adjustmentSums(employee.id, period);
      const { absent, absenceCut } = absence(employee, period, employee.base_salary);
      if (absenceCut) note = `غياب ${absent} يوم: خصم ${absenceCut}. ${note || ''}`.trim();
      const [b, plus, minus, adv] = [base ?? employee.base_salary, bonus ?? money(sums['مكافأة']), deductions ?? money(sums['خصم'] + absenceCut), advance ?? money(sums['سلفة'])].map((v) => amountOf(v, 'المبلغ'));
      const net = money(b + plus - minus - adv);
      if (net <= 0) fail('صافي المرتب لازم يكون أكبر من صفر');
      const expenseId = payExpense({ category: 'مرتبات', amount: net, method, supplier: employee.name, note: `${period} ${note || ''}`.trim(), fromDrawer, photo });
      run('INSERT INTO salaries (employee_id, month, base, bonus, deductions, advance, net, note, expense_id) VALUES (?,?,?,?,?,?,?,?,?)',
        employee.id, period, b, plus, minus, adv, net, note || '', expenseId);
      log('صرف مرتب', `${employee.name} ${period}: ${net}`);
    }),
    payRent: ({ title, landlord, month, amount, method, note, fromDrawer, photo }) => tx(db, () => {
      const name = required(title, 'اكتب بيان الإيجار');
      const period = monthOf(month);
      const value = amountOf(amount, 'المبلغ');
      if (!value) fail('اكتب المبلغ في خانة المبلغ — رقم أكبر من صفر');
      if (get('SELECT 1 FROM rents r JOIN expenses e ON e.id=r.expense_id WHERE e.voided=0 AND r.title=? AND r.month=?', name, period)) fail('الإيجار ده اتدفع قبل كده');
      const expenseId = payExpense({ category: 'إيجار', amount: value, method, supplier: landlord || '', note: `${period} ${name}`, fromDrawer, photo });
      run('INSERT INTO rents (title, landlord, month, amount, note, expense_id) VALUES (?,?,?,?,?,?)', name, landlord || '', period, value, note || '', expenseId);
      log('دفع إيجار', `${name} ${period}: ${value}`);
    }),
  };
  // شؤون العاملين: تشوف المرتبات والسلف وتدير بيانات الموظفين، والصرف للمحاسب
  const HR = new Set(['payroll', 'saveEmployee', 'disableEmployee']);
  return Object.fromEntries(Object.entries(handlers).map(([name, fn]) => [name, [HR.has(name) ? ['accountant', 'hr'] : 'accountant', fn]]));
};
