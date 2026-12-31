// ترتيب المنيو وأقسامه. القسم اسمه مكتوب في المنتج نفسه، وmenu_sections فيها ترتيبه واسمه الإنجليزي (وبتسمح بقسم لسه فاضي)
// اللي ملوش ترتيب بييجي في الآخر بالأبجدي، فالمنيو اللي عمره ما اترتب بيفضل زي ما هو
// أحجام المنتج بتيجي ورا بعض في مكان المنتج الأساسي
const lead = (col) => `(SELECT q.${col} FROM (SELECT id AS qid, sort AS qsort, name AS qname FROM products) q WHERE q.qid=COALESCE(size_of, id))`;
const MENU_ORDER = `COALESCE((SELECT m.sort FROM menu_sections m WHERE m.name=category), 1000000), category, COALESCE(${lead('qsort')}, 1000000), ${lead('qname')}, COALESCE(size_sort, 0), name`;
const flat = (v) => String(v ?? '').replace(/[أإآ]/g, 'ا').replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ').trim();

module.exports = ({ db, all, get, run, log, fail, tx, amountOf, names, sizes, addons }) => {
  const sections = () => {
    const rows = all('SELECT name, name_en, sort FROM menu_sections');
    const known = new Map(rows.map((r) => [r.name, r]));
    const en = names();
    const used = new Map(all('SELECT category, COUNT(*) AS n FROM products WHERE size_of IS NULL GROUP BY category').map((r) => [r.category, r.n]));
    return [...new Set([...known.keys(), ...used.keys()])]
      .map((name) => ({ name, nameEn: known.get(name)?.name_en || en[name] || '', sort: known.get(name)?.sort ?? 1000000, count: used.get(name) || 0 }))
      .sort((a, b) => a.sort - b.sort || (a.name < b.name ? -1 : 1))
      .map(({ sort, ...s }) => s);
  };
  // «اسبريسو» و«إسبريسو» نفس القسم: الشاشة بتعرض الأسماء من غير همزات
  const same = (name) => sections().find((s) => flat(s.name) === flat(name))?.name;
  const resolve = (name) => same(name) || String(name || '').trim() || same('أخرى') || 'أخرى';
  const setEn = (name, en) => run('INSERT INTO menu_sections (name, name_en) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET name_en=excluded.name_en', name, String(en || '').trim().slice(0, 60));

  return {
    resolve,
    handlers: {
      // كل المنتجات حتى المخفية، بترتيب المنيو
      menuLayout: ['accountant', () => {
        const en = names();
        return { sections: sections(), products: all(`SELECT id, name, name_en, category, price, active, sweet_choice, size_of, size_name, size_title,
          id IN (SELECT product_id FROM addons) AS addon,
          EXISTS(SELECT 1 FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=products.id AND i.sweetener_dose>0) AS sweetened FROM products ORDER BY ${MENU_ORDER}`).map((p) => ({ ...p, name_en: en[p.name] || '' })) };
      }],
      saveMenuOrder: ['accountant', ({ sections: order = [], products = [] }) => tx(db, () => {
        const known = new Set(sections().map((s) => s.name));
        order.filter((n) => known.has(n)).forEach((n, i) => run('INSERT INTO menu_sections (name, sort) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET sort=excluded.sort', n, i + 1));
        products.forEach((id, i) => run('UPDATE products SET sort=? WHERE id=?', i + 1, Number(id)));
        log('ترتيب المنيو', order.join('، ').slice(0, 300));
      })],
      // was: اسم القسم الحالي لو بنعدّله. productIds: منتجات موجودة تتنقل له. items: منتجات جديدة تتعمل فيه
      saveSection: ['accountant', ({ was, name, nameEn, productIds = [], items = [] }) => tx(db, () => {
        const current = was ? sections().find((s) => s.name === was)?.name || fail('القسم مش موجود') : null;
        const typed = String(name || '').trim().slice(0, 60) || fail('اكتب اسم القسم');
        // اسم متغيرش غير في الهمزات يفضل زي ما هو
        const clean = current && flat(current) === flat(typed) ? current : typed;
        const twin = clean === current ? null : same(clean);
        if (twin) fail(`في قسم اسمه "${twin}" — اكتب اسم مختلف`);
        if (current && clean !== current) {
          run('UPDATE products SET category=? WHERE category=?', clean, current);
          run('UPDATE menu_sections SET name=? WHERE name=?', clean, current);
          addons.renameSection(current, clean);
          // رفع الأسعار بتاع القسم يفضل ماشي عليه بالاسم الجديد
          const saved = JSON.parse(get("SELECT value FROM settings WHERE key='priceRise'")?.value || 'null');
          if (Array.isArray(saved)) run("UPDATE settings SET value=? WHERE key='priceRise'", JSON.stringify(saved.map((r) => (r.category === current ? { ...r, category: clean } : r))));
        }
        setEn(clean, nameEn);
        let moved = 0;
        for (const id of new Set(productIds.map(Number))) moved += Number(run('UPDATE products SET category=?, sort=NULL WHERE id=? AND category<>?', clean, id, clean).changes);
        sizes.sync();
        const fresh = items.filter((p) => String(p.name || '').trim());
        for (const p of fresh) {
          const title = p.name.trim();
          const other = all('SELECT name FROM products').find((x) => flat(x.name) === flat(title));
          if (other) fail(`في منتج تاني اسمه "${other.name}" — اكتب اسم مختلف`);
          run('INSERT INTO products (name, name_en, category, price) VALUES (?,?,?,?)', title, String(p.nameEn || '').trim(), clean, amountOf(p.price || 0, 'السعر'));
        }
        log(current ? 'تعديل قسم' : 'قسم جديد', `${current && clean !== current ? `${current} ← ` : ''}${clean}${moved ? `، اتنقل له ${moved} منتج` : ''}${fresh.length ? `، منتجات جديدة: ${fresh.map((p) => p.name.trim()).join('، ')}` : ''}`);
        return { name: clean, moved, added: fresh.length };
      })],
      deleteSection: ['accountant', ({ name }) => {
        if (get('SELECT 1 FROM products WHERE category=?', String(name))) fail('القسم فيه منتجات — انقلهم لقسم تاني الأول');
        run('DELETE FROM menu_sections WHERE name=?', String(name));
        run("DELETE FROM addon_targets WHERE kind='section' AND ref=?", String(name));
        log('مسح قسم', String(name));
      }],
    },
  };
};
module.exports.MENU_ORDER = MENU_ORDER;
