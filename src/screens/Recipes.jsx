// الوصفات والتحضيرات والطبخات
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { Field, Modal, call, fmt, useUi } from '../ui';

// محرر مكونات مشترك بين وصفة المنتج وتحضير الصنف
function Lines({ rows, setRows, ingredients }) {
  const change = (i, key, value) => setRows(rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  const of = (id) => ingredients.find((g) => g.id === Number(id));
  const total = rows.reduce((s, r) => s + (of(r.ingredientId)?.unit_cost || 0) * (Number(r.qty) || 0), 0);
  return (
    <>
      <table>
        <thead><tr><th>الخامة</th><th>الكمية</th><th>الوحدة</th><th>التكلفة</th><th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>
                <select value={r.ingredientId} onChange={(e) => change(i, 'ingredientId', e.target.value)}>
                  <option value="">— اختار —</option>
                  {ingredients.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </td>
              <td><input type="number" min="0" step="any" value={r.qty} onChange={(e) => change(i, 'qty', e.target.value)} /></td>
              <td>{of(r.ingredientId)?.unit}</td>
              <td>{fmt((of(r.ingredientId)?.unit_cost || 0) * (Number(r.qty) || 0))}</td>
              <td><button className="danger" onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <button onClick={() => setRows([...rows, { ingredientId: '', qty: '' }])}>+ مكوّن</button>
        <b>تكلفة المكونات: {fmt(total)} ج</b>
      </div>
    </>
  );
}

export const SUBS = ['الوصفات', 'التحضيرات', 'سجل الطبخات'];

export default function Recipes({ sub }) {
  const { run, toast, prompt } = useUi();
  const [data, setData] = useState(null);
  const tab = sub || SUBS[0];
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState(null);
  const [batch, setBatch] = useState(null);
  const [ingredient, setIngredient] = useState(null);
  const load = () => run(async () => setData(await call('kitchenData')));
  useEffect(() => { load(); }, []);
  useEffect(() => { setSearch(''); }, [tab]);
  if (!data) return <Loader />;

  const openRecipe = (p) => setEdit({ kind: 'recipe', id: p.id, title: `وصفة ${p.name}`, rows: data.recipes.filter((r) => r.id === p.id) });
  const openPrep = (p) => setEdit({ kind: 'prep', id: p.id, title: `تحضير ${p.name}`, rows: p.items, yieldQty: p.yieldQty, unit: p.unit });
  const save = () => run(async () => {
    if (edit.kind === 'recipe') await call('saveRecipe', { productId: edit.id, rows: edit.rows });
    else await call('savePrep', { id: edit.id, yieldQty: edit.yieldQty, rows: edit.rows });
    setEdit(null);
    toast('اتحفظ');
    load();
  });
  const others = data.ingredients.filter((i) => !data.preps.some((p) => p.id === i.id));

  return (
    <div className="page">

      {tab === 'الوصفات' && (
        <div className="card">
          <div className="row">
            <input placeholder="بحث عن منتج" value={search} onChange={(e) => setSearch(e.target.value)} />
            <button onClick={() => setIngredient({ name: '', unit: 'جرام', unitCost: '' })}>+ خامة جديدة</button>
          </div>
          <table>
            <thead><tr><th>المنتج</th><th>القسم</th><th>المكونات</th><th /></tr></thead>
            <tbody>
              {data.products.filter((p) => p.name.includes(search)).map((p) => (
                <tr key={p.id}><td>{p.name}</td><td>{p.category}</td><td>{data.recipes.filter((r) => r.id === p.id).length}</td><td><button onClick={() => openRecipe(p)}>تعديل الوصفة</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'التحضيرات' && (
        <div className="card">
          <div className="row">
            <select value="" onChange={(e) => { const i = others.find((o) => o.id === Number(e.target.value)); if (i) openPrep({ id: i.id, name: i.name, unit: i.unit, yieldQty: '', items: [] }); }}>
              <option value="">+ تحضير جديد لخامة…</option>
              {others.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
            <button onClick={() => setIngredient({ name: '', unit: 'جرام', unitCost: '' })}>+ خامة جديدة</button>
          </div>
          <table>
            <thead><tr><th>الصنف المحضّر</th><th>ناتج الطبخة</th><th>تكلفة الطبخة</th><th>تكلفة الوحدة</th><th>الرصيد</th><th /></tr></thead>
            <tbody>
              {data.preps.map((p) => (
                <tr key={p.id}><td>{p.name}</td><td>{p.yieldQty ? `${fmt(p.yieldQty)} ${p.unit}` : '—'}</td><td>{fmt(p.batchCost)}</td><td>{fmt(p.unitCost)}</td><td>{fmt(p.stock)}</td>
                  <td>
                    <button onClick={() => openPrep(p)}>تعديل المكونات</button>{' '}
                    <button className="primary" disabled={!p.yieldQty || !p.items.length} onClick={() => setBatch({ ...p, count: 1 })}>تسجيل طبخة</button>
                  </td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'سجل الطبخات' && (
        <div className="card">
          <table>
            <thead><tr><th>الوقت</th><th>الصنف</th><th>عدد الطبخات</th><th>الناتج</th><th>التكلفة</th><th>بواسطة</th></tr></thead>
            <tbody>{data.batches.map((b) => <tr key={b.id}><td>{b.at}</td><td>{b.name}</td><td>{fmt(b.count)}</td><td>{fmt(b.produced)} {b.unit}</td><td>{fmt(b.cost)}</td><td>{b.by}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      {edit && (
        <Modal title={edit.title} wide onClose={() => setEdit(null)}>
          {edit.kind === 'prep' && <Field label={`كمية الناتج من الطبخة (${edit.unit})`} type="number" min="0" step="any" value={edit.yieldQty || ''} onChange={(e) => setEdit({ ...edit, yieldQty: e.target.value })} />}
          <Lines rows={edit.rows} setRows={(rows) => setEdit({ ...edit, rows })} ingredients={data.ingredients} />
          <button className="primary" onClick={save}>حفظ</button>
        </Modal>
      )}
      {batch && (
        <Modal title={`طبخة ${batch.name}`} onClose={() => setBatch(null)}>
          <Field label="عدد الطبخات" type="number" min="0" step="any" value={batch.count} onChange={(e) => setBatch({ ...batch, count: e.target.value })} />
          <p>هيزيد {fmt(batch.yieldQty * batch.count)} {batch.unit} ويخصم مكوناتهم من المخزن.</p>
          <button className="primary" onClick={async () => {
            if (!(await prompt(`تأكيد طبخة ${batch.name} × ${batch.count}؟`, false))) return;
            run(async () => { await call('makeBatch', { id: batch.id, count: batch.count }); setBatch(null); toast('اتسجلت'); load(); });
          }}>تسجيل</button>
        </Modal>
      )}
      {ingredient && (
        <Modal title="خامة جديدة" onClose={() => setIngredient(null)}>
          <Field label="الاسم" value={ingredient.name} onChange={(e) => setIngredient({ ...ingredient, name: e.target.value })} />
          <label className="field"><span>الوحدة</span>
            <select value={ingredient.unit} onChange={(e) => setIngredient({ ...ingredient, unit: e.target.value })}>
              {['جرام', 'مل', 'قطعة', 'فتلة', 'معلقة', 'علبة'].map((u) => <option key={u}>{u}</option>)}
            </select>
          </label>
          <Field label="سعر الوحدة" type="number" min="0" step="any" value={ingredient.unitCost} onChange={(e) => setIngredient({ ...ingredient, unitCost: e.target.value })} />
          <button className="primary" onClick={() => run(async () => { await call('addIngredient', ingredient); setIngredient(null); toast('اتضافت'); load(); })}>حفظ</button>
        </Modal>
      )}
    </div>
  );
}
