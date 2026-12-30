// طلبات الموردين: اللي وصل لحد الطلب متقسم على الموردين، والطلبيات اللي مستنية، وحد الطلب والمورد لكل خامة
import { useEffect, useState } from 'react';
import { Loader } from '../Logo';
import { call, fmt, fmtQty, matches, useUi } from '../ui';

export const SUBS = ['المطلوب دلوقتي', 'اتطلبت ومستنية', 'حد الطلب والموردين'];
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEK = [6, 0, 1, 2, 3, 4, 5];
const BIG = { جرام: 'كيلو', مل: 'لتر' };
const today = () => new Date().toLocaleDateString('en-CA');
// 5000 جرام (5 كيلو)
const amount = (qty, unit) => `${fmtQty(qty)} ${unit || ''}${BIG[unit] && qty >= 1000 ? ` (${fmt(qty / 1000)} ${BIG[unit]})` : ''}`;
const orderText = (cafe, items) => [`طلبية من ${cafe} — ${today()}`, ...items.map((i) => `- ${i.name}: ${amount(Number(i.qty), i.unit)}`)].join('\n');
const orderDoc = (supplier, items) => ({
  title: `طلبية ${supplier}`, range: today(), kpis: [],
  tables: [{ title: `طلبية ${supplier}`, headers: ['الخامة', 'الكمية المطلوبة'], nums: [], rows: items.map((i) => [i.name, amount(Number(i.qty), i.unit)]) }],
});

// النسخ الحديث مش متاح على التابلت (عنوان من غير https)، فبننسخ من خانة مؤقتة
function copyText(text) {
  const box = document.createElement('textarea');
  box.value = text;
  box.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.appendChild(box);
  box.select();
  const ok = document.execCommand('copy');
  box.remove();
  if (!ok) throw new Error('النسخ منفعش على الجهاز ده — استخدم طباعة الطلبية');
}

export default function SupplyOrders({ sub, onGo, tabs = [] }) {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const load = () => run(async () => setData(await call('supplyOrders')));
  useEffect(() => { load(); }, [sub]);
  if (!data) return <Loader />;
  const print = (supplier, items) => run(() => call('printReport', { paper: 'a4', doc: orderDoc(supplier, items) }));
  const copy = (items) => run(async () => { copyText(orderText(data.cafeName, items)); toast('اتنسخت — الزقها في الواتساب للمورد'); });
  const props = { data, load, print, copy, onGo, canBuy: tabs.some((t) => t.id === 'purchases') };
  if (sub === SUBS[1]) return <Waiting {...props} />;
  if (sub === SUBS[2]) return <Rules key={data.ingredients.length} {...props} />;
  return <Needed {...props} />;
}

function Needed({ data, load, print, copy, onGo }) {
  const { run, toast, prompt } = useUi();
  const [picked, setPicked] = useState({}); // اللي اتغيّر عن الافتراضي بس
  const [qty, setQty] = useState({});
  const isOn = (i) => picked[i.id] ?? i.low;
  const amountFor = (i) => qty[i.id] ?? i.qty;
  const chosen = (g) => g.items.filter(isOn).map((i) => ({ ...i, qty: amountFor(i) }));
  const cost = (list) => list.reduce((s, i) => s + (Number(i.qty) || 0) * i.unit_cost, 0);
  const all = data.groups.flatMap(chosen);
  const send = async (g) => {
    const items = chosen(g);
    if (!items.length) return toast('علّم على صنف واحد على الأقل', true);
    if (!(await prompt(`تسجيل إن الطلبية اتطلبت من ${g.name}؟ ${items.length} صنف`, false))) return undefined;
    return run(async () => {
      await call('sendSupplyOrder', { supplierId: g.id, items: items.map(({ id, qty: n }) => ({ id, qty: n })) });
      toast('اتسجلت الطلبية — مستنية توصل');
      load();
    });
  };
  const withItems = (g, fn) => { const items = chosen(g); if (items.length) fn(items); else toast('علّم على صنف واحد على الأقل', true); };
  return (
    <div className="page">
      <div className="kpis">
        {[['موردين هتطلب منهم', data.groups.filter((g) => chosen(g).length).length, ''], ['أصناف وصلت لحد الطلب', data.groups.flatMap((g) => g.items).filter((i) => i.low).length, ''], ['تكلفة تقديرية', fmt(cost(all)), 'ج']].map(([label, value, unit]) => <div className="kpi" key={label}><small>{label}</small><b>{value} <span>{unit}</span></b></div>)}
      </div>
      {data.noLevel > 0 && <div className="card row"><span className="grow">{`${data.noLevel} خامة لسه من غير حد طلب، فمش هتظهر هنا`}</span><button onClick={() => onGo('orders', SUBS[2])}>اكتب حد الطلب</button></div>}
      {!data.groups.length && <div className="card"><p>مفيش خامات وصلت لحد الطلب</p></div>}
      {data.groups.map((g) => (
        <div className="card" key={g.id ?? 0}>
          <h2>{g.name}</h2>
          <p className={g.wait === 0 ? 'warn' : 'muted-line'}>{g.wait === 0 ? 'ميعاد الطلبية النهارده' : `ميعاد الطلبية: ${g.wait === null ? 'أي يوم' : WEEKDAYS[g.order_day]}`}{g.wait > 0 && <> — {`فاضل ${g.wait} يوم`}</>}{g.phone && <> · <span dir="ltr">{g.phone}</span></>}</p>
          <div className="scroll-x">
            <table className="data">
              <thead><tr><th /><th>الخامة</th><th>الرصيد</th><th>حد الطلب</th><th>أقل كمية للطلب</th><th>استهلاك الأسبوع</th><th>الكمية المطلوبة</th><th>التكلفة التقديرية</th></tr></thead>
              <tbody>
                {g.items.map((i) => (
                  <tr key={i.id} className={isOn(i) ? '' : 'muted'}>
                    <td><input type="checkbox" className="tick" aria-label={i.name} checked={isOn(i)} onChange={() => setPicked({ ...picked, [i.id]: !isOn(i) })} /></td>
                    <td>{i.name}{i.soon && <small><br />قربت توصل للحد قبل الطلبية الجاية</small>}{i.stock <= 0 && <small className="neg"><br />خلصت</small>}</td>
                    <td>{fmtQty(i.stock)} {i.unit}</td><td>{fmtQty(i.reorder_level)}</td><td>{i.min_order ? fmtQty(i.min_order) : '—'}</td><td>{i.weekly ? fmtQty(i.weekly) : '—'}</td>
                    <td><input type="number" aria-label="الكمية المطلوبة" min={i.min_order || 0} step="any" value={amountFor(i)} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} /> <small>{BIG[i.unit] && Number(amountFor(i)) >= 1000 ? `${fmt(amountFor(i) / 1000)} ${BIG[i.unit]}` : i.unit}</small></td>
                    <td>{fmt((Number(amountFor(i)) || 0) * i.unit_cost)} ج</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row">
            <b className="grow">{`${chosen(g).length} صنف`} · {fmt(cost(chosen(g)))} ج</b>
            <button onClick={() => withItems(g, copy)}>نسخ الطلبية</button>
            <button onClick={() => withItems(g, (items) => print(g.name, items))}>طباعة الطلبية</button>
            <button className="primary" onClick={() => send(g)}>اتطلبت من المورد</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function Waiting({ data, load, print, copy, onGo, canBuy }) {
  const { run, toast, prompt } = useUi();
  const cancel = async (o) => {
    if (!(await prompt(`إلغاء طلبية ${o.supplier}؟ الأصناف هترجع في المطلوب`, false))) return;
    run(async () => { await call('cancelSupplyOrder', { id: o.id }); toast('اتلغت الطلبية'); load(); });
  };
  const receive = (o) => {
    sessionStorage.setItem('purchaseDraft', JSON.stringify({ supplierId: o.supplierId, items: o.items.map((i) => ({ id: i.id, qty: i.qty })) }));
    onGo('purchases');
  };
  return (
    <div className="page">
      <div className="card"><h2>اتطلبت ومستنية</h2><p className="muted-line">لما تسجل فاتورة المشتريات، الأصناف اللي وصلت بتتشال من هنا لوحدها.</p>{!data.waiting.length && <p>مفيش طلبيات مستنية</p>}</div>
      {data.waiting.map((o) => (
        <div className="card" key={o.id}>
          <h2>{o.supplier}</h2>
          <p className="muted-line">{`اتطلبت يوم ${o.at.slice(0, 10)}`} · {o.by}</p>
          <table className="data">
            <thead><tr><th>الخامة</th><th>الكمية المطلوبة</th></tr></thead>
            <tbody>{o.items.map((i) => <tr key={i.id}><td>{i.name}</td><td>{amount(i.qty, i.unit)}</td></tr>)}</tbody>
          </table>
          <div className="row">
            <span className="grow" />
            <button className="danger" onClick={() => cancel(o)}>إلغاء الطلبية</button>
            <button onClick={() => copy(o.items)}>نسخ الطلبية</button>
            <button onClick={() => print(o.supplier, o.items)}>طباعة الطلبية</button>
            {canBuy && <button className="primary" onClick={() => receive(o)}>وصلت — سجل الفاتورة</button>}
          </div>
        </div>
      ))}
    </div>
  );
}

function Rules({ data, load }) {
  const { run, toast } = useUi();
  const [edits, setEdits] = useState({});
  const [search, setSearch] = useState('');
  const [bare, setBare] = useState(false);
  const [cycle, setCycle] = useState(String(data.cycleDays));
  const set = (id, key, value) => setEdits({ ...edits, [id]: { ...edits[id], [key]: value } });
  const count = Object.keys(edits).length;
  const save = () => run(async () => {
    await call('saveSupplyRules', { rows: Object.entries(edits).map(([id, e]) => ({ id: Number(id), ...e })) });
    setEdits({});
    toast('اتحفظ');
    load();
  });
  const saveDays = (args) => run(async () => { await call('saveSupplyDays', args); toast('اتحفظ'); load(); });
  const rows = data.ingredients.filter((i) => matches(i.name, search) && (!bare || !(i.reorder_level > 0)));
  return (
    <div className="page">
      <div className="card">
        <h2>يوم الطلبية من كل مورد</h2>
        <form className="row" onSubmit={(e) => { e.preventDefault(); saveDays({ cycleDays: cycle }); }}>
          <label className="row"><span>الطلبية تكفي كام يوم</span><input type="number" min="1" max="60" value={cycle} onChange={(e) => setCycle(e.target.value)} /></label>
          <button>حفظ</button>
        </form>
        <p className="muted-line">الكمية المقترحة بتكفي المدة دي بس علشان الحاجة تفضل طازة وتواريخ الإنتاج متبعدش. 7 يعني طلبية كل أسبوع.</p>
        <div className="ctl-fields">
          {data.suppliers.map((s) => (
            <label className="ctl-line" key={s.id ?? 0}><span>{s.name}</span>
              <select value={s.order_day ?? ''} onChange={(e) => saveDays({ days: [{ id: s.id, day: e.target.value }] })}>
                <option value="">أي يوم</option>{WEEK.map((d) => <option key={d} value={d}>{WEEKDAYS[d]}</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>
      <div className="card">
        <h2>حد الطلب والمورد لكل خامة</h2>
        <p className="muted-line">لما الرصيد يوصل لحد الطلب، الخامة بتظهر في المطلوب تحت موردها، بكمية متقلش عن أقل كمية.</p>
        <div className="row">
          <input type="search" placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="check inline"><input type="checkbox" checked={bare} onChange={(e) => setBare(e.target.checked)} /> من غير حد طلب بس</label>
        </div>
        <table className="data">
          <thead><tr><th>الخامة</th><th>المورد</th><th>الوحدة</th><th>الرصيد</th><th>استهلاك الأسبوع</th><th>حد الطلب</th><th>أقل كمية للطلب</th></tr></thead>
          <tbody>
            {rows.map((i) => {
              const e = edits[i.id] || {};
              const number = (key, label) => <td><input type="number" aria-label={`${label} ${i.name}`} min="0" step="any" value={e[key] ?? (i[key] || '')} onChange={(ev) => set(i.id, key, ev.target.value)} /></td>;
              return (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td><select aria-label={`المورد ${i.name}`} value={(e.supplier_id === undefined ? i.supplier_id : e.supplier_id) ?? ''} onChange={(ev) => set(i.id, 'supplier_id', ev.target.value ? Number(ev.target.value) : null)}>{[...data.suppliers].sort((a, b) => (a.id === null ? -1 : b.id === null ? 1 : 0)).map((s) => <option key={s.id ?? 0} value={s.id ?? ''}>{s.name}</option>)}</select></td>
                  <td>{i.unit}</td><td>{fmtQty(i.stock)}</td><td>{i.weekly ? fmtQty(i.weekly) : '—'}</td>
                  {number('reorder_level', 'حد الطلب')}{number('min_order', 'أقل كمية للطلب')}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="ctl-save">
        <b>{count ? 'في تعديلات متحفظتش' : 'كل حاجة محفوظة'}</b>
        {count > 0 && <button onClick={() => setEdits({})}>رجوع عن التعديلات</button>}
        <button className="primary big" disabled={!count} onClick={save}>{count ? `حفظ ${count} خامة` : 'حفظ'}</button>
      </div>
    </div>
  );
}
