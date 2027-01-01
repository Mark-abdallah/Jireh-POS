import { useEffect, useState } from 'react';
import { call, useUi } from './ui';

// قسم اللبن جوه كل وصفة: تفتح النوع وتكتب كميته. اللي مش مفتوح مبيظهرش للعميل
// النوع المكتوب في المكونات خانته هنا هي نفس خانة المكونات، فالرقمين مبيختلفوش
export default function RecipeMilk({ productId, rows, setRows, value, onChange }) {
  const { run } = useUi();
  const [base, setBase] = useState(null);
  useEffect(() => { run(async () => setBase(await call('recipeMilk', productId ? { productId } : {}))); }, [productId]);
  if (!base?.types.length) return null;
  const written = rows.filter((r) => base.types.some((t) => t.id === Number(r.ingredientId)));
  const line = written.find((r) => Number(r.ingredientId) === base.base) || written[0];
  const lineId = Number(line?.ingredientId) || null;
  // الوصفة اللي محدش لمس لبنها: كل الأنواع مفتوحة لو فيها اللبن الأساسي
  const start = base.closed ? [] : base.mine || (lineId && lineId === base.base ? base.types.map((t) => t.id) : []);
  const now = value || { types: start, qty: base.qty };
  const set = (next) => onChange({ ...now, ...next });
  const open = base.types.filter((t) => now.types.includes(t.id));
  const first = open.find((t) => t.id === lineId) || open.find((t) => t.id === base.base) || open[0];
  const flip = (id) => set({ types: now.types.includes(id) ? now.types.filter((x) => x !== id) : [...now.types, id] });
  const write = (id, v) => (id === lineId ? setRows(rows.map((r) => (r === line ? { ...r, qty: v } : r))) : set({ qty: { ...now.qty, [id]: v } }));
  return (
    <div className="recipe-sweet recipe-milk">
      <h3>اللبن</h3>
      <p className="muted-line">افتح أنواع اللبن اللي تنفع للوصفة دي، واكتب كل نوع بياخد قد إيه. اللي مش مفتوح مش هيظهر للعميل.</p>
      <div className="chips">
        {base.types.map((t) => <button type="button" key={t.id} className={now.types.includes(t.id) ? 'on' : ''} aria-pressed={now.types.includes(t.id)} onClick={() => flip(t.id)}>{t.name}</button>)}
      </div>
      {!open.length && <p>{line ? 'اختيار اللبن مقفول — المشروب بينزل باللبن المكتوب في المكونات' : 'الوصفة دي من غير لبن'}</p>}
      {!!open.length && (
        <>
          <div className="sweet-amounts">
            {open.map((t) => (
              <label key={t.id}><span>{t.name} <small>({t.unit})</small></span>
                <input type="number" min="0" step="any" aria-label={`كمية ${t.name}`} value={(t.id === lineId ? line.qty : now.qty[t.id] ?? line?.qty) ?? ''} onChange={(e) => write(t.id, e.target.value)} />
              </label>
            ))}
          </div>
          <p className="muted-line">{open.length > 1 ? `المشروب بيبدأ بـ ${first.name}، والعميل يقدر يغيّره.` : `المشروب بينزل بـ ${first.name} على طول، من غير ما العميل يختار.`}</p>
        </>
      )}
    </div>
  );
}
