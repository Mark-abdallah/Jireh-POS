// الحجوزات والمناسبات: حجز ترابيزات بوقت، والسعر بيتحسب لوحده من التسعيرة، والاتفاق في الملاحظات
import { useEffect, useState } from 'react';
import { Loader } from '../Logo';
import { Field, Modal, call, can, fmt, today, useUi, matches, simple } from '../ui';

const EMPTY = { kind: '', customer: '', phone: '', day: today(), time: '18:00', hours: '3', tables: [], guests: '', cake: false, food: false, fee: '', minPerson: '', note: '' };
const span = (e) => `${e.starts_at.slice(0, 10)} — ${e.starts_at.slice(11)} لـ ${e.ends_at.slice(11)}`;

function EventForm({ data, initial, onDone, onClose }) {
  const { run, toast } = useUi();
  const [form, setForm] = useState({ ...EMPTY, kind: data.pricing[0]?.name, ...initial });
  const [q, setQ] = useState(null);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => run(async () => { const r = await call('quoteEvent', form); if (alive) setQ(r); }), 200);
    return () => { alive = false; clearTimeout(timer); };
  }, [form.kind, form.guests, form.hours, form.day, form.time, form.cake, form.food]);
  const busy = q?.busy || {};
  const toggle = (t) => setForm({ ...form, tables: form.tables.includes(t) ? form.tables.filter((x) => x !== t) : [...form.tables, t] });
  const fee = form.fee === '' ? q?.total || 0 : Number(form.fee);
  const minPerson = form.minPerson === '' ? q?.minPerson || 0 : Number(form.minPerson);
  return (
    <Modal title={form.id ? `تعديل حجز #${form.id}` : 'حجز جديد'} wide onClose={onClose}>
      <div className="two-cols">
        <div>
          <label className="field"><span>المناسبة</span>
            <select value={form.kind} onChange={set('kind')}>{data.pricing.map((k) => <option key={k.name}>{k.name}</option>)}</select>
          </label>
          <Field label="صاحب الحجز" value={form.customer} onChange={set('customer')} />
          <Field label="الموبايل" value={form.phone} onChange={set('phone')} />
          <Field label="اليوم" type="date" value={form.day} onChange={set('day')} />
          <Field label="من الساعة" type="time" value={form.time} onChange={set('time')} />
          <Field label="عدد الساعات" type="number" min="0.5" max="24" step="0.5" value={form.hours} onChange={set('hours')} />
          {q?.ends && <p className="muted-line">الترابيزات محجوزة لحد {q.ends}</p>}
          <Field label="عدد الأفراد" type="number" min="1" value={form.guests} onChange={set('guests')} />
          <label className="check"><input type="checkbox" checked={!!form.cake} onChange={set('cake')} /> تورتة من بره</label>
          <label className="check"><input type="checkbox" checked={!!form.food} onChange={set('food')} /> أكل من بره</label>
        </div>
        <div>
          <span className="field-title">الترابيزات ({form.tables.length ? [...form.tables].sort((a, b) => a - b).join('، ') : 'اختار'})</span>
          <div className="pick-tables">
            {Array.from({ length: data.tableCount }, (_, i) => i + 1).map((t) => (
              <button type="button" key={t} className={form.tables.includes(t) ? 'on' : ''} disabled={!!busy[t] && !form.tables.includes(t)} title={busy[t] ? `محجوزة: ${busy[t]}` : ''} onClick={() => toggle(t)}>{t}</button>
            ))}
          </div>
          {form.tables.some((t) => busy[t]) && <p className="warn-line">{form.tables.filter((t) => busy[t]).map((t) => `ترابيزة ${t} محجوزة لـ ${busy[t]}`).join('، ')}</p>}
          <div className="quote">
            {q?.lines.map((l) => <div className="line" key={l.label}><span>{l.label}</span><b>{fmt(l.amount)} ج</b></div>)}
            {q && !q.lines.length && <p className="muted-line">مفيش تسعيرة متسجلة للمناسبة دي — اكتب السعر المتفق عليه، أو سجّل التسعيرة من «التسعير»</p>}
            <div className="line"><span>السعر من التسعيرة</span><b>{fmt(q?.total)} ج</b></div>
          </div>
          <Field label="السعر المتفق عليه (سيبه فاضي = التسعيرة)" type="number" min="0" value={form.fee} placeholder={String(q?.total ?? '')} onChange={set('fee')} />
          <Field label="مينيمم تشارج للفرد (سيبه فاضي = التسعيرة)" type="number" min="0" value={form.minPerson} placeholder={String(q?.minPerson ?? '')} onChange={set('minPerson')} />
          {minPerson > 0 && Number(form.guests) > 0 && <p className="muted-line">أقل طلبات للحجز {fmt(minPerson * Number(form.guests))} ج. لو طلبوا أقل، الفرق بيتضاف على الفاتورة.</p>}
          <label className="field"><span>الاتفاق والملاحظات</span><textarea rows="4" value={form.note} onChange={set('note')} /></label>
          <div className="total">رسوم الحجز: {fmt(fee)} ج</div>
          <button className="primary big" onClick={() => run(async () => { const e = await call('saveEvent', form); toast(`اتسجل حجز #${e.id} — ${fmt(e.fee)} ج`); onDone(); })}>حفظ الحجز</button>
        </div>
      </div>
    </Modal>
  );
}

function PricingForm({ data, onDone, onClose }) {
  const { run, toast } = useUi();
  const keys = Object.keys(data.labels);
  const [kinds, setKinds] = useState(data.pricing.map((k) => ({ ...k })));
  const put = (i, key, value) => setKinds(kinds.map((k, j) => (j === i ? { ...k, [key]: value } : k)));
  return (
    <Modal title="تسعير الحجوزات والمناسبات" wide onClose={onClose}>
      <p className="muted-line">الرسوم = سعر الحجز + (الأفراد × ضيافة الفرد) + (الساعات بعد الساعات اللي من غير حساب × سعر الساعة) + التورتة أو الأكل من بره. المينيمم تشارج: أقل طلبات لكل فرد، ولو طلبوا أقل الفرق بيتضاف.</p>
      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>المناسبة</th>{keys.map((k) => <th key={k}>{data.labels[k]}</th>)}<th /></tr></thead>
          <tbody>
            {kinds.map((k, i) => (
              <tr key={i}>
                <td><input value={simple(k.name)} onChange={(e) => put(i, 'name', e.target.value)} /></td>
                {keys.map((r) => <td key={r}><input className="num-in" type="number" min="0" step="any" value={k[r]} onChange={(e) => put(i, r, e.target.value)} /></td>)}
                <td><button className="danger" onClick={() => setKinds(kinds.filter((_, j) => j !== i))}>شيل</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button onClick={() => setKinds([...kinds, { name: '', ...Object.fromEntries(keys.map((k) => [k, 0])) }])}>+ نوع مناسبة</button>
        <button className="primary" onClick={() => run(async () => { await call('saveEventPricing', { kinds }); toast('اتحفظت التسعيرة'); onDone(); })}>حفظ التسعيرة</button>
      </div>
    </Modal>
  );
}

export default function Events() {
  const { run, toast, prompt, user } = useUi();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [pricing, setPricing] = useState(false);
  const [past, setPast] = useState(false);
  const [search, setSearch] = useState('');
  const load = () => run(async () => { setData(await call('events', past ? {} : { from: new Date(Date.now() - 86400000).toLocaleDateString('en-CA') })); setForm(null); setPricing(false); });
  useEffect(() => { load(); }, [past]);
  if (!data) return <Loader />;
  const rows = data.rows.filter((e) => (past || e.status === 'active') && matches(`${e.customer} ${e.phone} ${e.kind} ${e.note} ${e.starts_at}`, search));
  const live = rows.filter((e) => e.status === 'active');
  const edit = (e) => setForm({ id: e.id, kind: e.kind, customer: e.customer, phone: e.phone || '', day: e.starts_at.slice(0, 10), time: e.starts_at.slice(11), hours: String(e.hours), tables: e.tables, guests: String(e.guests), cake: !!e.cake, food: !!e.food, fee: String(e.fee), minPerson: String(e.min_person), note: e.note || '' });
  const cancel = async (e) => {
    const reason = await prompt(`سبب إلغاء حجز ${e.customer}`);
    if (reason) run(async () => { await call('cancelEvent', { id: e.id, reason }); toast('الحجز اتلغى والترابيزات فضيت'); load(); });
  };
  return (
    <div className="page">
      <div className="card">
        <div className="row">
          <button className="primary" onClick={() => setForm({})}>+ حجز جديد</button>
          {can(user, 'recipes') && <button onClick={() => setPricing(true)}>التسعير</button>}
          <input placeholder="بحث بالاسم أو الموبايل أو التاريخ" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="check"><input type="checkbox" checked={past} onChange={(e) => setPast(e.target.checked)} /> القديم والملغي كمان</label>
        </div>
        <div className="stats">
          <div className="stat"><small>حجوزات</small><b dir="ltr">{live.length}</b></div>
          <div className="stat"><small>رسوم متفق عليها</small><b dir="ltr">{fmt(live.reduce((s, e) => s + e.fee, 0))}</b></div>
          <div className="stat"><small>لسه متحاسبتش</small><b dir="ltr">{fmt(live.filter((e) => !e.billed).reduce((s, e) => s + e.fee, 0))}</b></div>
        </div>
        <h2>الحجوزات والمناسبات</h2>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>#</th><th>المناسبة</th><th>صاحب الحجز</th><th>الميعاد</th><th>الترابيزات</th><th>الأفراد</th><th>الرسوم</th><th>مينيمم للفرد</th><th>الاتفاق</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td>{e.id}</td><td>{e.kind}</td><td>{e.customer}{e.phone && <small> {e.phone}</small>}</td><td>{span(e)}</td><td>{e.tables.join('، ')}</td><td>{e.guests}</td>
                  <td>{fmt(e.fee)}</td><td>{fmt(e.min_person)}</td><td><small>{e.status === 'cancelled' ? `اتلغى: ${e.cancel_reason}` : e.note}</small></td>
                  <td>{e.state}{e.orderId ? <small> — أوردر #{e.orderId}</small> : ''}</td>
                  <td>{e.status === 'active' && !e.billed && <><button onClick={() => edit(e)}>تعديل</button> <button className="danger" onClick={() => cancel(e)}>إلغاء</button></>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p className="empty">مفيش حجوزات</p>}
      </div>
      {form && <EventForm data={data} initial={form} onDone={load} onClose={() => setForm(null)} />}
      {pricing && <PricingForm data={data} onDone={load} onClose={() => setPricing(false)} />}
    </div>
  );
}
