// مراجعة عمليات الكاشير: كل حاجة عملها غير البيع العادي بتستنى المحاسب أو صاحب الكافيه يعلّم عليها
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { ProofView, call, fmt, today, useUi } from '../ui';

export default function CashierReview() {
  const { run, toast } = useUi();
  const [pending, setPending] = useState(true);
  const [range, setRange] = useState({ from: `${today().slice(0, 7)}-01`, to: today() });
  const [rows, setRows] = useState(null);
  const [picked, setPicked] = useState({});
  const [wallets, setWallets] = useState([]);
  const load = () => run(async () => { setRows(await call('cashierOps', { ...range, pending })); setWallets(await call('walletPayments', range)); setPicked({}); });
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
      <div className="card">
        <h2>مدفوعات إنستاباي وفودافون كاش</h2>
        <p className="muted-line">كل دفعة بصورة الريسيت بتاعتها علشان تقارنها بالمحفظة. الإجمالي: {fmt(wallets.reduce((t, w) => t + w.amount, 0))} ج{wallets.some((w) => !w.photo) ? ` — ${wallets.filter((w) => !w.photo).length} من غير صورة` : ''}</p>
        <table>
          <thead><tr><th>الوقت</th><th>أوردر</th><th>الكاشير</th><th>الطريقة</th><th>المبلغ</th><th>الريسيت</th></tr></thead>
          <tbody>
            {wallets.map((w) => (
              <tr key={w.id}><td>{w.paid_at.slice(0, 16)}</td><td>{w.order_id ? `#${w.order_id}` : w.type}{w.table_no ? ` (ترابيزة ${w.table_no})` : ''}</td><td>{w.paid_by}</td><td>{w.method}</td><td><b>{fmt(w.amount)}</b></td>
                <td>{w.photo ? <ProofView file={w.photo} label="صورة الريسيت" /> : <small className="warn">من غير صورة</small>}</td></tr>
            ))}
          </tbody>
        </table>
        {!wallets.length && <p>مفيش مدفوعات محافظ في الفترة دي</p>}
      </div>
    </div>
  );
}
