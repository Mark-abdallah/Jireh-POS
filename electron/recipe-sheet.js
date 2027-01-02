// شيت الوصفات: يطلع إكسيل، ويرجع بعد التعديل أو بوصفات جديدة. كل خامة في سطر.
// وممكن وصفة واحدة تطلع نسخة: تتغيّر في الملف وترجع وصفة جديدة بنفس تحلية ولبن وتغليف الأصلية.
// الملف بيغيّر المكونات وكمياتها بس، والاسم والقسم والسعر للوصفة الجديدة. الوصفة اللي مش في الملف مبتتلمسش
const { simple } = require('./plain-text');

const key = (v) => simple(String(v ?? '')).trim().replace(/\s+/g, ' ').toLowerCase();
const digits = (v) => String(v ?? '').trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace('٫', '.');
const number = (v) => (digits(v) === '' ? NaN : Number(digits(v)));
const round = (n) => Math.round(n * 1e6) / 1e6;

module.exports = ({ all, run, log, tx, db, fail, backOffice, extras }) => {
  // الاسم زي ما هو الأول، وبعدها من غير همزات (ملفات البرنامج بتطلع من غيرها)
  const finder = (list) => {
    const exact = new Map(list.map((x) => [x.name.trim(), x]));
    const loose = new Map(); for (const x of list) loose.set(key(x.name), loose.has(key(x.name)) ? null : x);
    return (name) => exact.get(String(name ?? '').trim()) || loose.get(key(name));
  };
  const linesOf = () => {
    const by = new Map();
    for (const r of all('SELECT product_id, ingredient_id AS id, qty FROM recipes ORDER BY rowid')) {
      if (!by.has(r.product_id)) by.set(r.product_id, new Map());
      const mine = by.get(r.product_id); mine.set(r.id, round((mine.get(r.id) || 0) + r.qty));
    }
    return by;
  };

  // id: وصفة واحدة علشان تتعمل منها وصفة جديدة، ومن غيره كل الوصفات
  // form: فورم فاضية بآخر الخامات المتاحة
  const sheet = ({ id: only, form = false } = {}) => {
    const ings = new Map(all('SELECT id, name, unit FROM ingredients').map((i) => [i.id, i]));
    const lines = linesOf();
    const products = backOffice.kitchenData[1]().products;
    const wanted = form ? [] : only ? products.filter((p) => p.id === Number(only)) : products;
    if (!wanted.length && only && !form) fail('المنتج مش موجود — حدّث الصفحة');
    return {
      copy: !!only && !form,
      form: !!form,
      categories: [...new Set(products.map((p) => p.category).filter(Boolean))],
      recipes: wanted.map((p) => ({ id: p.id, name: p.name, nameEn: p.nameEn, category: p.category, price: p.price,
        items: [...(lines.get(p.id) || [])].filter(([id]) => ings.has(id)).map(([id, qty]) => [ings.get(id).name, qty, ings.get(id).unit]) })),
      ingredients: all('SELECT name, unit FROM ingredients WHERE gone=0 ORDER BY name'),
    };
  };

  // recipes: [{ row, id, name, nameEn, category, price, like (الوصفة المنسوخة منها), items: [[الخامة, الكمية, الوحدة, السطر]] }]
  function plan(recipes) {
    if (!Array.isArray(recipes) || !recipes.length) fail('مفيش وصفات في الملف');
    const products = all('SELECT id, name FROM products');
    const byId = new Map(products.map((p) => [p.id, p]));
    const product = finder(products);
    const ingredient = finder(all('SELECT id, name, unit FROM ingredients WHERE gone=0'));
    const lines = linesOf();
    const out = { added: [], changed: [], same: 0, problems: [] };
    const seen = new Set();
    for (const r of recipes) {
      const name = String(r.name ?? '').trim();
      const wrong = (row, why) => out.problems.push({ row, name: name || '—', why });
      const before = out.problems.length;
      const numbered = byId.get(Number(r.id));
      const found = numbered && key(numbered.name) === key(name) ? numbered : product(name);
      if (!name) { wrong(r.row, 'اكتب اسم المنتج'); continue; }
      const like = r.like ? product(r.like) : null;
      if (r.like && found) { wrong(r.row, found === like ? 'ده اسم الوصفة الأصلية. اكتب اسم الوصفة الجديدة' : 'في وصفة في البرنامج بالاسم ده. اكتب اسم تاني'); continue; }
      if (r.form && found) { wrong(r.row, 'في وصفة في البرنامج بالاسم ده. اكتب اسم تاني'); continue; }
      if (!found && r.id) { wrong(r.row, 'الاسم مش موجود في البرنامج. لو دي وصفة جديدة، سيب خانة الكود فاضية'); continue; }
      const mark = found ? `#${found.id}` : key(name);
      if (seen.has(mark)) { wrong(r.row, 'المنتج مكرر في الملف'); continue; }
      seen.add(mark);
      const rows = new Map();
      for (const [ing, qty, unit, row] of r.items || []) {
        const g = ingredient(ing);
        if (!g) { wrong(row, `الخامة «${ing || '—'}» مش موجودة. ضيفها الأول أو صحّح اسمها`); continue; }
        if (rows.has(g.id)) { wrong(row, `${g.name} مكتوبة مرتين في نفس الوصفة`); continue; }
        if (unit && key(unit) !== key(g.unit)) { wrong(row, `وحدة ${g.name} في البرنامج ${g.unit}، وفي الملف ${unit}`); continue; }
        const n = number(qty);
        if (!(n > 0 && n <= 100000)) { wrong(row, `كمية ${g.name} لازم تكون رقم أكبر من صفر`); continue; }
        rows.set(g.id, round(n));
      }
      const old = (found && lines.get(found.id)) || new Map();
      if (!rows.size && out.problems.length === before) {
        if (found && !old.size) { out.same += 1; continue; }
        wrong(r.row, 'مفيش خامات مكتوبة للوصفة دي');
      }
      const price = number(r.price);
      if (!found) {
        if (!String(r.nameEn ?? '').trim()) wrong(r.row, 'وصفة جديدة: اكتب الاسم بالإنجليزي');
        if (!String(r.category ?? '').trim()) wrong(r.row, 'وصفة جديدة: اكتب القسم');
        if (!(price >= 0 && price <= 1000000)) wrong(r.row, 'وصفة جديدة: اكتب سعر البيع');
      }
      if (out.problems.length > before) continue; // وصفة فيها غلطة مبتتسجلش ناقصة
      const list = [...rows].map(([ingredientId, qty]) => ({ ingredientId, qty }));
      if (!found) { out.added.push({ name, nameEn: String(r.nameEn).trim(), category: String(r.category).trim(), price, like: like?.id, rows: list }); continue; }
      if (rows.size === old.size && list.every((x) => old.get(x.ingredientId) === x.qty)) { out.same += 1; continue; }
      out.changed.push({ id: found.id, name: found.name, rows: list,
        plus: list.filter((x) => !old.has(x.ingredientId)).length, minus: [...old.keys()].filter((id) => !rows.has(id)).length,
        qty: list.filter((x) => old.has(x.ingredientId) && old.get(x.ingredientId) !== x.qty).length });
    }
    return out;
  }

  return {
    recipeSheet: ['accountant', sheet],
    // مراجعة من غير حفظ
    checkRecipes: ['accountant', ({ recipes } = {}) => {
      const { added, changed, same, problems } = plan(recipes);
      return { added: added.map((a) => ({ name: a.name, category: a.category, price: a.price, count: a.rows.length })), changed: changed.map(({ rows, ...c }) => c), same, problems };
    }],
    importRecipes: ['accountant', ({ recipes } = {}) => tx(db, () => {
      const { added, changed } = plan(recipes);
      if (!added.length && !changed.length) fail('مفيش حاجة جديدة في الملف تتسجل');
      for (const c of changed) backOffice.saveRecipe[1]({ productId: c.id, rows: c.rows });
      for (const { like, ...a } of added) {
        const id = backOffice.createRecipe[1]({ ...a, sweet: { types: [] } });
        if (!like) continue;
        run('UPDATE products SET (sweet_choice, sweet_kind, pack_group, pack_own) = (SELECT sweet_choice, sweet_kind, pack_group, pack_own FROM products WHERE id=?) WHERE id=?', like, id);
        run('DELETE FROM product_sweets WHERE product_id=?', id);
        run('DELETE FROM product_packs WHERE product_id=?', id);
        extras().sweet.copy(like, id, 1);
        extras().milk.copyLike(like, id);
        run('INSERT INTO product_packs (product_id, place, ingredient_id, qty, once) SELECT ?, place, ingredient_id, qty, once FROM product_packs WHERE product_id=?', id, like);
      }
      log('استيراد وصفات من إكسيل', `${added.length} جديدة، ${changed.length} اتعدلت`);
      return { added: added.length, changed: changed.length };
    })],
  };
};
