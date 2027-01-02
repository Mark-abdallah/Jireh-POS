// فورم وصفة: أي حساب ينزّلها إكسيل بآخر خامات البرنامج، يملاها ويبعتها. الوصفة مبتنزلش في المنيو غير بعد موافقة حد معاه صلاحية الوصفات
const ANY = ['waiter', 'hr', 'chef'];

module.exports = ({ all, get, run, log, tx, db, fail, stamp, amountOf, user, on, plan, createRecipe }) => {
  const WAITING = "FROM recipe_forms WHERE status='pending'";
  const shown = (r) => ({ id: r.id, name: r.name, nameEn: r.name_en, category: r.category, price: r.price, at: r.at, by: r.by, status: r.status, decidedBy: r.decided_by, reason: r.reason,
    items: JSON.parse(r.items).map((i) => ({ ...i, name: get('SELECT name FROM ingredients WHERE id=?', i.id)?.name || '—' })) });
  function check(recipes) {
    if (!Array.isArray(recipes) || !recipes.length) fail('الفورم فاضية — اكتب اسم الوصفة وخاماتها');
    if (recipes.length > 30 || recipes.some((r) => (r.items || []).length > 60)) fail('الفورم الواحدة 30 وصفة بالكتير، والوصفة 60 خامة');
    const out = plan(recipes.map(({ row, name, nameEn, category, price, items }) => ({ row, name, nameEn, category, price, items })), { form: true });
    for (const a of [...out.added]) {
      if (![a.name, a.nameEn, a.category].some((t) => t.length > 80) && !get(`SELECT 1 ${WAITING} AND name=?`, a.name)) continue;
      out.added.splice(out.added.indexOf(a), 1);
      out.problems.push({ row: recipes.find((r) => String(r.name).trim() === a.name)?.row, name: a.name.slice(0, 80), why: get(`SELECT 1 ${WAITING} AND name=?`, a.name) ? 'اتبعتت قبل كده ومستنية الموافقة' : 'الاسم طويل' });
    }
    return out;
  }
  const units = () => new Map(all('SELECT id, name, unit FROM ingredients').map((i) => [i.id, i]));

  return {
    waiting: () => get(`SELECT COUNT(*) AS n, MAX(id) AS last ${WAITING}`),
    handlers: {
      // الخامات المتاحة والأقسام بس، من غير وصفات ولا أسعار
      recipeForm: [ANY, () => ({ form: true, recipes: [], categories: all("SELECT DISTINCT category AS c FROM products WHERE active=1 AND category<>'' ORDER BY category").map((r) => r.c),
        ingredients: all('SELECT name, unit FROM ingredients WHERE gone=0 ORDER BY name') })],
      checkRecipeForm: [ANY, ({ recipes } = {}) => {
        const { added, problems } = check(recipes);
        const names = units();
        return { problems, added: added.map((a) => ({ name: a.name, category: a.category, price: a.price, items: a.rows.map((r) => ({ qty: r.qty, name: names.get(r.ingredientId).name, unit: names.get(r.ingredientId).unit })) })) };
      }],
      sendRecipeForm: [ANY, ({ recipes } = {}) => tx(db, () => {
        const { added, problems } = check(recipes);
        if (problems.length) fail('صلّح المشاكل اللي في الفورم الأول وابعتها تاني');
        if (!added.length) fail('الفورم فاضية — اكتب اسم الوصفة وخاماتها');
        if (get(`SELECT COUNT(*) AS n ${WAITING} AND by=?`, user().name).n + added.length > 50) fail('ليك 50 وصفة مستنية الموافقة — استنى لما تتراجع');
        const names = units();
        for (const a of added) {
          run('INSERT INTO recipe_forms (name, name_en, category, price, items, at, by) VALUES (?,?,?,?,?,?,?)', a.name, a.nameEn, a.category, a.price,
            JSON.stringify(a.rows.map((r) => ({ id: r.ingredientId, qty: r.qty, unit: names.get(r.ingredientId).unit }))), stamp(), user().name);
        }
        log('إرسال فورم وصفة', added.map((a) => a.name).join('، '));
        return { sent: added.length };
      })],
      // waiting: لمين يقدر يوافق بس
      recipeForms: [ANY, () => ({
        mine: all('SELECT * FROM recipe_forms WHERE by=? ORDER BY id DESC LIMIT 30', user().name).map(shown),
        waiting: on('recipes') ? all(`SELECT * ${WAITING} ORDER BY id`).map(shown) : null,
      })],
      decideRecipeForm: ['accountant', ({ id, ok, price, category, reason }) => tx(db, () => {
        const f = get(`SELECT * ${WAITING} AND id=?`, Number(id) || 0) || fail('الوصفة دي اتراجعت خلاص — حدّث الصفحة');
        const why = String(reason || '').trim().slice(0, 200);
        if (!ok && !why) fail('اكتب سبب الرفض');
        let product = null;
        let cost = f.price;
        if (ok) {
          if (String(price ?? '').trim() === '') fail('اكتب سعر البيع');
          cost = amountOf(price, 'السعر');
          const names = units();
          const rows = JSON.parse(f.items).map((i) => {
            const g = names.get(i.id);
            if (g && g.unit !== i.unit) fail(`وحدة ${g.name} اتغيرت من ${i.unit} لـ ${g.unit} بعد ما الفورم اتبعتت — ارفضها واطلب فورم جديدة`);
            return { ingredientId: i.id, qty: i.qty };
          });
          product = createRecipe({ name: f.name, nameEn: f.name_en, category: String(category || '').trim() || f.category, price: cost, rows, sweet: { types: [] } });
        }
        run('UPDATE recipe_forms SET status=?, price=?, category=?, decided_by=?, decided_at=?, reason=?, product_id=? WHERE id=?', ok ? 'approved' : 'rejected', cost, (ok && String(category || '').trim()) || f.category, user().name, stamp(), ok ? null : why, product, f.id);
        log(ok ? 'موافقة على فورم وصفة' : 'رفض فورم وصفة', `${f.name} — بعتها ${f.by}${ok ? '' : ` — ${why}`}`);
      })],
    },
  };
};
