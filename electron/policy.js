// قواعد شؤون العاملين والمشتريات: بتتعدل من الإعدادات بدل ما تكون ثابتة في الكود
const DEFAULTS = {
  offDays: 4, // أيام راحة مدفوعة في الشهر
  advanceHoldDays: 1, // أيام شغل بتفضل متعلقة لآخر الشهر ومتتاخدش سلفة
  priceTolerance: 30, // % فرق سعر الوحدة عن آخر سعر قبل ما يتعلّم "غير معتاد"
  // تصنيف الموظفين. أي وظيفة فيها "باريستا" بيتحمّل عجز الجرد
  jobs: ['مدير وباريستا', 'باريستا بس', 'ويتر وباريستا', 'ويتر بس', 'محاسب', 'صاحب الكافيه'],
  leaveTypes: [
    // maxDays: أقصى أيام متصلة. noticeDays: يتطلب قبلها بكام يوم. retroDays: ينفع يتطلب بأثر رجعي كام يوم.
    // fileAfterDays: المرفق مطلوب لو الإجازة أكتر من كام يوم (null = مش مطلوب)
    { name: 'عارضة', maxDays: 3, noticeDays: 0, retroDays: 0, fileAfterDays: null, active: true },
    { name: 'مرضي', maxDays: 60, noticeDays: 0, retroDays: 7, fileAfterDays: 2, active: true },
    { name: 'اعتيادي', maxDays: 60, noticeDays: 2, retroDays: 0, fileAfterDays: null, active: true },
  ],
};

module.exports = ({ get, run, fail }) => {
  function read() {
    let saved = {};
    try { saved = JSON.parse(get("SELECT value FROM settings WHERE key='hrPolicy'")?.value || '{}'); } catch { saved = {}; }
    return { ...DEFAULTS, ...saved, leaveTypes: saved.leaveTypes?.length ? saved.leaveTypes : DEFAULTS.leaveTypes, jobs: saved.jobs?.length ? saved.jobs : DEFAULTS.jobs };
  }

  const whole = (v, label, max) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > max) fail(`${label} لازم يكون رقم صحيح من 0 لـ ${max}`);
    return n;
  };

  function save(values) {
    const current = read();
    const next = {
      offDays: whole(values.offDays ?? current.offDays, 'أيام الراحة في الشهر', 15),
      advanceHoldDays: whole(values.advanceHoldDays ?? current.advanceHoldDays, 'الأيام المتعلقة من السلفة', 15),
      priceTolerance: whole(values.priceTolerance ?? current.priceTolerance, 'نسبة فرق السعر', 500),
      leaveTypes: current.leaveTypes,
      jobs: current.jobs,
    };
    if (values.jobs) {
      const jobs = [...new Set((Array.isArray(values.jobs) ? values.jobs : String(values.jobs).split('\n')).map((j) => String(j).trim()).filter(Boolean))];
      if (!jobs.length) fail('لازم وظيفة واحدة على الأقل');
      next.jobs = jobs;
    }
    if (values.leaveTypes) {
      const names = new Set();
      next.leaveTypes = values.leaveTypes.map((t) => {
        const name = String(t.name || '').trim() || fail('اكتب اسم نوع الإجازة');
        if (names.has(name)) fail(`نوع الإجازة "${name}" متكرر`);
        names.add(name);
        const file = t.fileAfterDays === '' || t.fileAfterDays === null || t.fileAfterDays === undefined ? null : whole(t.fileAfterDays, `مرفق ${name}`, 365);
        return { name, maxDays: Math.max(1, whole(t.maxDays, `أقصى أيام ${name}`, 365)), noticeDays: whole(t.noticeDays, `أيام الإخطار ${name}`, 365),
          retroDays: whole(t.retroDays, `الأثر الرجعي ${name}`, 365), fileAfterDays: file, active: t.active !== false };
      });
      // الأنواع القديمة متتمسحش علشان الطلبات اللي اتسجلت بيها — بتتوقف بس
      for (const old of current.leaveTypes) if (!names.has(old.name)) next.leaveTypes.push({ ...old, active: false });
      if (!next.leaveTypes.some((t) => t.active)) fail('لازم نوع إجازة واحد على الأقل يفضل شغال');
    }
    run("INSERT INTO settings VALUES ('hrPolicy', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(next));
    return next;
  }

  return { read, save };
};
