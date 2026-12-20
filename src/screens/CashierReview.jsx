// مراجعة عمليات الكاشير: كل حاجة عملها غير البيع العادي بتستنى المحاسب أو صاحب الكافيه يعلّم عليها
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { call, today, useUi } from '../ui';

export default function CashierReview() {
  const { run, toast } = useUi();
  const [pending, setPending] = useState(true);
  const [range, setRange] = useState({ from: `${today().slice(0, 7)}-01`, to: today() });
  const [rows, setRows] = useState(null);
  const [picked, setPicked] = useState({});
  const load = () => run(async () => { setRows(await call('cashierOps', { ...range, pending })); setPicked({}); });
  useEffect(() => { load(); }, [range.from, range.to, pending]);
  if (!rows) return <Loader />;
  const open = rows.filter((r) => !r.reviewed_at);
  const ids = Object.keys(picked).filter((k) => picked[k]).map(Number);
  const review = (list) => run(async () => { await call('reviewOps', { ids: list }); toast(`اتراجع ${list.length} عملية`); load(); });
  return (
    <div className="page">
      <div className="card">
        <div className="row">
          <label className="date"><span>من</span><input type="date" value={range.from} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
          <label className="date"><span>لـ</span><input type="date" value={range.to} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} /> اللي لسه متراجعش بس</label>
          <button disabled={!ids.length} onClick={() => review(ids)}>راجعت المختار ({ids.length})</button>
          <button className="primary" disabled={!open.length} onClick={() => review(open.map((r) => r.id))}>راجعت الكل ({open.length})</button>
        </div>
        <p className="muted-line">كل عملية عملها الكاشير أو المدير (مصروف، مشتريات، سلفة، ضيافة، هالك، تقفيل، إلغاء…) بتفضل هنا لحد ما تراجعها. البيع العادي مش بيظهر.</p>
        <table>
          <thead><tr><th /><th>الوقت</th><th>مين</th><th>العملية</th><th>التفاصيل</th><th>المراجعة</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{!r.reviewed_at && <input type="checkbox" checked={!!picked[r.id]} onChange={(e) => setPicked({ ...picked, [r.id]: e.target.checked })} />}</td>
                <td>{r.at.slice(0, 16)}</td><td>{r.user}</td><td><b>{r.action}</b></td><td><small>{r.details}</small></td>
                <td>{r.reviewed_at ? <small>✔ {r.reviewed_by} {r.reviewed_at.slice(0, 16)}</small> : <button onClick={() => review([r.id])}>راجعت</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>مفيش عمليات مستنية مراجعة</p>}
      </div>
    </div>
  );
}
