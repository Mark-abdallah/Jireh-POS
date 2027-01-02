// الأوردرات الملغية: إيه اللي اتلغى، بكام، ليه، ومين لغاه. والمراجعة عليها
import { useEffect, useState } from 'react';
import { Loader } from '../Logo';
import { call, fmt, today, useUi } from '../ui';

export default function Cancelled() {
  const { run, toast } = useUi();
  const [range, setRange] = useState({ from: `${today().slice(0, 7)}-01`, to: today() });
  const [pending, setPending] = useState(false);
  const [rows, setRows] = useState(null);
  const load = () => run(async () => setRows(await call('cancelledOrders', { ...range, pending })));
  useEffect(() => { load(); }, [range.from, range.to, pending]);
  if (!rows) return <Loader />;
  const waiting = rows.filter((r) => !r.reviewed_at).map((r) => r.id);
  const review = (ids) => run(async () => { const r = await call('reviewCancelled', { ids }); toast(`اتراجع ${r.reviewed} أوردر`); load(); });
  const who = new Map();
  for (const r of rows) who.set(r.by, { n: (who.get(r.by)?.n || 0) + 1, sum: (who.get(r.by)?.sum || 0) + (r.total || 0) });
  return (
    <div className="page">
      <div className="stats">
        <div className="stat"><small>عدد الأوردرات الملغية</small><b>{rows.length}</b></div>
        <div className="stat"><small>قيمتها</small><b>{fmt(rows.reduce((s, r) => s + (r.total || 0), 0))} ج</b></div>
        {[...who].map(([name, w]) => <div className="stat" key={name}><small>{`لغاها ${name}`}</small><b>{w.n}</b><small>{fmt(w.sum)} ج</small></div>)}
      </div>
      <div className="card">
        <div className="row">
          <label className="date"><span>من</span><input type="date" value={range.from} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
          <label className="date"><span>لـ</span><input type="date" value={range.to} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} /> اللي لسه متراجعش بس</label>
          <button className="primary" disabled={!waiting.length} onClick={() => review(waiting)}>راجعت الكل ({waiting.length})</button>
        </div>
        {!rows.length ? <p>مفيش أوردرات ملغية في الفترة دي</p> : (
          <table className="data">
            <thead><tr><th>الوقت</th><th>الأوردر</th><th>الأصناف</th><th>القيمة</th><th>السبب</th><th>لغاه</th><th>المراجعة</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.at.slice(0, 16)}</td>
                  <td><b>{`#${r.id}`}</b> <span>{r.table_no ? `ترابيزة ${r.table_no}` : r.type}</span>{r.waiter && <small> {r.waiter}</small>}<br /><small className={r.paid_at || r.sent ? 'warn' : ''}>{r.paid_at ? 'كان مدفوع' : r.sent ? 'كان في المطبخ' : 'قبل المطبخ'}</small></td>
                  <td><small>{r.items || '—'}</small></td><td>{r.total === null ? '—' : fmt(r.total)}</td><td><b>{r.reason}</b></td><td>{r.by}</td>
                  <td>{r.reviewed_at ? <small>✔ {r.reviewed_by} {r.reviewed_at.slice(0, 16)}</small> : <button onClick={() => review([r.id])}>راجعت</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
