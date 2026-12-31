// التغليف: الكاشير بيضيفه على الأوردر بصفر، وإعداداته من صفحة لوحدها
import { useEffect, useState } from 'react';
import { Field, Modal, call, fmt, matches, useUi } from './ui';

export function PackModal({ orderId, onDone, onClose }) {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [pick, setPick] = useState({}); // { رقم السطر: عدد } اللي العميل عايز يغلفه
  const [extra, setExtra] = useState({}); // تعديل الكاشير على الأدوات المحسوبة
  const [busy, setBusy] = useState(false);
  useEffect(() => { run(async () => setData(await call('packing', { orderId }))); }, [orderId]);
  if (!data) return null;
  // أدوات الأصناف المتعلم عليها، واللي «مرة للأوردر» بتتحسب مرة
  const tools = {};
  for (const l of data.lines) for (const p of pick[l.itemId] ? l.packs : []) tools[p.id] = p.once ? Math.max(tools[p.id] || 0, p.qty) : (tools[p.id] || 0) + p.qty * pick[l.itemId];
  const count = (id) => Math.max(0, (tools[id] || 0) + (extra[id] || 0));
  const set = (id, n) => setExtra({ ...extra, [id]: Math.max(0, Math.min(999, Math.floor(Number(n)) || 0)) - (tools[id] || 0) });
  const choose = (l, n) => setPick({ ...pick, [l.itemId]: Math.max(0, Math.min(l.left, n)) });
  const items = data.items.map((i) => ({ id: i.id, qty: count(i.id) })).filter((i) => i.qty > 0);
  const lines = data.lines.map((l) => ({ itemId: l.itemId, qty: pick[l.itemId] || 0 })).filter((l) => l.qty > 0);
  const open = data.lines.filter((l) => l.left > 0);
  const save = () => run(async () => {
    setBusy(true);
    try {
      const r = await call('addPacking', { orderId, items, lines });
      onDone(r);
      try { await call('print', { kind: 'kitchen', orderId, items: r.items }); toast('التغليف اتضاف واتبعت للمطبخ'); } catch { toast('التغليف اتضاف بس التيكت متطبعش — بلّغ المطبخ', true); }
    } finally { setBusy(false); }
  });
  return (
    <Modal title={`تغليف أوردر #${orderId}`} onClose={onClose}>
      {data.type === 'صالة' && <p className="notice">اسأل العميل: تحب نغلف لحضرتك الباقي؟</p>}
      {data.auto.length > 0 && <p className="notice">{`بيتضاف لوحده: ${data.auto.map((p) => `${p.name} × ${fmt(p.qty)}`).join('، ')}. ضيف من هنا الزيادة بس.`}</p>}
      {data.lines.length > 0 && (
        <>
          <div className="row pack-head"><h3>علّم على اللي هيتغلف</h3>{open.length > 1 && <button onClick={() => setPick(Object.fromEntries(open.map((l) => [l.itemId, l.left])))}>غلف الأوردر كله</button>}</div>
          {data.lines.map((l) => (
            <div className="pack-row" key={l.itemId}>
              <label className="check"><input type="checkbox" checked={l.left ? !!pick[l.itemId] : true} disabled={!l.left} onChange={(e) => choose(l, e.target.checked ? l.left : 0)} /> <span>{pick[l.itemId] ? <b>{l.name}</b> : l.name}{!!pick[l.itemId] && l.packs.map((p) => <small key={p.id}>{`${data.items.find((i) => i.id === p.id)?.name} × ${p.once ? p.qty : p.qty * pick[l.itemId]}`}</small>)}{l.options && <small>{l.options}</small>}{l.packed > 0 && <small>{`اتغلف ${l.packed}`}</small>}{!l.packs.length && l.left > 0 && <small>ملوش تغليف محدد — اختاره من تحت</small>}</span></label>
              {l.left > 1 && !!pick[l.itemId] && (
                <div className="qty">
                  <button aria-label="أقل" onClick={() => choose(l, pick[l.itemId] - 1)}>−</button><span>{`${pick[l.itemId]} من ${l.left}`}</span><button aria-label="أكتر" onClick={() => choose(l, pick[l.itemId] + 1)}>+</button>
                </div>
              )}
            </div>
          ))}
          <h3>أدوات التغليف</h3>
        </>
      )}
      {data.items.map((i) => (
        <div className={count(i.id) ? 'pack-row on' : 'pack-row'} key={i.id}>
          <div>{i.name} <small className={i.stock <= 0 ? 'warn' : ''}>{`في المخزن ${fmt(i.stock)}`}</small></div>
          <div className="qty">
            <button aria-label="أقل" onClick={() => set(i.id, count(i.id) - 1)}>−</button>
            <input type="number" min="0" max="999" aria-label={`عدد ${i.name}`} value={count(i.id) || ''} placeholder="0" onChange={(e) => set(i.id, e.target.value)} />
            <button aria-label="أكتر" onClick={() => set(i.id, count(i.id) + 1)}>+</button>
          </div>
        </div>
      ))}
      {!data.items.length && <p>مفيش خامات تغليف — ضيفها من الإعدادات ← التغليف</p>}
      <p className="muted-line">السعر صفر، وبيتخصم من المخزن.</p>
      <button className="primary big" disabled={busy || (!items.length && !lines.length)} onClick={save}>ضيف وابعت للمطبخ</button>
    </Modal>
  );
}

export function PackingSetup() {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [fresh, setFresh] = useState(null);
  const load = async () => setData(await call('packingSetup'));
  useEffect(() => { run(load); }, []);
  if (!data) return null;
  const ids = data.rows.map((r) => r.id);
  const save = (next) => run(async () => { await call('savePacking', { inside: data.inside, ids, ...next }); toast('اتحفظ'); await load(); });
  return (
    <>
    <PackRules key={JSON.stringify(data.groups) + ids.join()} data={data} reload={load} />
    <div className="card">
      <h2>خامات التغليف</h2>
      <label className="check"><input type="checkbox" checked={data.inside} onChange={(e) => save({ inside: e.target.checked })} /> أوردر الصالة بكوباية داخلية</label>
      <p className="muted-line">لما تكون متعلمة، أوردر الترابيزة مبيخصمش أكواب التيك أواي من المخزن. التيك أواي بيخصمها عادي.</p>
      <div className="row">
        <button onClick={() => setFresh({ name: '', unitCost: '' })}>+ تغليف جديد</button>
        <select value="" onChange={(e) => save({ ids: [...ids, Number(e.target.value)] })}>
          <option value="">+ خامة موجودة</option>
          {data.others.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
      </div>
      <p className="muted-line">دي الحاجات اللي بتظهر للكاشير في زرار «تغليف». سعرها للعميل صفر، والتكلفة بتتحسب من سعر الخامة.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>التغليف</th><th>تكلفة الوحدة</th><th>في المخزن</th><th>اتصرف في 30 يوم</th><th /></tr></thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.id}><td>{r.name}</td><td>{r.cost > 0 ? `${fmt(r.cost)} ج` : <span className="warn">لسه من غير تكلفة</span>}</td><td>{fmt(r.stock)}</td><td>{fmt(r.used)}</td>
                <td><button className="danger" onClick={() => save({ ids: ids.filter((id) => id !== r.id) })}>شيل</button></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {fresh && (
        <Modal title="تغليف جديد" onClose={() => setFresh(null)}>
          <Field label="اسم التغليف" value={fresh.name} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} />
          <Field label="تكلفة الوحدة" type="number" min="0" step="any" value={fresh.unitCost} onChange={(e) => setFresh({ ...fresh, unitCost: e.target.value })} />
          <button className="primary" disabled={!fresh.name.trim()} onClick={() => run(async () => { const id = await call('addIngredient', { ...fresh, unit: 'قطعة' }); setFresh(null); await save({ ids: [...ids, id] }); })}>حفظ</button>
        </Modal>
      )}
    </div>
    </>
  );
}

// تغليف التيك أواي التلقائي: كل مجموعة منتجات بتاخد إيه
function PackRules({ data, reload }) {
  const { run, toast, prompt } = useUi();
  const [groups, setGroups] = useState(data.groups);
  const [moved, setMoved] = useState({});
  const [picking, setPicking] = useState(null);
  const [search, setSearch] = useState('');
  const [dirty, setDirty] = useState(false);
  const groupOf = (p) => moved[p.id] ?? p.group;
  const change = (id, next) => { setGroups(groups.map((g) => (g.id === id ? { ...g, ...next } : g))); setDirty(true); };
  const item = (g, id, next) => change(g.id, { items: g.items.map((i) => (i.id === id ? { ...i, ...next } : i)) });
  const flip = (list, on) => { setMoved({ ...moved, ...Object.fromEntries(list.map((p) => [p.id, on ? picking : 0])) }); setDirty(true); };
  const nameOf = (id) => data.rows.find((r) => r.id === id)?.name;
  const active = groups.find((g) => g.id === picking);
  const sections = new Map();
  for (const p of data.products) if (matches(`${p.name} ${p.category}`, search)) sections.set(p.category, [...(sections.get(p.category) || []), p]);
  return (
    <div className="card">
      <h2>التغليف التلقائي للتيك أواي</h2>
      <p className="muted-line">كل صنف تيك أواي بياخد تغليف مجموعته لوحده وبيتخصم من المخزن. الكوباية بتيجي من وصفة المشروب نفسه حسب مقاسه. أوردر الترابيزة بياخد المكتوب قدامه «تيك أواي وصالة» بس.</p>
      <div className="row">
        <button className="primary" disabled={!dirty || groups.some((g) => !g.name.trim())} onClick={() => run(async () => { await call('savePackRules', { groups, products: moved }); toast('اتحفظ'); await reload(); setMoved({}); setDirty(false); })}>حفظ</button>
        <button onClick={() => { setGroups([...groups, { id: `new${Date.now()}`, name: '', items: [] }]); setDirty(true); }}>+ مجموعة</button>
        {dirty && <span className="warn-line">في تعديلات لسه متحفظتش</span>}
      </div>
      <div className="pack-groups">
        {groups.map((g) => (
          <div className="pack-group" key={g.id}>
            <input aria-label="اسم المجموعة" placeholder="اسم المجموعة" value={g.name} onChange={(e) => change(g.id, { name: e.target.value })} />
            {g.items.map((i) => (
              <div className="pack-rule" key={i.id}>
                <b>{nameOf(i.id)}</b>
                <input type="number" min="1" max="99" aria-label={`عدد ${nameOf(i.id)}`} value={i.qty} onChange={(e) => item(g, i.id, { qty: e.target.value })} />
                <select aria-label="لكل" value={i.once ? '1' : ''} onChange={(e) => item(g, i.id, { once: !!e.target.value })}><option value="">لكل صنف</option><option value="1">مرة للأوردر</option></select>
                <select aria-label="فين" value={i.dine ? '1' : ''} onChange={(e) => item(g, i.id, { dine: !!e.target.value })}><option value="">تيك أواي بس</option><option value="1">تيك أواي وصالة</option></select>
                <button className="danger" onClick={() => change(g.id, { items: g.items.filter((x) => x.id !== i.id) })}>شيل</button>
              </div>
            ))}
            <div className="row">
              <select value="" onChange={(e) => change(g.id, { items: [...g.items, { id: Number(e.target.value), qty: 1, once: false, dine: false }] })}>
                <option value="">+ تغليف</option>
                {data.rows.filter((r) => !g.items.some((i) => i.id === r.id)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <button onClick={() => { setSearch(''); setPicking(g.id); }}>{`المنتجات (${data.products.filter((p) => groupOf(p) === g.id).length})`}</button>
              <button className="danger" onClick={async () => { if (g.name && !(await prompt(`مسح مجموعة ${g.name}؟`, false))) return; setGroups(groups.filter((x) => x.id !== g.id)); setMoved(Object.fromEntries(Object.entries(moved).map(([k, v]) => [k, v === g.id ? 0 : v]))); setDirty(true); }}>مسح</button>
            </div>
          </div>
        ))}
      </div>
      {active && (
        <Modal title={`منتجات ${active.name}`} wide onClose={() => setPicking(null)}>
          <input type="search" placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="bulk-list sweet-products">
            {[...sections].map(([name, list]) => { const every = list.every((p) => groupOf(p) === picking); return (
              <div key={name}>
                <b>{name} <button type="button" onClick={() => flip(list, !every)}>{every ? 'شيل الكل' : 'اختار الكل'}</button></b>
                {list.map((p) => { const other = groupOf(p) !== picking && groups.find((x) => x.id === groupOf(p)); return <label className="check" key={p.id}><input type="checkbox" checked={groupOf(p) === picking} onChange={(e) => flip([p], e.target.checked)} /> <span>{p.name}{p.own && moved[p.id] === undefined ? <small> (متحدد في وصفته)</small> : other && <small> ({other.name})</small>}</span></label>; })}
              </div>
            ); })}
          </div>
          <button className="primary" onClick={() => setPicking(null)}>تم</button>
        </Modal>
      )}
    </div>
  );
}
