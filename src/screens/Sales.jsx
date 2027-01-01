// المبيعات وأداء الفريق: من غير تكلفة ولا ربح ولا مصروفات
import { useEffect, useState } from 'react';
import { call, fmt, today, useUi } from '../ui';
import { BarList } from '../Charts';

const MEDALS = ['🥇', '🥈', '🥉'];
const TABS = ['الملخص', 'الويترز والحوافز', 'الكاشير', 'التقفيلات', 'الإلغاءات'];

function Leaderboard({ title, data }) {
  const top = data.staff[0]?.sales || 1;
  return (
    <>
      <div className="stats">
        {data.staff.slice(0, 3).map((s, i) => (
          <div className="stat podium" key={s.name}><span>{MEDALS[i]}</span><b>{s.name}</b><small>{fmt(s.sales)} ج · {s.orders} أوردر</small></div>
        ))}
      </div>
      <div className="card">
        <h2>{title}</h2>
        <table>
          <thead><tr><th>الترتيب</th><th>الاسم</th><th>الأوردرات</th><th>الأصناف</th><th>المبيعات</th><th>متوسط الأوردر</th><th>من الأول</th><th>أكتر أصناف باعها</th></tr></thead>
          <tbody>
            {data.staff.map((s, i) => (
              <tr key={s.name}>
                <td>{MEDALS[i] ?? i + 1}</td><td>{s.name}</td><td>{s.orders}</td><td>{s.items}</td><td><b>{fmt(s.sales)}</b></td><td>{fmt(s.sales / s.orders)}</td>
                <td>{Math.round((s.sales / top) * 100)}%</td>
                <td><small>{data.products.filter((p) => p.name === s.name).slice(0, 3).map((p) => `${p.product} (${p.qty})`).join('، ')}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.staff.length && <p>لسه مفيش مبيعات في الفترة دي</p>}
      </div>
    </>
  );
}

export function Waiters() {
  const { run, prompt } = useUi();
  const [list, setList] = useState([]);
  const [name, setName] = useState('');
  const load = () => run(async () => setList(await call('waiters')));
  useEffect(() => { load(); }, []);
  return (
    <div className="card">
      <h2>أسماء الويترز</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { await call('saveWaiter', { name }); setName(''); load(); }); }}>
        <input placeholder="اسم الويتر" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="primary">إضافة</button>
      </form>
      <div className="chips">
        {list.map((w) => <button key={w} title="دوس للإيقاف" onClick={async () => { if (await prompt(`إيقاف ${w}؟`, false)) run(async () => { await call('removeWaiter', { name: w }); load(); }); }}>{w} ✕</button>)}
      </div>
    </div>
  );
}

export { TABS as SUBS };

export default function Sales({ sub }) {
  const { run } = useUi();
  const [range, setRange] = useState({ from: today(), to: today() });
  const tab = sub || TABS[0];
  const [data, setData] = useState(null);
  useEffect(() => { run(async () => setData(await call('salesReport', range))); }, [range]);
  const set = (key) => (e) => setRange({ ...range, [key]: e.target.value });

  return (
    <div className="page">
      <div className="row">
        <button onClick={() => setRange({ from: today(), to: today() })}>النهارده</button>
        <button onClick={() => setRange({ from: `${today().slice(0, 7)}-01`, to: today() })}>الشهر ده</button>
        <input type="date" value={range.from} onChange={set('from')} />
        <input type="date" value={range.to} onChange={set('to')} />
      </div>
      {data && tab === 'الملخص' && (
        <>
          <div className="stats">
            {[['عدد الأوردرات', data.orders], ['إجمالي المبيعات', data.gross], ['الخصومات', data.discount], ['الضيافة', data.hospitality], ...(data.events ? [['رسوم حجز ومناسبات', data.events]] : []), ['صافي المبيعات', data.net]]
              .map(([label, value]) => <div className="stat" key={label}><small>{label}</small><b>{fmt(value)}</b></div>)}
          </div>
          <div className="grid">
            <BarList title="الأصناف (بالكمية)" rows={data.products.map((p) => ({ label: p.name, value: p.qty }))} />
            <BarList title="طرق الدفع" rows={[...data.byMethod, ...(data.creditGiven ? [{ method: 'آجل على العملاء', amount: data.creditGiven }] : [])].map((m) => ({ label: m.method, value: m.amount }))} />
            <BarList title="صالة / تيك أواي" rows={data.byType.map((t) => ({ label: t.type, value: t.amount }))} />
          </div>
        </>
      )}
      {data && tab === 'الويترز والحوافز' && (
        <>
          <Leaderboard title="ترتيب الويترز" data={data.waiters} />
          <Waiters />
        </>
      )}
      {data && tab === 'الكاشير' && <Leaderboard title="مين باع إيه (الكاشير)" data={data.cashiers} />}
      {data && tab === 'التقفيلات' && (
        <div className="card">
          <table>
            <thead><tr><th>اليوم</th><th>قفل بواسطة</th><th>الوقت</th><th>المفروض كاش</th><th>الفعلي</th><th>فرق الكاش</th><th>فرق الإلكتروني</th><th>ملاحظات</th><th /></tr></thead>
            <tbody>
              {data.closings.map((c) => (
                <tr key={c.id}>
                  <td>{c.business_date}</td><td>{c.closed_by}</td><td>{c.closed_at}</td><td>{fmt(c.expected_cash)}</td><td>{fmt(c.actual_cash)}</td>
                  <td>{fmt(c.actual_cash - c.expected_cash)}</td><td>{fmt(c.actual_electronic - c.expected_electronic)}</td><td>{c.note}</td>
                  <td><button onClick={() => run(() => call('print', { kind: 'daily', id: c.id }))}>طباعة A4</button>{' '}<button onClick={() => run(() => call('print', { kind: 'daySlip', id: c.id }))}>إيصال</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.closings.length && <p>مفيش تقفيلات في الفترة دي</p>}
        </div>
      )}
      {data && tab === 'الإلغاءات' && (
        <div className="card">
          <table>
            <thead><tr><th>الوقت</th><th>مين</th><th>العملية</th><th>التفاصيل</th></tr></thead>
            <tbody>{data.cancellations.map((c, i) => <tr key={i}><td>{c.at}</td><td>{c.user}</td><td>{c.action}</td><td>{c.details}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
