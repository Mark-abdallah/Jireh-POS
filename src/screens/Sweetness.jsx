// التحلية: نظام للقهوة التركي ونظام لباقي المشروبات، وكل واحد ليه درجاته وكمياته والأنواع اللي بتظهر فيه
import { useEffect, useState } from 'react';
import ProductPicks from '../ProductPicks';
import { call, useUi } from '../ui';

const keyed = (levels) => levels.map((l) => ({ ...l, key: l.id }));

// dose: كمية كل نوع في الدرجة الأساسية، علشان الخانة الفاضية تبيّن هتتحسب كام
function Levels({ title, hint, levels, types, hidden, dose, onLevels, onHidden, onDrop }) {
  const { prompt } = useUi();
  const level = (key, next) => onLevels(levels.map((l) => (l.key === key ? { ...l, ...next } : l)));
  return (
    <div className="card">
      <div className="row"><h2>{title}</h2><button type="button" onClick={() => onLevels([...levels, { key: `new${Date.now()}`, name: '', nameEn: '', qty: {} }])}>+ درجة تحلية</button></div>
      <p className="muted-line">{hint}</p>
      <div className="table-wrap">
        <table className="sweet-table">
          <thead>
            <tr><th>النوع</th><th>يظهر للعميل</th>
              {levels.map((l) => (
                <th key={l.key}>
                  <input aria-label="اسم الدرجة" placeholder="اسم الدرجة" value={l.name} onChange={(e) => level(l.key, { name: e.target.value })} />
                  <input aria-label="الاسم بالإنجليزي" placeholder="English" dir="ltr" value={l.nameEn} onChange={(e) => level(l.key, { nameEn: e.target.value })} />
                  {l.base ? <small>الأساسية</small> : <button type="button" className="danger" onClick={async () => { if (!l.name || await prompt(`مسح درجة ${l.name}؟`, false)) onLevels(levels.filter((x) => x.key !== l.key)); }}>مسح</button>}
                </th>
              ))}{onDrop && <th />}
            </tr>
          </thead>
          <tbody>
            {types.map((t) => (
              <tr key={t.id}><td>{t.name} <small>({t.unit})</small></td>
                <td><input type="checkbox" aria-label={`${t.name} يظهر للعميل`} checked={!hidden.includes(t.id)} onChange={(e) => onHidden(e.target.checked ? hidden.filter((x) => x !== t.id) : [...hidden, t.id])} /></td>
                {levels.map((l) => (
                  <td key={l.key}><input type="number" min="0" step="any" aria-label={`${t.name} ${l.name}`} value={l.qty[t.id] ?? ''} placeholder={dose(t.id) > 0 ? String(dose(t.id) * (l.ratio ?? 1)) : ''}
                    onChange={(e) => level(l.key, { qty: { ...l.qty, [t.id]: e.target.value } })} /></td>
                ))}
                {onDrop && <td><button type="button" className="danger" onClick={() => onDrop(t.id)}>شيل</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Sweetness() {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [choice, setChoice] = useState({});
  const [kinds, setKinds] = useState({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => run(async () => { const d = await call('sweetness'); setData({ ...d, levels: keyed(d.levels), turkish: keyed(d.turkish) }); setChoice({}); setKinds({}); setDirty(false); });
  useEffect(() => { load(); }, []);
  if (!data) return null;
  const change = (next) => { setData({ ...data, ...next }); setDirty(true); };
  const base = data.levels.find((l) => l.base);
  const dose = (id) => Number(base.qty[id]);
  const missing = data.types.some((t) => !(dose(t.id) > 0)) || [...data.levels, ...data.turkish].some((l) => !l.name.trim());
  const isTurkish = (p) => kinds[p.id] ?? p.turkish;
  const move = (id, on) => { setKinds({ ...kinds, [id]: on }); setDirty(true); };
  const offered = data.products.filter((p) => !p.own && (choice[p.id] ?? p.choice)); // اللي متحدد من وصفته ملوش دعوة بالجداول دي
  const save = () => run(async () => {
    setBusy(true);
    try {
      await call('saveSweetness', { levels: data.levels, turkish: data.turkish, types: data.types.map((t) => t.id), hidden: data.hidden, turkishHidden: data.turkishHidden, choice, kinds });
      toast('اتحفظ'); await load();
    } finally { setBusy(false); }
  });
  return (
    <>
      <div className="card">
        <div className="row">
          <button className="primary" disabled={!dirty || busy || missing} onClick={save}>حفظ</button>
          <select aria-label="ضيف نوع تحلية" value="" onChange={(e) => { const i = data.ingredients.find((x) => x.id === Number(e.target.value)); if (i) change({ types: [...data.types, i] }); }}>
            <option value="">+ نوع تحلية…</option>
            {data.ingredients.filter((i) => !data.types.some((t) => t.id === i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
          {dirty && <span className="warn-line">في تعديلات لسه متحفظتش</span>}
        </div>
        <p className="muted-line">اكتب كمية كل نوع في كل درجة للمشروب الواحد. الكمية دي هي اللي بتتخصم من المخزن وتتكتب في تيكت المطبخ.</p>
        <p className="muted-line">الكميات دي للوصفات اللي لسه متحددتش تحليتها. المنتج اللي حددت تحليته من وصفته (الوصفات ← تعديل) بيمشي على كميات وصفته.</p>
        {missing && <p className="warn-line">{`لازم اسم لكل درجة، وكمية لكل نوع في درجة ${base.name} بتاعة باقي المشروبات`}</p>}
      </div>
      <Levels title="تحلية القهوة التركي" hint="الدرجات دي بتظهر في القهوة التركي بس." levels={data.turkish} types={data.types} hidden={data.turkishHidden} dose={dose}
        onLevels={(turkish) => change({ turkish })} onHidden={(turkishHidden) => change({ turkishHidden })} />
      <div className="card">
        <h2>المنتجات اللي بتستخدم تحلية القهوة التركي</h2>
        <div className="chips">
          {offered.filter(isTurkish).map((p) => <button type="button" className="on" key={p.id} title="شيلها من التركي" onClick={() => move(p.id, false)}>{p.name} ✕</button>)}
        </div>
        <select aria-label="ضيف منتج لتحلية التركي" value="" onChange={(e) => move(Number(e.target.value), true)}>
          <option value="">+ ضيف منتج…</option>
          {offered.filter((p) => !isTurkish(p)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <Levels title="تحلية باقي المشروبات" hint="المنتج اللي وصفته فيها تحلية أكتر من الدرجة الأساسية، زي عصير الليمون، كميته بتزيد وتقل بنفس النسبة من وصفته." levels={data.levels} types={data.types} hidden={data.hidden} dose={dose}
        onLevels={(levels) => change({ levels })} onHidden={(hidden) => change({ hidden })} onDrop={(id) => change({ types: data.types.filter((x) => x.id !== id) })} />
      <div className="card">
        <h2>المنتجات اللي العميل يختار تحليتها</h2>
        <p className="muted-line">كل اللي بيتشرب عليه علامة، والحلويات لأ. المشروب اللي وصفته مفيهاش تحلية بينزل زي ما هو، ولو العميل اختار درجة بتتزود عليه.</p>
        <ProductPicks list={data.products} choice={choice} onChange={(next) => { setChoice(next); setDirty(true); }} />
      </div>
    </>
  );
}
