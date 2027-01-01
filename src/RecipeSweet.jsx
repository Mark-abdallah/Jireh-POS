import { useEffect, useState } from 'react';
import { call, fmtQty, useUi } from './ui';

// قسم التحلية جوه كل وصفة: تفتح النوع وتكتب كميته في كل درجة. اللي مش مفتوح مبيظهرش للعميل
// بيبعت للوصفة اللي المستخدم غيّره بس، فالوصفة اللي محدش لمس تحليتها بتفضل زي ما هي
export default function RecipeSweet({ productId, value, onChange }) {
  const { run } = useUi();
  const [base, setBase] = useState(null);
  useEffect(() => { run(async () => setBase(await call('recipeSweet', productId ? { productId } : {}))); }, [productId]);
  if (!base) return null;
  const now = value || { kind: base.kind, types: base.on, levels: base.levels, qty: base.qty };
  const set = (next) => onChange({ ...now, ...next });
  const flip = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const levels = base.all.filter((l) => l.kind === now.kind);
  const shown = levels.filter((l) => now.levels.includes(l.id));
  const open = base.types.filter((t) => now.types.includes(t.id));
  return (
    <div className="recipe-sweet">
      <h3>التحلية</h3>
      <p className="muted-line">افتح أنواع التحلية اللي تنفع للوصفة دي، واكتب كمية كل درجة. اللي مش مفتوح مش هيظهر للعميل.</p>
      <div className="chips">
        {base.types.map((t) => <button type="button" key={t.id} className={now.types.includes(t.id) ? 'on' : ''} aria-pressed={now.types.includes(t.id)} onClick={() => set({ types: flip(now.types, t.id) })}>{t.name}</button>)}
      </div>
      {!open.length && <p>التحلية مقفولة — العميل مش هيختار تحلية في المنتج ده</p>}
      {!!open.length && (
        <>
          <div className="row">
            <b>الدرجات اللي تظهر</b>
            <select aria-label="نظام الدرجات" value={now.kind} onChange={(e) => set({ kind: e.target.value })}>
              <option value="">درجات المشروبات</option><option value="turkish">درجات القهوة التركي</option>
            </select>
          </div>
          <div className="chips">
            {levels.map((l) => <button type="button" key={l.id} className={now.levels.includes(l.id) ? 'on' : ''} aria-pressed={now.levels.includes(l.id)} onClick={() => set({ levels: flip(now.levels, l.id) })}>{l.name}</button>)}
          </div>
          {!shown.length && <p className="warn-line">اختار درجة واحدة على الأقل</p>}
          {open.map((t) => (
            <div className="sweet-type" key={t.id}>
              <b>{t.name} <small>({t.unit})</small></b>
              <div className="sweet-amounts">
                {shown.map((l) => (
                  <label key={l.id}><span>{l.name}</span>
                    <input type="number" min="0" step="any" aria-label={`${t.name} ${l.name}`} value={now.qty[t.id]?.[l.id] ?? ''} onChange={(e) => set({ qty: { ...now.qty, [t.id]: { ...now.qty[t.id], [l.id]: e.target.value } } })} />
                  </label>
                ))}
              </div>
            </div>
          ))}
          {base.line && <p className="muted-line">{`${base.line.name} ${fmtQty(base.line.qty)} ${base.line.unit} المكتوب في المكونات بيتشال من التيكت، وبيتحط مكانه الكمية اللي العميل اختارها من هنا.`}</p>}
        </>
      )}
    </div>
  );
}
