// أحجام المنتج: كل حجم منتج لوحده بسعره ووصفته وكوبايته، ومربوط بالمنتج الأساسي في size_of. والأساسي نفسه حجم من الأحجام
// علشان كده المخزن والتكلفة والتغليف والتقارير ماشيين عليه زي أي منتج
const flat = (v) => String(v ?? '').replace(/[أإآ]/g, 'ا').replace(/\s+/g, ' ').trim();
const CUP = /^(كوب|أكواب|اكواب)/;
const MAX = 8;

module.exports = ({ db, all, get, run, log, fail, tx, amountOf, isPack, isAddon, names, copySweet }) => {
  const product = (id) => get('SELECT * FROM products WHERE id=?', Number(id)) || fail('المنتج مش موجود');
  const leadOf = (id) => { const p = product(id); return p.size_of ? product(p.size_of) : p; };
  const kidsOf = (id) => all('SELECT * FROM products WHERE size_of=? ORDER BY COALESCE(size_sort,0), id', id);
  const titleOf = (lead) => lead.size_title || lead.name;
  const enOf = (p) => p.name_en || names()[p.name] || '';
  const titleEnOf = (lead) => (lead.size_title ? lead.size_title_en : enOf(lead)) || '';
  const cupsOf = (productId) => all('SELECT i.id, i.name FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=? ORDER BY r.rowid', productId).filter((i) => CUP.test(i.name));

  // اسم الحجم بيتكتب جنب الصنف لو اسم المنتج نفسه مش بيقوله
  const label = (p) => (p.size_name && !` ${flat(p.name)} `.includes(` ${flat(p.size_name)} `) ? p.size_name : null);

  // المنتجات بأحجامها للبيع ومنيو العميل: كل الأحجام في كارت واحد باسم المنتج
  function nest(products, en) {
    const leads = new Map(all('SELECT id, name, name_en, size_title, size_title_en FROM products WHERE id IN (SELECT size_of FROM products WHERE size_of IS NOT NULL)').map((l) => [l.id, l]));
    if (!leads.size) return products;
    const groups = new Map();
    for (const p of products) { const key = p.size_of || p.id; groups.set(key, [...(groups.get(key) || []), p]); }
    return [...groups].map(([id, list]) => {
      const priced = list.filter((p) => p.price > 0);
      if (priced.length < 2) return priced[0] || list[0]; // حجم واحد بس شغال: منتج عادي
      const lead = leads.get(id);
      const title = titleOf(lead);
      return { ...priced[0], id, name: title, name_en: (lead.size_title ? lead.size_title_en : lead.name_en) || en[title] || en[lead.name] || '', shown: Math.min(...priced.map((p) => p.shown)),
        sizes: priced.map((p) => ({ ...p, size: p.size_name || p.name, sizeEn: p.size_name_en || en[p.size_name] || '' })) };
    });
  }

  // القسم واحد لكل الأحجام
  const sync = () => run('UPDATE products SET category=(SELECT q.c FROM (SELECT id AS i, category AS c FROM products) q WHERE q.i=size_of) WHERE size_of IS NOT NULL');
  // آخر حجم اتشال: الأساسي يرجع منتج عادي
  const tidy = () => run('UPDATE products SET size_name=NULL, size_name_en=NULL, size_title=NULL, size_title_en=NULL, size_sort=NULL WHERE size_of IS NULL AND size_name IS NOT NULL AND id NOT IN (SELECT size_of FROM products WHERE size_of IS NOT NULL)');

  const nameFree = (name, id) => {
    const other = all('SELECT id, name FROM products').find((x) => x.id !== id && flat(x.name) === flat(name));
    if (other) fail(`في منتج تاني اسمه "${other.name}" — غيّر اسم الحجم، أو اختاره من «منتج موجود يبقى حجم»`);
  };
  // الاسم اللي البرنامج كتبه للحجم (اسم المنتج + الحجم) بيتغير مع تغيير اسم المنتج أو الحجم. واللي ليه اسمه الخاص بيفضل
  function rename(kid, was, now) {
    if (flat(kid.name) !== flat(`${was.title} ${was.size}`)) return;
    const name = `${now.title} ${now.size}`;
    if (name !== kid.name) { nameFree(name, kid.id); run('UPDATE products SET name=? WHERE id=?', name, kid.id); }
    if ((kid.name_en || '') === `${was.titleEn} ${was.sizeEn}`.trim()) run('UPDATE products SET name_en=? WHERE id=?', now.titleEn && now.sizeEn ? `${now.titleEn} ${now.sizeEn}` : '', kid.id);
  }
  // اسم المنتج الأساسي اتغير من شاشة المنتج
  function followLead(was, now) {
    if (was.size_title) return;
    for (const kid of kidsOf(now.id)) rename(kid, { title: was.name, titleEn: enOf(was), size: kid.size_name, sizeEn: kid.size_name_en || '' }, { title: now.name, titleEn: enOf(now), size: kid.size_name, sizeEn: kid.size_name_en || '' });
  }

  // كوباية الحجم: مكان الكوباية اللي في وصفته
  function setCup(productId, cupId) {
    const now = cupsOf(productId);
    if (cupId === undefined || cupId === '' || (now[0]?.id ?? 0) === Number(cupId || 0)) return;
    const cup = Number(cupId) ? get('SELECT id, name FROM ingredients WHERE id=?', Number(cupId)) : null;
    if (Number(cupId) && (!cup || !CUP.test(cup.name))) fail('اختار الكوباية من القايمة');
    for (const c of now) run('DELETE FROM recipes WHERE product_id=? AND ingredient_id=?', productId, c.id);
    if (cup) run('INSERT INTO recipes VALUES (?,?,1)', productId, cup.id);
  }

  // حجم جديد: نسخة من الأساسي، والمكونات بتتضرب في النسبة والتغليف زي ما هو
  function create(lead, row, name, nameEn, factor) {
    nameFree(name, 0);
    const id = Number(run('INSERT INTO products (name, name_en, category, price, active, sweet_choice, sweet_kind, milk_choice, pack_group, pack_own, size_of) VALUES (?,?,?,?,1,?,?,?,?,?,?)',
      name, nameEn, lead.category, row.price, lead.sweet_choice, lead.sweet_kind, lead.milk_choice, lead.pack_group, lead.pack_own, lead.id).lastInsertRowid);
    for (const r of all('SELECT r.qty, i.* FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=? ORDER BY r.rowid', lead.id)) {
      run('INSERT INTO recipes VALUES (?,?,?)', id, r.id, isPack(r) ? r.qty : Math.round(r.qty * factor * 10000) / 10000);
    }
    copySweet(lead.id, id, factor);
    run('INSERT INTO product_packs (product_id, place, ingredient_id, qty, once) SELECT ?, place, ingredient_id, qty, once FROM product_packs WHERE product_id=?', id, lead.id);
    return id;
  }

  const handlers = {
    // أحجام المنتج، والكوبايات اللي ينفع يتحط فيها، والمنتجات الموجودة اللي ينفع تبقى حجم منه
    productSizes: ['accountant', ({ id }) => {
      const lead = leadOf(id);
      const kids = kidsOf(lead.id);
      return {
        id: lead.id, name: lead.name, title: titleOf(lead), titleEn: titleEnOf(lead), category: lead.category,
        rows: (kids.length ? [lead, ...kids].sort((a, b) => (a.size_sort ?? 0) - (b.size_sort ?? 0) || a.id - b.id) : []).map((p) => ({ id: p.id, name: p.name, size: p.size_name || '', sizeEn: p.size_name_en || '', price: p.price, active: !!p.active, cup: cupsOf(p.id)[0]?.id || '', lines: get('SELECT COUNT(*) AS n FROM recipes WHERE product_id=?', p.id).n })),
        cup: cupsOf(lead.id)[0]?.id || '', price: lead.price,
        cups: all('SELECT id, name FROM ingredients WHERE gone=0 ORDER BY name').filter((i) => CUP.test(i.name)),
        others: all(`SELECT id, name, name_en AS nameEn, category, price FROM products WHERE size_of IS NULL AND id<>? AND id NOT IN (SELECT size_of FROM products WHERE size_of IS NOT NULL) AND id NOT IN (SELECT product_id FROM addons) ORDER BY category<>?, category, name`, lead.id, lead.category)
          .map((o) => ({ ...o, cup: cupsOf(o.id)[0]?.id || '' })),
      };
    }],
    // rows بترتيب ظهورهم. id: حجم موجود، from: منتج موجود يبقى حجم، ومن غيرهم: حجم جديد بنسبة من وصفة الأساسي. واللي مش في القايمة بيرجع منتج لوحده
    saveSizes: ['accountant', ({ id, title, titleEn, rows = [] }) => tx(db, () => {
      const lead = leadOf(id);
      if (isAddon(lead.id)) fail(`"${lead.name}" متسجل إضافة — الأحجام للمنتجات بس`);
      const kids = kidsOf(lead.id);
      if (rows.length && !rows.some((r) => Number(r.id) === lead.id)) fail(`"${lead.name}" هو المنتج الأساسي — لازم يفضل حجم منهم`);
      if (rows.length > MAX) fail(`أقصى عدد للأحجام ${MAX}`);
      const list = rows.length < 2 ? [] : rows;
      const seen = new Set();
      const clean = list.map((r, i) => {
        const size = String(r.size || '').trim().replace(/\s+/g, ' ').slice(0, 30) || fail('اكتب اسم كل حجم (صغير، وسط، كبير…)');
        if (seen.has(flat(size))) fail(`حجم ${size} مكرر`);
        seen.add(flat(size));
        const price = amountOf(r.price, `سعر حجم ${size}`);
        if (!price) fail(`اكتب سعر حجم ${size}`);
        return { ...r, size, sizeEn: String(r.sizeEn || '').trim().slice(0, 30), price, sort: i + 1 };
      });
      const was = { title: titleOf(lead), titleEn: titleEnOf(lead) };
      const now = { title: String(title || '').trim().replace(/\s+/g, ' ').slice(0, 60) || was.title, titleEn: String(titleEn ?? was.titleEn).trim().slice(0, 60) };
      const own = flat(now.title) === flat(lead.name);
      const keep = new Set([lead.id]);
      for (const r of clean) {
        if (r.id) {
          const p = [lead, ...kids].find((x) => x.id === Number(r.id)) || fail('الحجم مش موجود — حدّث الصفحة');
          if (p.id !== lead.id) rename(p, { ...was, size: p.size_name, sizeEn: p.size_name_en || '' }, { ...now, size: r.size, sizeEn: r.sizeEn });
          r.at = p.id;
        } else if (r.from) {
          const p = product(r.from);
          if (p.size_of || kidsOf(p.id).length || p.id === lead.id) fail(`"${p.name}" حجم في منتج تاني — شيله منه الأول`);
          if (isAddon(p.id)) fail(`"${p.name}" متسجل إضافة — مينفعش يبقى حجم`);
          run('UPDATE products SET size_of=? WHERE id=?', lead.id, p.id);
          run("DELETE FROM addon_targets WHERE kind='product' AND ref=?", String(p.id)); // الإضافات بتتحدد على المنتج الأساسي
          r.at = p.id;
        } else {
          const factor = r.factor === undefined || r.factor === '' ? 1 : Number(r.factor);
          if (!(factor >= 0.1 && factor <= 10)) fail(`كمية المكونات في حجم ${r.size}: اكتب نسبة من 0.1 لـ 10 من الأساسي`);
          r.at = create(lead, r, `${now.title} ${r.size}`, now.titleEn && r.sizeEn ? `${now.titleEn} ${r.sizeEn}` : '', factor);
        }
        keep.add(r.at);
        setCup(r.at, r.cup);
        run('UPDATE products SET size_name=?, size_name_en=?, size_sort=?, price=?, active=? WHERE id=?', r.size, r.sizeEn, r.sort, r.price, r.active === undefined || r.active ? 1 : 0, r.at);
      }
      const left = kids.filter((k) => !keep.has(k.id));
      for (const k of left) run('UPDATE products SET size_of=NULL, size_name=NULL, size_name_en=NULL, size_sort=NULL WHERE id=?', k.id);
      run('UPDATE products SET size_title=?, size_title_en=? WHERE id=?', clean.length && !own ? now.title : null, clean.length && !own ? now.titleEn : null, lead.id);
      if (own && now.titleEn !== enOf(lead)) run('UPDATE products SET name_en=? WHERE id=?', now.titleEn, lead.id);
      sync(); tidy();
      log('أحجام منتج', `${now.title}: ${clean.length ? clean.map((r) => `${r.size} ${r.price}`).join('، ') : 'من غير أحجام'}${left.length ? ` — رجع لوحده: ${left.map((k) => k.name).join('، ')}` : ''}`);
      return { id: lead.id, count: clean.length };
    })],
  };

  return { label, nest, sync, tidy, followLead, leadId: (p) => p.size_of || p.id, hasSizes: (id) => !!get('SELECT 1 FROM products WHERE size_of=?', id), handlers };
};
