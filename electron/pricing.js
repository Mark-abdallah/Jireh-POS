// رفع الأسعار بنسبة للمنيو كله أو لقسم (بسبب ومدة اختيارية، وتنفع تتوقف وترجع للسعر الأصلي) + ملخص تكلفة ومكسب كل مشروب
const { MENU_ORDER } = require('./menu');
module.exports = ({ all, get, run, log, fail, money, extras }) => {
  const num = (key, fallback = 0) => { const v = get('SELECT value FROM settings WHERE key=?', key)?.value; return v === undefined || v === '' ? fallback : Number(v) || 0; };

  // كل منتج بسعره الحالي (بعد الرفع لو شغال) وتكلفته من الوصفة
  function margins() {
    const min = num('minMargin');
    const rows = all(`SELECT p.id, p.name, p.name_en AS nameEn, p.category, p.price,
      COALESCE((SELECT SUM(r.qty*i.unit_cost) FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=p.id), 0) AS cost,
      (SELECT COUNT(*) FROM recipes r WHERE r.product_id=p.id) AS lines
      FROM products p WHERE (p.active=1 OR p.id IN (SELECT product_id FROM addons WHERE stopped=0)) AND p.price > 0 ORDER BY ${MENU_ORDER}`).map((p) => {
      const price = extras.priceFor(p, 0, 0);
      const cost = money(p.cost);
      const profit = money(price - cost);
      const margin = price ? money((profit / price) * 100) : 0;
      const status = !p.lines ? 'من غير وصفة' : profit < 0 ? 'بالسالب' : margin < min ? 'أقل من النسبة' : 'تمام';
      return { id: p.id, name: p.name, nameEn: p.nameEn || '', category: p.category, basePrice: p.price, price, cost, profit, margin, lines: p.lines, status };
    });
    return { min, rows };
  }

  const history = () => all("SELECT at, user, action, details FROM audit_log WHERE action IN ('تسعير جديد','رجوع للتسعير الأصلي') ORDER BY id DESC LIMIT 30");
  const today = () => new Date().toLocaleDateString('en-CA');
  // منتجات من غير سعر: مخفية عن منيو العميل، وبتظهر هنا علشان المحاسب يسعرها
  const unpriced = () => all('SELECT id, name, name_en AS nameEn, category FROM products WHERE active=1 AND (price IS NULL OR price <= 0) ORDER BY ' + MENU_ORDER);

  return {
    margins,
    handlers: {
      pricingData: ['accountant', () => {
        const live = extras.risesNow().map((r) => r.category);
        return { rises: extras.rises().map((r) => ({ ...r, live: live.includes(r.category) })), history: history(), unpriced: unpriced(), ...margins() };
      }],
      saveRise: ['accountant', ({ category, percent, reason, active, from, to }) => {
        const c = String(category || '');
        if (c && active && !get('SELECT 1 FROM products WHERE category=?', c)) fail('القسم مش موجود');
        const p = Number(percent);
        if (!(p > 0 && p <= 300)) fail('اكتب نسبة الرفع من 1 لـ 300 %');
        const f = String(from || '').slice(0, 16);
        const t = String(to || '').slice(0, 16);
        if (f && t && t <= f) fail('وقت النهاية لازم يبقى بعد البداية');
        const saved = extras.rises();
        const old = saved.find((r) => r.category === c);
        // تاريخ التسعير: أول ما يتفعل أو لما النسبة تتغير
        const since = active ? (old?.active && old.percent === p && old.since ? old.since : today()) : old?.since || '';
        const value = { category: c, percent: p, reason: String(reason || '').trim(), active: !!active, from: f, to: t, since };
        run("INSERT INTO settings VALUES ('priceRise',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify([...saved.filter((r) => r.category !== c), value]));
        const window = f || t ? ` (من ${f || 'دلوقتي'} إلى ${t || 'لحد ما أوقفه'})` : '';
        log(value.active ? 'تسعير جديد' : 'رجوع للتسعير الأصلي', `${c ? `قسم ${c}: ` : ''}${value.active ? `أحدث تسعير بتاريخ ${since} — ${p}%${value.reason ? ` — ${value.reason}` : ''}${window}` : `إيقاف تسعير ${since}`}`);
      }],
      setProductPrice: ['accountant', ({ id, price }) => {
        const p = get('SELECT name FROM products WHERE id=?', id) || fail('المنتج مش موجود');
        const v = Number(price);
        if (!(v > 0 && v <= 9999999)) fail('اكتب سعر صح');
        run('UPDATE products SET price=? WHERE id=?', v, id);
        log('تسعير منتج', `${p.name}: ${v}`);
      }],
      saveMinMargin: ['accountant', ({ value }) => {
        const v = Number(value);
        if (!(v >= 0 && v < 100)) fail('نسبة المكسب من 0 لـ 99');
        run("INSERT INTO settings VALUES ('minMargin',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(v));
        log('نسبة مكسب المشروب', `${v}%`);
      }],
    },
  };
};
