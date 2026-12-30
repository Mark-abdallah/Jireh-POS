// خامة واحدة تتضاف لوصفات قسم كامل أو لكذا منتج، مرة واحدة
import { useState } from 'react';
import { Field, Modal, call, fmt, fmtQty, matches, useUi } from './ui';

export default function BulkIngredient({ data, units, section, onClose, onDone }) {
  const { run, toast, prompt } = useUi();
  const [row, setRow] = useState({ ingredientId: '', qty: '', newName: '', unit: units[0], unitCost: '' });
  const [picked, setPicked] = useState(() => new Set(section ? data.products.filter((p) => p.category === section).map((p) => p.id) : []));
  const [existing, setExisting] = useState('keep');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setRow({ ...row, [key]: e.target.value });
  const isNew = row.ingredientId === 'new';
  const ing = data.ingredients.find((i) => i.id === Number(row.ingredientId));
  const unit = isNew ? row.unit : ing?.unit || '';
  // المنتج ← كمية الخامة دي في وصفته دلوقتي
  const has = new Map(ing ? data.recipes.filter((r) => r.ingredientId === ing.id).map((r) => [r.id, r.qty]) : []);
  const withRecipe = new Set(data.recipes.map((r) => r.id));
  const groups = new Map();
  for (const p of data.products) groups.set(p.category, [...(groups.get(p.category) || []), p]);
  const chosen = data.products.filter((p) => picked.has(p.id));
  const already = chosen.filter((p) => has.has(p.id));
  const empty = chosen.filter((p) => !withRecipe.has(p.id));
  const count = existing === 'keep' ? chosen.length - already.length : chosen.length;
  const flip = (ids, on) => setPicked((old) => { const next = new Set(old); ids.forEach((id) => (on ? next.add(id) : next.delete(id))); return next; });
  const cost = (isNew ? Number(row.unitCost) || 0 : ing?.unit_cost || 0) * (Number(row.qty) || 0);
  const send = (mode) => run(async () => {
    setBusy(true);
    try {
      const r = await call('addToRecipes', { ...row, productIds: chosen.map((p) => p.id), existing: mode });
      toast(mode === 'remove' ? `الخامة اتشالت من ${r.removed} منتج` : `الخامة اتضافت لـ ${r.added} منتج${r.changed ? `، واتغيرت كميتها في ${r.changed}` : ''}`);
      onDone();
    } finally { setBusy(false); }
  });
  return (
    <Modal title="خامة لقسم أو كذا منتج" wide onClose={onClose}>
      <div className="new-recipe">
        <label className="field"><span>الخامة</span>
          <select value={row.ingredientId} onChange={set('ingredientId')}>
            <option value="">— اختار —</option>
            <option value="new">+ خامة جديدة…</option>
            {data.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </label>
        {isNew && <Field label="اسم الخامة الجديدة" value={row.newName} onChange={set('newName')} />}
        {isNew && <label className="field"><span>الوحدة</span><select value={row.unit} onChange={set('unit')}>{units.map((u) => <option key={u}>{u}</option>)}</select></label>}
        {isNew && <Field label="سعر الوحدة" type="number" min="0" step="any" value={row.unitCost} onChange={set('unitCost')} />}
        <Field label={unit ? `الكمية في كل منتج (${unit})` : 'الكمية في كل منتج'} type="number" min="0" step="any" value={row.qty} onChange={set('qty')} />
      </div>
      {cost > 0 && <p className="muted-line">هتزود تكلفة كل منتج {fmt(cost)} ج</p>}

      <h3>هتتضاف لإيه؟</h3>
      <div className="chips sections">
        {[...groups].map(([name, list]) => {
          const n = list.filter((p) => picked.has(p.id)).length;
          return <button type="button" key={name} className={n === list.length ? 'on' : ''} aria-pressed={n === list.length} onClick={() => flip(list.map((p) => p.id), n < list.length)}><span>{name}</span> <small dir="ltr">{n ? `${n}/${list.length}` : list.length}</small></button>;
        })}
      </div>
      <div className="row">
        <input type="search" placeholder="بحث عن منتج" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" disabled={!picked.size} onClick={() => setPicked(new Set())}>شيل الاختيار</button>
      </div>
      <div className="bulk-list">
        {[...groups].map(([name, list]) => {
          // من غير بحث: بنعرض الأقسام اللي فيها اختيار، والباقي بيتفتح من البحث أو من زرار القسم
          const rows = search ? list.filter((p) => matches(`${p.name} ${p.nameEn}`, search)) : list.some((p) => picked.has(p.id)) ? list : [];
          return !!rows.length && (
            <div key={name}>
              <b>{name}</b>
              {rows.map((p) => (
                <label className="check" key={p.id}><input type="checkbox" checked={picked.has(p.id)} onChange={(e) => flip([p.id], e.target.checked)} /> <span>{p.name}</span>
                  {has.has(p.id) ? <small className="tag">موجودة: {fmtQty(has.get(p.id))} {unit}</small> : !withRecipe.has(p.id) && <small className="tag">من غير وصفة</small>}</label>
              ))}
            </div>
          );
        })}
        {!search && !picked.size && <p className="muted-line">دوس على قسم علشان تختاره كله، أو ابحث عن منتج</p>}
      </div>

      {!!already.length && (
        <div className="notice">
          <p>الخامة دي موجودة أصلاً في {already.length} منتج من اللي اخترتهم:</p>
          <label className="check"><input type="radio" name="existing" checked={existing === 'keep'} onChange={() => setExisting('keep')} /> سيب كميتها زي ما هي</label>
          <label className="check"><input type="radio" name="existing" checked={existing === 'replace'} onChange={() => setExisting('replace')} /> غيّرها للكمية الجديدة</label>
        </div>
      )}
      {!!empty.length && <p className="warn-line">{empty.length} منتج من اللي اخترتهم لسه من غير وصفة. الخامة دي هتبقى المكون الوحيد فيهم، فتكلفتهم هتطلع ناقصة لحد ما تكمل وصفتهم</p>}
      <div className="row">
        <button className="primary" disabled={busy || !count || !(Number(row.qty) > 0) || !(ing || (isNew && row.newName.trim()))} onClick={() => send(existing)}>حفظ في {count} منتج</button>
        {!!already.length && <button className="danger" disabled={busy} onClick={async () => { if (await prompt(`شيل ${ing.name} من وصفات ${already.length} منتج؟`, false)) send('remove'); }}>شيل الخامة من {already.length} منتج</button>}
      </div>
    </Modal>
  );
}
