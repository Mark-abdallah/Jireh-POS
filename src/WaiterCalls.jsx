// نداء الويتر من الترابيزات: بيظهر فوق أي شاشة لحد ما حد يقول «رايح لهم»
import { useEffect, useRef, useState } from 'react';
import { call, same, useUi } from './ui';
import { playRing } from './ring';

// phone: موبايل الويتر — رنته بتتقفل من الإعدادات، والتنبيه بيفضل يظهر
export default function WaiterCalls({ phone }) {
  const { run } = useUi();
  const [calls, setCalls] = useState([]);
  const last = useRef(null);
  const load = async () => {
    try {
      const r = await call('waiterCalls');
      // أول ما يفتح وفي نداء مستني: يرن برضه
      if (r.last > (last.current ?? 0) && r.calls.length && (!phone || r.ring)) {
        playRing('waiter');
        if (phone) navigator.vibrate?.([300, 150, 300, 150, 500]);
      }
      last.current = r.last;
      setCalls(same(r.calls));
    } catch { /* هيحاول تاني */ }
  };
  useEffect(() => {
    load();
    const timer = setInterval(load, 3000);
    window.addEventListener('alerts-now', load);
    return () => { clearInterval(timer); window.removeEventListener('alerts-now', load); };
  }, []);
  if (!calls.length) return null;
  return (
    <div className="waiter-calls" role="alert">
      {calls.map((c) => (
        <div key={`${c.table}${c.bill ? 'b' : ''}`}>
          <span>{c.bill ? '🧾' : '🙋'} ترابيزة <b>{c.table}</b> {c.bill ? 'طالبة الحساب' : 'بتنادي الويتر'}{c.minutes > 0 && <small> من {c.minutes} دقيقة</small>}</span>
          <button className="primary" onClick={() => run(async () => { try { await call('answerWaiter', { table: c.table, bill: c.bill }); } finally { window.dispatchEvent(new Event('alerts-now')); } })}>رايح لهم</button>
        </div>
      ))}
    </div>
  );
}
