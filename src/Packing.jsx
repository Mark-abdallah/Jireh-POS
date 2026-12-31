// التغليف: الكاشير بيضيفه على الأوردر بصفر، وإعداداته من صفحة لوحدها
import { useEffect, useState } from 'react';
import { Field, Modal, call, fmt, useUi } from './ui';

export function PackModal({ orderId, onDone, onClose }) {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [qty, setQty] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { run(async () => setData(await call('packing', { orderId }))); }, [orderId]);
  if (!data) return null;
  const set = (id, n) => setQty({ ...qty, [id]: Math.max(0, Math.min(999, Math.floor(Number(n)) || 0)) });
  const items = data.items.map((i) => ({ id: i.id, qty: qty[i.id] || 0 })).filter((i) => i.qty > 0);
  const save = () => run(async () => {
    setBusy(true);
    try {
      const r = await call('addPacking', { orderId, items });
      onDone(r);
      try { await call('print', { kind: 'kitchen', orderId, items: r.items }); toast('التغليف اتضاف واتبعت للمطبخ'); } catch { toast('التغليف اتضاف بس التيكت متطبعش — بلّغ المطبخ', true); }
    } finally { setBusy(false); }
  });
  return (
    <Modal title={`تغليف أوردر #${orderId}`} onClose={onClose}>
      {data.type === 'صالة' && <p className="notice">اسأل العميل: تحب نغلف لحضرتك الباقي؟</p>}
      {data.items.some((i) => i.suggest > 0) && <button onClick={() => setQty(Object.fromEntries(data.items.map((i) => [i.id, i.suggest])))}>غلف الأوردر كله</button>}
      {data.items.map((i) => (
        <div className="pack-row" key={i.id}>
          <div><b>{i.name}</b> <small className={i.stock <= 0 ? 'warn' : ''}>{`في المخزن ${fmt(i.stock)}`}</small></div>
          <div className="qty">
            <button aria-label="أقل" onClick={() => set(i.id, (qty[i.id] || 0) - 1)}>−</button>
            <input type="number" min="0" max="999" aria-label={`عدد ${i.name}`} value={qty[i.id] || ''} placeholder="0" onChange={(e) => set(i.id, e.target.value)} />
            <button aria-label="أكتر" onClick={() => set(i.id, (qty[i.id] || 0) + 1)}>+</button>
          </div>
        </div>
      ))}
      {!data.items.length && <p>مفيش خامات تغليف — ضيفها من الإعدادات ← التغليف</p>}
      <p className="muted-line">السعر صفر، وبيتخصم من المخزن.</p>
      <button className="primary big" disabled={busy || !items.length} onClick={save}>ضيف وابعت للمطبخ</button>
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
    <div className="card">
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
  );
}
