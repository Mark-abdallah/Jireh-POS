// أنواع اللبن اللي العميل يختار منها، والأساسي اللي مكتوب في الوصفات
import { useEffect, useState } from 'react';
import { call, fmt, useUi } from '../ui';

// الجرام زي المل، والكيلو زي اللتر
const scale = (unit) => ({ جرام: 'مل', كيلو: 'لتر' })[unit] || unit;

export default function MilkTypes() {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [dirty, setDirty] = useState(false);
  const load = () => run(async () => { setData(await call('milkTypes')); setDirty(false); });
  useEffect(() => { load(); }, []);
  if (!data) return null;
  const change = (part) => { setData({ ...data, ...part }); setDirty(true); };
  const of = (id) => data.ingredients.find((i) => i.id === id);
  const english = (id, nameEn) => change({ ingredients: data.ingredients.map((i) => (i.id === id ? { ...i, nameEn } : i)) });
  const base = of(data.base);
  const odd = base && data.types.map(of).find((i) => scale(i.unit) !== scale(base.unit));
  return (
    <div className="card">
      <h2>أنواع اللبن</h2>
      <p className="muted-line">الأساسي هو المكتوب في الوصفات. أي منتج وصفته فيها الأساسي، العميل يقدر يبدّله بأي نوع من دول، والمخزن بيخصم اللي اختاره، والسعر بيزيد لو النوع أغلى.</p>
      <div className="table-wrap">
        <table className="edit-table">
          <thead><tr><th>الأساسي</th><th>النوع</th><th>الاسم بالإنجليزي</th><th>الوحدة</th><th>سعر الوحدة</th><th>عدد الوصفات</th><th /></tr></thead>
          <tbody>
            {data.types.map(of).map((i) => (
              <tr key={i.id}>
                <td><input type="radio" name="milk-base" aria-label={`${i.name} هو الأساسي`} checked={data.base === i.id} onChange={() => change({ base: i.id })} /></td>
                <td>{i.name}</td>
                <td><input aria-label={`${i.name} بالإنجليزي`} dir="ltr" maxLength="60" value={i.nameEn} onChange={(e) => english(i.id, e.target.value)} /></td>
                <td>{i.unit}</td><td>{fmt(i.unit_cost)}</td><td>{i.used}</td>
                <td><button type="button" className="danger" disabled={data.base === i.id && data.types.length > 1} onClick={() => change({ types: data.types.filter((t) => t !== i.id), base: data.base === i.id ? null : data.base })}>شيل</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.types.length && <p>مفيش أنواع لبن — العميل مش هيختار اللبن</p>}
      {odd && <p className="warn-line">{`${odd.name} وحدته ${odd.unit} والأساسي وحدته ${base.unit} — لازم نفس الوحدة. غيّرها من الإعدادات ← المخزن`}</p>}
      <div className="row">
        <select aria-label="ضيف نوع لبن" value="" onChange={(e) => { const id = Number(e.target.value); change({ types: [...data.types, id], base: data.base ?? id }); }}>
          <option value="">+ نوع لبن من المخزن…</option>
          {data.ingredients.filter((i) => !data.types.includes(i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <button type="button" className="primary" disabled={!dirty || !!odd || (data.types.length > 0 && !base)} onClick={() => run(async () => { await call('saveMilkTypes', { base: data.base, types: data.types.map((id) => ({ id, nameEn: of(id).nameEn })) }); toast('اتحفظ'); await load(); })}>حفظ</button>
        {dirty && <span className="warn-line">في تعديلات لسه متحفظتش</span>}
      </div>
    </div>
  );
}
