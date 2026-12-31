// الوصفات والتحضيرات والطبخات
import { Loader } from '../Logo';
import Pricing from './Pricing';
import { UNITS } from '../UnitChange';
import BulkIngredient from '../BulkIngredient';
import { PackingSetup } from '../Packing';
import { Sections, SectionNames, useSection } from '../Sections';
import { Count, Prices, WasteErrors, WasteExpiry } from './Inventory';
import { useEffect, useState } from 'react';
import { Field, Modal, call, can, fmt, fmtQty, useUi, matches, simple } from '../ui';

// محرر مكونات مشترك بين وصفة المنتج وتحضير الصنف. "خامة جديدة" بتتكتب باسمها في نفس السطر وبتتضاف للمخزن مع الحفظ
function Lines({ rows, setRows, ingredients }) {
  const change = (i, key, value) => setRows(rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  const of = (id) => (id === 'new' ? null : ingredients.find((g) => g.id === Number(id)));
  const costOf = (r) => (r.ingredientId === 'new' ? Number(r.unitCost) || 0 : of(r.ingredientId)?.unit_cost || 0);
  const total = rows.reduce((s, r) => s + costOf(r) * (Number(r.qty) || 0), 0);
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
                  <option value="new">+ خامة جديدة…</option>
                  {ingredients.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                {r.ingredientId === 'new' && (
                  <div className="new-ingredient">
                    <input placeholder="اسم الخامة الجديدة" value={r.newName || ''} onChange={(e) => change(i, 'newName', e.target.value)} />
                    <input type="number" min="0" step="any" placeholder="سعر الوحدة" value={r.unitCost || ''} onChange={(e) => change(i, 'unitCost', e.target.value)} />
                  </div>
                )}
              </td>
              <td><input type="number" min="0" step="any" value={r.qty} onChange={(e) => change(i, 'qty', e.target.value)} /></td>
              <td>
                {r.ingredientId === 'new'
                  ? <select value={r.unit || 'جرام'} onChange={(e) => change(i, 'unit', e.target.value)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
                  : of(r.ingredientId)?.unit}
              </td>
              <td>{fmt(costOf(r) * (Number(r.qty) || 0))}</td>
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

// الوصفة زي ما هتتخصم فعلاً: التيك أواي بتغليفه، والترابيزة بالكوباية والطبق الداخلي
function ServedAs({ id, rows, data, pack }) {
  const [away, setAway] = useState(true);
  const isPack = (r) => pack.ids.includes(Number(r.ingredientId));
  const rules = (pack.rules[id] || []).filter((r) => away || r.dine);
  const own = rows.filter((r) => Number(r.qty) > 0 && r.ingredientId && (away || !pack.inside || !isPack(r)));
  const list = [...own, ...rules.filter((r) => !own.some((o) => Number(o.ingredientId) === r.ingredientId))].map((r) => {
    const g = data.ingredients.find((i) => i.id === Number(r.ingredientId));
    return { name: g?.name || r.newName || 'خامة جديدة…', unit: g?.unit || r.unit || 'جرام', qty: Number(r.qty), once: r.once, pack: isPack(r), cost: (g ? g.unit_cost : Number(r.unitCost) || 0) * Number(r.qty) };
  });
  const packs = list.filter((r) => r.pack);
  return (
    <div className="served">
      <div className="row"><h3>الأوردر بياخد إيه</h3><div className="chips"><button type="button" className={away ? 'on' : ''} onClick={() => setAway(true)}>تيك أواي</button><button type="button" className={away ? '' : 'on'} onClick={() => setAway(false)}>ترابيزة</button></div></div>
      <p><b>المكونات:</b> {list.filter((r) => !r.pack).map((r) => `${r.name} ${fmtQty(r.qty)} ${r.unit}`).join('، ') || '—'}</p>
      <p><b>التغليف:</b> {packs.map((r) => `${r.name} × ${fmtQty(r.qty)}${r.once ? ' (مرة للأوردر)' : ''}`).join('، ') || 'من غير تغليف'}</p>
      <p><b>التكلفة: {fmt(list.reduce((s, r) => s + r.cost, 0))} ج</b> <small>التغليف بيتعدل من الوصفات ← التغليف</small></p>
    </div>
  );
}

export const SUBS = ['الوصفات', 'التحضيرات', 'سجل الطبخات', 'التغليف', 'الأسعار والمكسب', 'أسعار الخامات', 'الجرد', 'هالك أخطاء', 'هالك وتواريخ صلاحية'];

export default function Recipes({ sub }) {
  const { run, toast, prompt, user } = useUi();
  const [data, setData] = useState(null);
  const [pack, setPack] = useState(null);
  const tab = sub || SUBS[0];
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState(null);
  const [batch, setBatch] = useState(null);
  const [ingredient, setIngredient] = useState(null);
  const [bulk, setBulk] = useState(false);
  const { section, inSection } = useSection(data?.products);
  const load = () => run(async () => { setPack(await call('packingRecipes')); setData(await call('kitchenData')); });
  useEffect(() => { load(); }, [tab === 'التغليف']);
  useEffect(() => { setSearch(''); }, [tab]);
  if (!data) return <Loader />;

  const openRecipe = (p) => setEdit({ kind: 'recipe', id: p.id, title: `وصفة ${p.name}`, rows: data.recipes.filter((r) => r.id === p.id) });
  const openPrep = (p) => setEdit({ kind: 'prep', id: p.id, title: `تحضير ${p.name}`, rows: p.items, yieldQty: p.yieldQty, unit: p.unit });
  const openNew = () => setEdit({ kind: 'new', title: 'وصفة جديدة', name: '', nameEn: '', category: section, price: '', rows: [{ ingredientId: '', qty: '' }] });
  const save = () => run(async () => {
    if (edit.kind === 'new') await call('createRecipe', { name: edit.name, nameEn: edit.nameEn, category: edit.category, price: edit.price, rows: edit.rows });
    else if (edit.kind === 'recipe') await call('saveRecipe', { productId: edit.id, rows: edit.rows });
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
            {can(user, 'recipes') && <button className="primary" onClick={openNew}>+ وصفة جديدة</button>}
            <button onClick={() => setIngredient({ name: '', unit: 'جرام', unitCost: '' })}>+ خامة جديدة</button>
            <button onClick={() => setBulk(true)}>+ خامة لقسم أو كذا منتج</button>
          </div>
          <Sections list={data.products} section={section} />
          <table>
            <thead><tr><th>المنتج</th><th>English</th><th>القسم</th><th>المكونات</th><th /></tr></thead>
            <tbody>
              {data.products.filter((p) => (search ? matches(`${p.name} ${p.nameEn || ''}`, search) : inSection(p))).map((p) => (
                <tr key={p.id}><td>{p.name}</td><td dir="ltr" data-keep="1">{p.nameEn}</td><td>{p.category}</td><td>{data.recipes.filter((r) => r.id === p.id).length}</td><td><button onClick={() => openRecipe(p)}>تعديل الوصفة</button></td></tr>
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
                <tr key={p.id}><td>{p.name}</td><td>{p.yieldQty ? `${fmtQty(p.yieldQty)} ${p.unit}` : '—'}</td><td>{fmt(p.batchCost)}</td><td>{fmt(p.unitCost)}</td><td>{fmtQty(p.stock)}</td>
                  <td>
                    <button onClick={() => openPrep(p)}>تعديل المكونات</button>{' '}
                    <button className="primary" disabled={!p.yieldQty || !p.items.length} onClick={() => setBatch({ ...p, count: 1 })}>تسجيل طبخة</button>
                  </td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'التغليف' && <PackingSetup />}
      {tab === 'الأسعار والمكسب' && <Pricing />}
      {tab === 'أسعار الخامات' && <Prices />}
      {tab === 'الجرد' && <Count />}
      {tab === 'هالك أخطاء' && <WasteErrors />}
      {tab === 'هالك وتواريخ صلاحية' && <WasteExpiry />}

      {tab === 'سجل الطبخات' && (
        <div className="card">
          <table>
            <thead><tr><th>الوقت</th><th>الصنف</th><th>عدد الطبخات</th><th>الناتج</th><th>التكلفة</th><th>بواسطة</th><th /></tr></thead>
            <tbody>{data.batches.map((b) => <tr key={b.id}><td>{b.at}</td><td>{b.name}</td><td>{fmt(b.count)}</td><td>{fmtQty(b.produced)} {b.unit}</td><td>{fmt(b.cost)}</td><td>{b.by}</td>
              <td><button className="danger" onClick={async () => { if (await prompt(`مسح طبخة ${b.name} (${b.at})؟ الخامات اللي اتخصمت هترجع للمخزن، والناتج هيتشال، وتختفي من الاستهلاك والإنتاج`, false)) run(async () => { await call('deleteBatch', { id: b.id }); toast('اتمسحت'); load(); }); }}>مسح</button></td></tr>)}</tbody>
          </table>
        </div>
      )}

      {edit && (
        <Modal title={edit.title} wide onClose={() => setEdit(null)}>
          {edit.kind === 'new' && (
            <div className="new-recipe">
              <Field label="الاسم بالعربي" value={simple(edit.name)} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              <Field label="الاسم بالإنجليزي" dir="ltr" value={edit.nameEn} onChange={(e) => setEdit({ ...edit, nameEn: e.target.value })} />
              <Field label="القسم" list="recipe-categories" value={edit.category} placeholder="اختار أو اكتب قسم جديد" onChange={(e) => setEdit({ ...edit, category: e.target.value })} />
              <SectionNames id="recipe-categories" list={data.products} />
              <Field label="سعر البيع" type="number" min="0" step="any" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} />
            </div>
          )}
          {edit.kind === 'prep' && <Field label={`كمية الناتج من الطبخة (${edit.unit})`} type="number" min="0" step="any" value={edit.yieldQty || ''} onChange={(e) => setEdit({ ...edit, yieldQty: e.target.value })} />}
          <Lines rows={edit.rows} setRows={(rows) => setEdit({ ...edit, rows })} ingredients={data.ingredients} />
          {edit.kind === 'recipe' && <ServedAs id={edit.id} rows={edit.rows} data={data} pack={pack} />}
          <button className="primary" onClick={save}>حفظ</button>
        </Modal>
      )}
      {bulk && <BulkIngredient data={data} units={UNITS} section={section} onClose={() => setBulk(false)} onDone={() => { setBulk(false); load(); }} />}
      {batch && (
        <Modal title={`طبخة ${batch.name}`} onClose={() => setBatch(null)}>
          <Field label="عدد الطبخات" type="number" min="0" step="any" value={batch.count} onChange={(e) => setBatch({ ...batch, count: e.target.value })} />
          <p>هيزيد {fmtQty(batch.yieldQty * batch.count)} {batch.unit} ويخصم مكوناتهم من المخزن.</p>
          <button className="primary" onClick={async () => {
            if (!(await prompt(`تأكيد طبخة ${batch.name} × ${batch.count}؟`, false))) return;
            run(async () => { await call('makeBatch', { id: batch.id, count: batch.count }); setBatch(null); toast('اتسجلت'); load(); });
          }}>تسجيل</button>
        </Modal>
      )}
      {ingredient && (
        <Modal title="خامة جديدة" onClose={() => setIngredient(null)}>
          <Field label="الاسم" value={simple(ingredient.name)} onChange={(e) => setIngredient({ ...ingredient, name: e.target.value })} />
          <label className="field"><span>الوحدة</span>
            <select value={ingredient.unit} onChange={(e) => setIngredient({ ...ingredient, unit: e.target.value })}>
              {UNITS.map((u) => <option key={u}>{u}</option>)}
            </select>
          </label>
          <Field label="سعر الوحدة" type="number" min="0" step="any" value={ingredient.unitCost} onChange={(e) => setIngredient({ ...ingredient, unitCost: e.target.value })} />
          <button className="primary" onClick={() => run(async () => { await call('addIngredient', ingredient); setIngredient(null); toast('اتضافت'); load(); })}>حفظ</button>
        </Modal>
      )}
    </div>
  );
}
