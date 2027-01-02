// إجمالي الخزن: كل خزنة فيها كام دلوقتي، وحركتها
import { useEffect, useState } from 'react';
import { Loader } from '../Logo';
import { boxName } from '../Transfer';
import { Field, Modal, call, fmt, same, useUi } from '../ui';

const nameOf = (box) => ({ drawer: 'كاش (الدرج)', safe: 'كاش بره الدرج' }[box] || boxName(box));
const ABOUT = {
  drawer: 'اللي المفروض يكون في الدرج النهارده.',
  safe: 'كاش الأيام اللي اتقفلت، بعد ما يتشال منه عهدة كل يوم والمصروفات الكاش اللي مش من الدرج.',
};

function SetBox({ row, onClose, onDone }) {
  const { run, toast } = useUi();
  const [form, setForm] = useState({ amount: '', note: '' });
  const save = (e) => { e.preventDefault(); run(async () => { await call('setBox', { box: row.box, ...form }); toast('اتسجل'); onDone(); }); };
  return (
    <Modal title={`الرصيد الفعلي: ${nameOf(row.box)}`} onClose={onClose}>
      <form onSubmit={save}>
        <p>{`البرنامج حاسب إن فيها ${fmt(row.balance)} ج. اكتب اللي موجود فعلا دلوقتي، وأي حركة بعد كده هتتحسب عليه.`}</p>
        <Field label="الرصيد الفعلي دلوقتي" required autoFocus type="number" min="0" step="any" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        <Field label="ملاحظة" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        <button className="primary big">حفظ الرصيد</button>
      </form>
    </Modal>
  );
}

export default function Boxes() {
  const { run } = useUi();
  const [data, setData] = useState(null);
  const [moves, setMoves] = useState(null); // { box, rows }
  const [setting, setSetting] = useState(null);
  const load = async () => { const d = await call('boxes'); setData(same(d)); };
  useEffect(() => {
    run(load);
    const timer = setInterval(() => load().catch(() => {}), 20000);
    return () => clearInterval(timer);
  }, []);
  if (!data) return <Loader />;
  const open = (box) => run(async () => setMoves({ box, rows: await call('boxMoves', { box }) }));
  return (
    <div className="page">
      <div className="stats"><div className="stat"><small>إجمالي الفلوس في كل الخزن</small><b>{fmt(data.total)} ج</b><small>{`يوم ${data.day}`}</small></div></div>
      <div className="grid boxes">
        {data.rows.map((r) => (
          <div className="card" key={r.box}>
            <h3>{nameOf(r.box)}</h3>
            <p className={r.balance < 0 ? 'box-sum warn' : 'box-sum'}><b>{fmt(r.balance)} ج</b></p>
            <p className="muted-line"><span>{`دخل النهارده ${fmt(r.came)} ج`}</span> · <span>{`خرج النهارده ${fmt(r.went)} ج`}</span></p>
            {ABOUT[r.box] && <p className="muted-line">{ABOUT[r.box]}</p>}
            {r.box !== 'drawer' && (r.set
              ? <p className="muted-line">{`آخر رصيد فعلي اتكتب: ${fmt(r.set.amount)} ج — ${r.set.by} يوم ${r.set.at.slice(0, 16)}`}</p>
              : <p className="warn-line">محسوب من أول تشغيل البرنامج. اكتب الرصيد الفعلي مرة علشان يبقى مظبوط.</p>)}
            <div className="row"><button onClick={() => open(r.box)}>الحركة</button>{r.box !== 'drawer' && <button onClick={() => setSetting(r)}>اكتب الرصيد الفعلي</button>}</div>
          </div>
        ))}
      </div>
      {setting && <SetBox row={setting} onClose={() => setSetting(null)} onDone={() => { setSetting(null); run(load); }} />}
      {moves && (
        <Modal title={`حركة ${nameOf(moves.box)}`} wide onClose={() => setMoves(null)}>
          {!moves.rows.length ? <p>مفيش حركة لسه</p> : (
            <table className="data">
              <thead><tr><th>الوقت</th><th>الحركة</th><th>التفاصيل</th><th>دخل</th><th>خرج</th><th>بواسطة</th></tr></thead>
              <tbody>{moves.rows.map((m, i) => <tr key={i}><td>{String(m.at || '').slice(0, 16)}</td><td>{m.what}</td><td>{m.note}</td><td>{m.amount >= 0 ? fmt(m.amount) : ''}</td><td>{m.amount < 0 ? fmt(-m.amount) : ''}</td><td>{m.by}</td></tr>)}</tbody>
            </table>
          )}
          <p className="muted-line">{moves.box === 'drawer' ? 'حركة النهارده.' : 'آخر 60 حركة.'}</p>
        </Modal>
      )}
    </div>
  );
}
