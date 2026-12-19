// رفع الأسعار بنسبة (بسبب ومدة اختيارية، وتنفع تتوقف وترجع للسعر الأصلي) + ملخص تكلفة ومكسب كل مشروب
module.exports = ({ all, get, run, log, fail, money, extras }) => {
  const num = (key, fallback = 0) => { const v = get('SELECT value FROM settings WHERE key=?', key)?.value; return v === undefined || v === '' ? fallback : Number(v) || 0; };

  // كل منتج بسعره الحالي (بعد الرفع لو شغال) وتكلفته من الوصفة
  function margins() {
    const min = num('minMargin');
    const rows = all(`SELECT p.id, p.name, p.name_en AS nameEn, p.category, p.price,
      COALESCE((SELECT SUM(r.qty*i.unit_cost) FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=p.id), 0) AS cost,
      (SELECT COUNT(*) FROM recipes r WHERE r.product_id=p.id) AS lines
      FROM products p WHERE p.active=1 AND p.price > 0 ORDER BY p.category, p.name`).map((p) => {
      const price = extras.priceFor(p, 0, 0);
      const cost = money(p.cost);
      const profit = money(price - cost);
      const margin = price ? money((profit / price) * 100) : 0;
      const status = !p.lines ? 'من غير وصفة' : profit < 0 ? 'بالسالب' : margin < min ? 'أقل من النسبة' : 'تمام';
      return { id: p.id, name: p.name, nameEn: p.nameEn || '', category: p.category, basePrice: p.price, price, cost, profit, margin, lines: p.lines, status };
    });
    return { min, rows };
  }

  const history = () => all("SELECT at, user, action, details FROM audit_log WHERE action IN ('رفع أسعار','إيقاف رفع الأسعار','تشغيل رفع الأسعار') ORDER BY id DESC LIMIT 30");

  return {
    margins,
    handlers: {
      pricingData: ['accountant', () => {
        let saved = null;
        try { saved = JSON.parse(get("SELECT value FROM settings WHERE key='priceRise'")?.value || 'null'); } catch { saved = null; }
        return { rise: saved, live: extras.riseNow(), history: history(), ...margins() };
      }],
      saveRise: ['accountant', ({ percent, reason, active, from, to }) => {
        const p = Number(percent);
        if (!(p > 0 && p <= 300)) fail('اكتب نسبة الرفع من 1 لـ 300 %');
        const f = String(from || '').slice(0, 16);
        const t = String(to || '').slice(0, 16);
        if (f && t && t <= f) fail('وقت النهاية لازم يبقى بعد البداية');
        const value = { percent: p, reason: String(reason || '').trim(), active: !!active, from: f, to: t };
        const before = get("SELECT value FROM settings WHERE key='priceRise'")?.value;
        run("INSERT INTO settings VALUES ('priceRise',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(value));
        const wasOn = before ? JSON.parse(before).active : false;
        const window = f || t ? ` (من ${f || 'دلوقتي'} إلى ${t || 'لحد ما أوقفها'})` : '';
        log(value.active ? (wasOn ? 'رفع أسعار' : 'تشغيل رفع الأسعار') : 'إيقاف رفع الأسعار', `${p}%${value.reason ? ` — ${value.reason}` : ''}${window}`);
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
