// التحلية: كمية كل نوع في كل درجة، والمنتجات اللي العميل يختار تحليتها
import { useEffect, useState } from 'react';
import { call, matches, useUi } from '../ui';

export default function Sweetness() {
  const { run, toast, prompt } = useUi();
  const [data, setData] = useState(null);
  const [choice, setChoice] = useState({});
  const [search, setSearch] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => run(async () => { const d = await call('sweetness'); setData({ ...d, levels: d.levels.map((l) => ({ ...l, key: l.id })) }); setChoice({}); setDirty(false); });
  useEffect(() => { load(); }, []);
  if (!data) return null;
  const change = (next) => { setData({ ...data, ...next }); setDirty(true); };
  const level = (key, next) => change({ levels: data.levels.map((l) => (l.key === key ? { ...l, ...next } : l)) });
  const on = (p) => choice[p.id] ?? !!p.choice;
  const flip = (list, value) => { setChoice({ ...choice, ...Object.fromEntries(list.map((p) => [p.id, value])) }); setDirty(true); };
  const base = data.levels.find((l) => l.base);
  const missing = data.types.some((t) => !(Number(base.qty[t.id]) > 0)) || data.levels.some((l) => !l.name.trim());
  const groups = new Map();
  for (const p of data.products) if (matches(`${p.name} ${p.category}`, search)) groups.set(p.category, [...(groups.get(p.category) || []), p]);
  const save = () => run(async () => {
    setBusy(true);
    try { await call('saveSweetness', { levels: data.levels, types: data.types.map((t) => t.id), choice }); toast('اتحفظ'); await load(); } finally { setBusy(false); }
  });
  return (
    <>
      <div className="card">
        <div className="row">
          <button className="primary" disabled={!dirty || busy || missing} onClick={save}>حفظ</button>
          <button onClick={() => change({ levels: [...data.levels, { key: `new${Date.now()}`, name: '', nameEn: '', qty: {} }] })}>+ درجة تحلية</button>
          <select aria-label="ضيف نوع تحلية" value="" onChange={(e) => { const i = data.ingredients.find((x) => x.id === Number(e.target.value)); if (i) change({ types: [...data.types, i] }); }}>
            <option value="">+ نوع تحلية…</option>
            {data.ingredients.filter((i) => !data.types.some((t) => t.id === i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          {dirty && <span className="warn-line">في تعديلات لسه متحفظتش</span>}
        </div>
        <p className="muted-line">اكتب كمية كل نوع في كل درجة للمشروب الواحد. الكمية دي هي اللي بتتخصم من المخزن وتتكتب في تيكت المطبخ.</p>
        <div className="table-wrap">
          <table className="sweet-table">
            <thead>
              <tr><th>النوع</th>
                {data.levels.map((l) => (
                  <th key={l.key}>
                    <input aria-label="اسم الدرجة" placeholder="اسم الدرجة" value={l.name} onChange={(e) => level(l.key, { name: e.target.value })} />
                    <input aria-label="الاسم بالإنجليزي" placeholder="English" dir="ltr" value={l.nameEn} onChange={(e) => level(l.key, { nameEn: e.target.value })} />
                    {l.base ? <small>الأساسية</small> : <button type="button" className="danger" onClick={async () => { if (!l.name || await prompt(`مسح درجة ${l.name}؟`, false)) change({ levels: data.levels.filter((x) => x.key !== l.key) }); }}>مسح</button>}
                  </th>
                ))}<th />
              </tr>
            </thead>
            <tbody>
              {data.types.map((t) => (
                <tr key={t.id}><td>{t.name} <small>({t.unit})</small></td>
                  {data.levels.map((l) => (
                    <td key={l.key}><input type="number" min="0" step="any" aria-label={`${t.name} ${l.name}`} value={l.qty[t.id] ?? ''} placeholder={l.ratio !== undefined && Number(base.qty[t.id]) > 0 ? String(Number(base.qty[t.id]) * l.ratio) : ''}
                      onChange={(e) => level(l.key, { qty: { ...l.qty, [t.id]: e.target.value } })} /></td>
                  ))}
                  <td><button type="button" className="danger" onClick={() => change({ types: data.types.filter((x) => x.id !== t.id) })}>شيل</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {missing && <p className="warn-line">{`لازم اسم لكل درجة، وكمية لكل نوع في درجة ${base.name}`}</p>}
        <p className="muted-line">المنتج اللي وصفته فيها تحلية أكتر من الدرجة الأساسية، زي عصير الليمون، كميته بتزيد وتقل بنفس النسبة من وصفته.</p>
      </div>
      <div className="card">
        <h2>المنتجات اللي العميل يختار تحليتها</h2>
        <p className="muted-line">كل اللي بيتشرب عليه علامة، والحلويات لأ. المشروب اللي وصفته مفيهاش تحلية بينزل زي ما هو، ولو العميل اختار درجة بتتزود عليه.</p>
        <input type="search" placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="bulk-list sweet-products">
          {[...groups].map(([name, list]) => (
            <div key={name}>
              <b>{name} <button type="button" onClick={() => flip(list, !list.every(on))}>{list.every(on) ? 'شيل الكل' : 'اختار الكل'}</button></b>
              {list.map((p) => <label className="check" key={p.id}><input type="checkbox" checked={on(p)} onChange={(e) => flip([p], e.target.checked)} /> <span>{p.name}</span></label>)}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
