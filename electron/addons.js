// الإضافات: كل إضافة منتج بسعرها وخاماتها (أو من غير خامات زي الواي فاي).
// بتتضاف مع المنتجات أو الأقسام اللي صاحب الكافيه يختارها، أو على الأوردر لوحدها
const { MENU_ORDER } = require('./menu');
const SECTION = 'إضافات';
const MAX_KINDS = 10;
const MAX_EACH = 5;
const flat = (v) => String(v ?? '').replace(/[أإآ]/g, 'ا').replace(/\s+/g, ' ').trim();

module.exports = ({ db, all, get, run, log, fail, tx, amountOf, priceFor, resolve, saveRecipe, hasSizes, deleteProduct }) => {
  const is = (id) => !!get('SELECT 1 FROM addons WHERE product_id=?', Number(id));
  // متوقفة = مبتظهرش مع أي منتج ولا على الأوردر
  const open = (id) => !!get('SELECT 1 FROM addons WHERE product_id=? AND stopped=0', Number(id));
  // خدمة زي الواي فاي: مبتتكتبش في تيكت المطبخ
  const quiet = (id) => !!id && !!get('SELECT 1 FROM addons WHERE product_id=? AND kitchen=0', Number(id));
  const rows = () => all(`SELECT products.*, (SELECT a.kitchen FROM addons a WHERE a.product_id=products.id) AS kitchen, (SELECT a.stopped FROM addons a WHERE a.product_id=products.id) AS stopped
    FROM products WHERE id IN (SELECT product_id FROM addons) ORDER BY ${MENU_ORDER}`);

  // الإضافات اللي بتظهر مع كل منتج: بقسمه أو باسمه هو. الأحجام كلها زي المنتج الأساسي
  function offers() {
    const list = rows().filter((a) => !a.stopped);
    const bySection = new Map(); const byProduct = new Map();
    for (const t of all('SELECT addon_id, kind, ref FROM addon_targets')) { const m = t.kind === 'section' ? bySection : byProduct; m.set(t.ref, new Set([...(m.get(t.ref) || []), t.addon_id])); }
    const ids = new Set(list.map((a) => a.id));
    return { list, of: (p) => (ids.has(p.id) ? [] : list.filter((a) => bySection.get(p.category)?.has(a.id) || byProduct.get(String(p.size_of || p.id))?.has(a.id)).map((a) => a.id)) };
  }

  // اللي الكاشير أو الزبون اختاره مع الصنف: [{ id, n }] ← بالاسم والسعر الحالي
  function pick(p, wanted) {
    const list = (Array.isArray(wanted) ? wanted : []).filter((x) => x && Number(x.n ?? 1) !== 0);
    if (!list.length) return [];
    if (list.length > MAX_KINDS) fail(`أقصى عدد للإضافات ${MAX_KINDS} أنواع مع الصنف الواحد`);
    const can = new Set(offers().of(p));
    const seen = new Set();
    return list.map((x) => {
      const id = Number(x.id);
      const n = Number(x.n ?? 1);
      const a = get('SELECT * FROM products WHERE id=?', id);
      if (!a || !can.has(id) || seen.has(id)) fail(`${a ? `"${a.name}"` : 'الإضافة دي'} مش متاحة مع ${p.name} — حدّث الصفحة`);
      seen.add(id);
      if (!Number.isInteger(n) || n < 1 || n > MAX_EACH) fail(`${a.name}: العدد من 1 لـ ${MAX_EACH}`);
      return { id, name: a.name, price: a.price > 0 ? priceFor(a) : 0, n };
    });
  }
  const put = (orderId, itemId, qty, list, sent = 0) => list.map((a) => Number(run("INSERT INTO order_items (order_id, product_id, name, price, qty, options, sent, for_item) VALUES (?,?,?,?,?,'',?,?)", orderId, a.id, a.name, a.price, a.n * qty, sent, itemId).lastInsertRowid));
  const kids = (itemId) => all('SELECT * FROM order_items WHERE for_item=? ORDER BY id', itemId);
  // كل إضافة ليها عدد لكل واحد من الصنف، فلما عدد الصنف يتغير بتتغير معاه
  const scale = (item, qty) => { for (const k of kids(item.id)) { if (qty) run('UPDATE order_items SET qty=? WHERE id=?', (k.qty / item.qty) * qty, k.id); else run('DELETE FROM order_items WHERE id=?', k.id); } };
  const part = (item, qty) => kids(item.id).map((k) => ({ ...k, qty: (k.qty / item.qty) * qty }));
  const key = (list) => list.map((a) => `${a.id}x${a.n}`).sort().join();
  const keyOf = (item) => key(kids(item.id).map((k) => ({ id: k.product_id, n: k.qty / item.qty })));

  const targetsOf = (id) => { const t = all('SELECT kind, ref FROM addon_targets WHERE addon_id=?', id); return { sections: t.filter((x) => x.kind === 'section').map((x) => x.ref), products: t.filter((x) => x.kind === 'product').map((x) => Number(x.ref)) }; };
  function setTargets(id, { sections = [], products = [] }) {
    const known = new Set(all('SELECT DISTINCT category AS c FROM products').map((r) => r.c));
    run('DELETE FROM addon_targets WHERE addon_id=?', id);
    for (const s of new Set(sections.map(String))) { if (!known.has(s)) fail(`قسم ${s} مش موجود — حدّث الصفحة`); run("INSERT INTO addon_targets VALUES (?,'section',?)", id, s); }
    for (const ref of new Set(products.map(Number))) {
      const p = get('SELECT id, category, size_of FROM products WHERE id=?', ref) || fail('المنتج مش موجود');
      if (is(p.id) || sections.includes(p.category)) continue; // القسم كله متعلّم
      run("INSERT OR IGNORE INTO addon_targets VALUES (?,'product',?)", id, String(p.size_of || p.id));
    }
  }
  const where = (id) => { const t = targetsOf(id); return [...t.sections, ...(t.products.length ? [`${t.products.length} منتج`] : [])].join('، ') || 'على الأوردر لوحدها بس'; };
  const addon = (id) => { if (!is(id)) fail('الإضافة مش موجودة — حدّث الصفحة'); return get('SELECT * FROM products WHERE id=?', Number(id)); };

  return {
    is, open, quiet, pick, put, kids, part, scale, key, keyOf,
    // للبيع والمنيو: الإضافات الشغالة، وأرقام اللي مع كل منتج
    forMenu: (en) => { const o = offers(); return { of: o.of, list: o.list.map((a) => ({ id: a.id, name: a.name, nameEn: a.name_en || en[a.name] || '', price: a.price > 0 ? priceFor(a) : 0 })) }; },
    renameSection: (was, now) => run("UPDATE OR REPLACE addon_targets SET ref=? WHERE kind='section' AND ref=?", now, was),
    forget: (id) => { run('DELETE FROM addons WHERE product_id=?', id); run("DELETE FROM addon_targets WHERE addon_id=? OR (kind='product' AND ref=?)", id, String(id)); },
    handlers: {
      addonSetup: ['accountant', () => ({
        rows: rows().map((a) => ({ id: a.id, name: a.name, nameEn: a.name_en || '', price: a.price, inMenu: !!a.active, kitchen: !!a.kitchen, on: !a.stopped, category: a.category, ...targetsOf(a.id),
          recipe: all('SELECT ingredient_id AS ingredientId, qty FROM recipes WHERE product_id=? ORDER BY rowid', a.id),
          cost: get('SELECT COALESCE(SUM(r.qty*i.unit_cost),0) AS v FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=?', a.id).v })),
        sections: [...new Set(all(`SELECT category FROM products WHERE id NOT IN (SELECT product_id FROM addons) ORDER BY ${MENU_ORDER}`).map((p) => p.category))],
        products: all(`SELECT id, COALESCE(size_title, name) AS name, category, price FROM products WHERE size_of IS NULL AND id NOT IN (SELECT product_id FROM addons) ORDER BY ${MENU_ORDER}`),
        ingredients: all('SELECT id, name, unit, unit_cost FROM ingredients WHERE gone=0 ORDER BY name'),
        home: resolve(SECTION),
      })],
      // إضافة جديدة أو تعديل واحدة. rows: خاماتها (فاضية = مبتخصمش من المخزن زي الواي فاي)
      saveAddon: ['accountant', ({ id, name, nameEn, price, inMenu, kitchen = true, on = true, sections, products, rows: recipe }) => tx(db, () => {
        const clean = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 60) || fail('اكتب اسم الإضافة');
        const twin = all('SELECT id, name FROM products').find((p) => p.id !== Number(id || 0) && flat(p.name) === flat(clean));
        if (twin) fail(is(twin.id) ? `في إضافة تانية اسمها "${twin.name}"` : `في منتج اسمه "${twin.name}" — اختاره من «منتج موجود يبقى إضافة»`);
        const cost = amountOf(price || 0, 'السعر');
        const was = id ? addon(id) : null;
        const at = was ? was.id : Number(run('INSERT INTO products (name, category, price, active, pack_group) VALUES (?,?,?,0,0)', clean, resolve(SECTION), cost).lastInsertRowid);
        run('UPDATE products SET name=?, name_en=?, price=?, active=? WHERE id=?', clean, String(nameEn || '').trim().slice(0, 60), cost, inMenu ? 1 : 0, at);
        run('INSERT INTO addons (product_id, kitchen, stopped) VALUES (?,?,?) ON CONFLICT(product_id) DO UPDATE SET kitchen=excluded.kitchen, stopped=excluded.stopped', at, kitchen ? 1 : 0, on ? 0 : 1);
        if (recipe) { if (recipe.length) saveRecipe({ productId: at, rows: recipe }); else run('DELETE FROM recipes WHERE product_id=?', at); }
        if (sections || products) setTargets(at, { sections, products });
        log(was ? 'تعديل إضافة' : 'إضافة جديدة', `${was && was.name !== clean ? `${was.name} ← ` : ''}${clean}: ${cost || 'مجانا'}${on ? '' : ' (متوقفة)'} — مع: ${where(at)}`);
        return at;
      })],
      // منتجات موجودة تبقى إضافات بسعرها ووصفتها زي ما هي. hide: متظهرش كمان كصنف لوحدها في المنيو
      addAddons: ['accountant', ({ ids = [], hide }) => tx(db, () => {
        const list = [...new Set(ids.map(Number))].map((id) => get('SELECT id, name, size_of FROM products WHERE id=?', id) || fail('المنتج مش موجود'));
        if (!list.length) fail('اختار منتج واحد على الأقل');
        for (const p of list) {
          if (p.size_of || hasSizes(p.id)) fail(`"${p.name}" ليه أحجام — الإضافة بتكون منتج واحد`);
          run('INSERT OR IGNORE INTO addons (product_id) VALUES (?)', p.id);
          if (hide) run('UPDATE products SET active=0 WHERE id=?', p.id);
          run("DELETE FROM addon_targets WHERE kind='product' AND ref=?", String(p.id));
        }
        log('منتجات بقت إضافات', list.map((p) => p.name).join('، ').slice(0, 400));
        return list.length;
      })],
      // كذا إضافة مرة واحدة تظهر مع نفس الأقسام والمنتجات
      saveAddonTargets: ['accountant', ({ ids = [], sections = [], products = [] }) => tx(db, () => {
        const list = [...new Set(ids.map(Number))].map(addon);
        if (!list.length) fail('اختار إضافة واحدة على الأقل');
        for (const a of list) setTargets(a.id, { sections, products });
        log('الإضافات مع المنتجات', `${list.map((a) => a.name).join('، ')} — مع: ${where(list[0].id)}`.slice(0, 400));
      })],
      // ترجع منتج عادي، أو تتمسح خالص لو عمرها ما اتباعت
      removeAddon: ['accountant', ({ id, wipe }) => tx(db, () => {
        const a = addon(id);
        run('DELETE FROM addons WHERE product_id=?', a.id);
        run('DELETE FROM addon_targets WHERE addon_id=?', a.id);
        if (wipe) deleteProduct({ id: a.id });
        else log('شيل من الإضافات', a.name);
      })],
    },
  };
};
