// طلب عميل مستني موافقة: بيظهر فوق أي شاشة، علشان الطلب ميقفش لو الكاشير مش على شاشة البيع
import { useEffect, useState } from 'react';
import { call, fmt, same, useUi } from './ui';

// رقم صفر = كود التيك أواي اللي قدام الكاشير
const nameOf = (r) => (r.table ? `ترابيزة ${r.table}` : `تيك أواي رقم ${r.id}`);

// الموافقة أو الرفض، واحدة هنا وفي شاشة البيع. بترجع null لو الكاشير رجع في كلامه
export async function decideRequest(r, ok, { prompt, toast }) {
  const reason = ok ? '' : await prompt(`سبب رفض طلب ${nameOf(r)} (بيظهر للعميل)`);
  if (!ok && !reason) return null;
  const out = await call('decideGuest', { id: r.id, ok, reason });
  toast(ok ? r.table ? `طلب ترابيزة ${r.table} نزل المطبخ` : `طلب التيك أواي نزل المطبخ — أوردر #${out.order.id}` : `اترفض طلب ${nameOf(r)}`);
  // auto: التيكت بيتطبع من غير ما يقفل الشاشة، ومش بنستنى الطابعة
  if (ok) call('print', { kind: 'kitchen', auto: true, orderId: out.order.id, items: out.items }).catch((e) => toast(e.message, true));
  window.dispatchEvent(new Event('alerts-now')); // كل تنبيهات الترابيزة تختفي حالاً
  return out;
}

export function RequestCard({ r, onDecide }) {
  const [busy, setBusy] = useState(false);
  const decide = async (ok) => { setBusy(true); try { await onDecide(r, ok); } finally { setBusy(false); } };
  return (
    <div className="card guest-request">
      <div>
        {r.table ? <h3>📱 ترابيزة {r.table} — طلب مستني موافقتك</h3> : <h3>{`📱 تيك أواي — طلب رقم ${r.id} مستني موافقتك`}</h3>}
        {r.items.map((i, n) => <div key={n}>{i.qty} × {i.name}{(i.options || i.note) && <small> {[i.options, i.note].filter(Boolean).join(' — ')}</small>}{i.addons?.map((a) => <div className="plus-row" key={a.id}>+ {a.n * i.qty} × {a.name}</div>)}</div>)}
        <small>{fmt(r.total)} ج · {r.at.slice(11, 16)} · {r.table ? 'من موبايل العميل: اتأكد إن في حد على الترابيزة' : 'العميل قدامك: أكد الطلب معاه'}</small>
      </div>
      <div className="row"><button className="primary" disabled={busy} onClick={() => decide(true)}>موافقة</button><button className="danger" disabled={busy} onClick={() => decide(false)}>رفض</button></div>
    </div>
  );
}

export default function GuestRequests({ every = 3000 }) {
  const { run, toast, prompt } = useUi();
  const [rows, setRows] = useState([]);
  const load = async () => { try { setRows(same(await call('guestRequests'))); } catch { /* هيحاول تاني */ } };
  useEffect(() => {
    load();
    const timer = setInterval(load, every);
    window.addEventListener('alerts-now', load);
    return () => { clearInterval(timer); window.removeEventListener('alerts-now', load); };
  }, [every]);
  return rows.map((r) => <RequestCard key={r.id} r={r} onDecide={(x, ok) => run(async () => { try { await decideRequest(x, ok, { prompt, toast }); } finally { await load(); } })} />);
}
