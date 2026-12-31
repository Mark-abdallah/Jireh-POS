// تقييمات العملاء اللي بتتبعت من موبايلاتهم
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { call, fmt, today, useUi } from '../ui';

const FACE = { 4: '😍 ممتاز', 3: '🙂 كويس', 2: '😐 مقبول', 1: '🙁 وحش' };

function Rates({ title, first, rows }) {
  if (!rows.length) return null;
  return (
    <div className="card">
      <h2>{title}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>{first}</th><th>راضيين</th><th>ممتاز</th><th>كويس</th><th>مقبول</th><th>وحش</th><th>عدد التقييمات</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.name}><td>{r.name}</td><td><b className={r.happy < 60 ? 'warn' : ''}>{r.happy}%</b></td><td>{r.great}</td><td>{r.good}</td><td>{r.fair}</td><td>{r.bad}</td><td>{r.n}</td></tr>)}</tbody>
      </table></div>
    </div>
  );
}

function Topics({ data, onSaved }) {
  const { run, toast } = useUi();
  const [on, setOn] = useState(data.on);
  const [list, setList] = useState(data.topics);
  const change = (i, next) => setList(list.map((t, j) => (j === i ? { ...t, ...next } : t)));
  return (
    <div className="card">
      <h2>أسئلة التقييم</h2>
      <label className="check"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> العميل يقدر يقيّم من موبايله لما يطلب الحساب</label>
      <p className="muted-line">المنتجات اللي طلبها بتظهر له لوحدها، ودي الأسئلة اللي بتظهر معاها.</p>
      {list.map((t, i) => (
        <div className="row" key={t.id ?? `new${i}`}>
          <input aria-label="السؤال بالعربي" placeholder="السؤال بالعربي" value={t.name} onChange={(e) => change(i, { name: e.target.value })} />
          <input aria-label="السؤال بالإنجليزي" dir="ltr" placeholder="English" value={t.nameEn || ''} onChange={(e) => change(i, { nameEn: e.target.value })} />
          <button className="danger" onClick={() => setList(list.filter((_, j) => j !== i))}>شيل</button>
        </div>
      ))}
      <div className="row">
        <button onClick={() => setList([...list, { name: '', nameEn: '' }])}>+ سؤال</button>
        <button className="primary" onClick={() => run(async () => { await call('saveReviewTopics', { on, topics: list }); toast('اتحفظ'); await onSaved(); })}>حفظ</button>
      </div>
    </div>
  );
}

export default function Reviews() {
  const { run } = useUi();
  const [range, setRange] = useState({ from: `${today().slice(0, 7)}-01`, to: today() });
  const [data, setData] = useState(null);
  const [version, setVersion] = useState(0);
  const load = async () => { setData(await call('reviews', range)); setVersion((v) => v + 1); };
  useEffect(() => { run(load); }, [range]);
  if (!data) return <Loader />;
  const set = (key) => (e) => setRange({ ...range, [key]: e.target.value });
  return (
    <div className="page">
      <div className="row">
        <button onClick={() => setRange({ from: today(), to: today() })}>النهارده</button>
        <button onClick={() => setRange({ from: `${today().slice(0, 7)}-01`, to: today() })}>الشهر ده</button>
        <input type="date" value={range.from} onChange={set('from')} />
        <input type="date" value={range.to} onChange={set('to')} />
      </div>
      <div className="stats">
        <div className="stat"><span>عدد التقييمات</span><b>{fmt(data.total)}</b></div>
        <div className="stat"><span>راضيين (ممتاز وكويس)</span><b>{data.happy === null ? '—' : `${data.happy}%`}</b></div>
      </div>
      <Rates title="الخدمة والمكان" first="السؤال" rows={data.byTopic} />
      <Rates title="المنتجات" first="المنتج" rows={data.byItem} />
      <div className="card">
        <h2>آخر التقييمات</h2>
        <div className="table-wrap"><table>
          <thead><tr><th>الوقت</th><th>الأوردر</th><th>الويتر</th><th>التقييم</th><th>كلام العميل</th></tr></thead>
          <tbody>{data.rows.map((r) => (
            <tr key={r.id}><td>{r.at.slice(0, 16)}</td><td>#{r.orderId} <small>{r.tableNo ? `ترابيزة ${r.tableNo}` : 'تيك أواي'}</small></td><td>{r.waiter || '—'}</td>
              <td>{r.scores.map((s, i) => <div key={i} className={s.score === 1 ? 'warn' : ''}><span>{s.name}</span>: <span>{FACE[s.score]}</span>{s.note && <small className="review-note"> «{s.note}»</small>}</div>)}</td><td>{r.comment || '—'}</td></tr>
          ))}</tbody>
        </table></div>
        {!data.rows.length && <p>لسه مفيش تقييمات في الفترة دي</p>}
      </div>
      <Topics key={version} data={data} onSaved={load} />
    </div>
  );
}
