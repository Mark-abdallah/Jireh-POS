// طرق الدفع: الاسم والترتيب والقفل، وطريقة جديدة من غير كود
import { useEffect, useState } from 'react';
import { call, useUi } from '../ui';

export default function PayMethods() {
  const { run, toast, prompt } = useUi();
  const [rows, setRows] = useState(null);
  const [dirty, setDirty] = useState(false);
  const load = () => run(async () => { setRows((await call('payMethods')).map((m) => ({ ...m, was: m.name, key: m.name }))); setDirty(false); });
  useEffect(() => { load(); }, []);
  if (!rows) return null;
  const change = (next) => { setRows(next); setDirty(true); };
  const put = (key, part) => change(rows.map((m) => (m.key === key ? { ...m, ...part } : m)));
  const move = (i, by) => { const next = [...rows]; [next[i], next[i + by]] = [next[i + by], next[i]]; change(next); };
  const save = async () => {
    const renamed = rows.filter((m) => m.was && m.was !== m.name.trim() && m.used);
    if (renamed.length && !(await prompt(`الاسم الجديد هيتكتب على كل الفلوس القديمة كمان: ${renamed.map((m) => `${m.was} ← ${m.name.trim()}`).join('، ')}. تأكيد؟`, false))) return;
    run(async () => { await call('savePayMethods', { rows: rows.map(({ was, name, nameEn, active }) => ({ was, name, nameEn, active })) }); toast('اتحفظ'); await load(); });
  };
  return (
    <div className="card">
      <h2>طرق الدفع</h2>
      <p className="muted-line">بتظهر بالترتيب ده في الدفع والمصروفات والمشتريات والمرتبات والحجوزات. أي طريقة غير الكاش بتتحسب إلكتروني وبتطلب صورة الإيصال.</p>
      <div className="table-wrap">
        <table className="edit-table">
          <thead><tr><th>الاسم</th><th>الاسم بالإنجليزي</th><th>شغالة</th><th>الترتيب</th><th /></tr></thead>
          <tbody>
            {rows.map((m, i) => (
              <tr key={m.key} className={m.active ? '' : 'muted'}>
                <td><input aria-label="اسم طريقة الدفع" maxLength="30" disabled={m.fixed} value={m.name} onChange={(e) => put(m.key, { name: e.target.value })} /></td>
                <td><input aria-label="الاسم بالإنجليزي" maxLength="30" dir="ltr" value={m.nameEn} onChange={(e) => put(m.key, { nameEn: e.target.value })} /></td>
                <td><input type="checkbox" aria-label={`${m.name} شغالة`} disabled={m.fixed} checked={m.active} onChange={(e) => put(m.key, { active: e.target.checked })} /></td>
                <td><button type="button" aria-label="فوق" disabled={!i} onClick={() => move(i, -1)}>▲</button> <button type="button" aria-label="تحت" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>▼</button></td>
                <td>{m.fixed ? <small>أساسية</small> : m.used ? <small>متسجل بيها فلوس، تتقفل بس</small> : <button type="button" className="danger" onClick={() => change(rows.filter((x) => x.key !== m.key))}>مسح</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button type="button" onClick={() => change([...rows, { key: `new${Date.now()}`, was: null, name: '', nameEn: '', active: true, used: false }])}>+ طريقة دفع</button>
        <button type="button" className="primary" disabled={!dirty || rows.some((m) => !m.name.trim())} onClick={save}>حفظ</button>
        {dirty && <span className="warn-line">في تعديلات لسه متحفظتش</span>}
      </div>
    </div>
  );
}
