// الحجوزات والمناسبات: حجز ترابيزات بوقت، والسعر بيتحسب لوحده من التسعيرة، والاتفاق في الملاحظات
import { useEffect, useState } from 'react';
import { Loader } from '../Logo';
import { Field, Modal, ProofPhoto, ProofView, call, can, fmt, today, useUi, matches, simple, PayProof } from '../ui';

const EMPTY = { kind: '', customer: '', phone: '', day: today(), time: '18:00', hours: '3', tables: [], guests: '', cake: false, food: false, span: '', decor: '', decorPrice: '', decorCost: '', fee: '', minPerson: '', note: '' };
const span = (e) => `${e.starts_at.slice(0, 10)} — ${e.starts_at.slice(11)} لـ ${e.ends_at.slice(11)}`;

const NO_PAY = { amount: '', method: 'كاش', photo: '' };
const half = (v, pct) => Math.round(v * pct) / 100;
// مبلغ وطريقة دفع وصورة التحويل (للديبوزيت والمشتريات والرد)
function PayFields({ label, value, onChange, methods, placeholder, photo = 'صورة التحويل', always = false, need = false }) {
  const set = (key) => (e) => onChange({ ...value, [key]: e.target.value });
  return (
    <>
      <div className="row">
        <Field label={label} type="number" min="0" step="any" value={value.amount} placeholder={placeholder} onChange={set('amount')} />
        <label className="field"><span>طريقة الدفع</span><select value={value.method} onChange={set('method')}>{methods.map((m) => <option key={m}>{m}</option>)}</select></label>
      </div>
      {value.method !== 'كاش' ? <PayProof method={value.method} value={value.photo} onChange={(p) => onChange({ ...value, photo: p })} label={always ? `${photo} (${value.method})` : undefined} /> : always && Number(value.amount) > 0 && <ProofPhoto value={value.photo} onChange={(p) => onChange({ ...value, photo: p })} label={photo} required={need} />}
    </>
  );
}

// وقت الشيفتات المختارة: من بداية أولهم لنهاية آخرهم
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
function spanOf(shifts, picked) {
  const list = shifts.filter((_, i) => picked.includes(i));
  const start = minutes(list[0].from);
  let end = start;
  for (const s of list) end += (((minutes(s.to) - end) % 1440) + 1440) % 1440 || 1440;
  return { time: list[0].from, hours: String((end - start) / 60), span: list.length === shifts.length && shifts.length > 1 ? 'يوم كامل' : list.map((s) => s.name).join(' + ') };
}

function EventForm({ data, initial, onDone, onClose }) {
  const { run, toast } = useUi();
  const [form, setForm] = useState({ ...EMPTY, kind: data.pricing[0]?.name, ...initial });
  const [q, setQ] = useState(null);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => run(async () => { const r = await call('quoteEvent', form); if (alive) setQ(r); }), 200);
    return () => { alive = false; clearTimeout(timer); };
  }, [form.kind, form.guests, form.hours, form.day, form.time, form.cake, form.food, form.decorPrice]);
  const [hint, setHint] = useState(null);
  const [deposit, setDeposit] = useState(NO_PAY);
  useEffect(() => {
    if (!data.canHint || !form.day || !form.time || !(Number(form.hours) > 0 && Number(form.hours) <= 24)) { setHint(null); return undefined; }
    let alive = true;
    const timer = setTimeout(() => run(async () => { const r = await call('eventHint', { day: form.day, time: form.time, hours: form.hours }); if (alive) setHint(r); }), 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [form.day, form.time, form.hours]);
  const { shifts, pct } = data.policy;
  const picked = form.span === 'يوم كامل' ? shifts.map((_, i) => i) : shifts.map((_, i) => i).filter((i) => form.span.split(' + ').includes(shifts[i].name));
  const pickShifts = (next) => setForm({ ...form, ...(next.length ? spanOf(shifts, next) : { span: '' }) });
  // تعديل الساعة بالإيد يعني مش شيفت
  const setTime = (key) => (e) => setForm({ ...form, [key]: e.target.value, span: '' });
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
          <span className="field-title">مدة الحجز</span>
          <div className="chips">
            <button type="button" className={!picked.length ? 'on' : ''} onClick={() => pickShifts([])}>بالساعات</button>
            {shifts.map((s, i) => <button type="button" key={s.name} className={picked.includes(i) && picked.length < shifts.length ? 'on' : ''} onClick={() => pickShifts(picked.length === shifts.length ? [i] : picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i].sort())}>{s.name}<br /><small dir="ltr">{s.from}–{s.to}</small></button>)}
            {shifts.length > 1 && <button type="button" className={picked.length === shifts.length ? 'on' : ''} onClick={() => pickShifts(shifts.map((_, i) => i))}>يوم كامل</button>}
          </div>
          <Field label="من الساعة" type="time" value={form.time} onChange={setTime('time')} />
          <Field label="عدد الساعات" type="number" min="0.5" max="24" step="0.5" value={form.hours} onChange={setTime('hours')} />
          {q?.ends && <p className="muted-line">الترابيزات محجوزة لحد {q.ends}</p>}
          <Field label="عدد الأفراد" type="number" min="1" value={form.guests} onChange={set('guests')} />
          <label className="check"><input type="checkbox" checked={!!form.cake} onChange={set('cake')} /> تورتة من بره</label>
          <label className="check"><input type="checkbox" checked={!!form.food} onChange={set('food')} /> أكل من بره</label>
          <Field label="الديكور (لو هيتعمل ديكور معين)" value={form.decor} onChange={set('decor')} placeholder="مثلاً: بالونات دهبي وخلفية صور" />
          <div className="row">
            <Field label="سعر الديكور على العميل" type="number" min="0" step="any" value={form.decorPrice} onChange={set('decorPrice')} />
            <Field label="هيتكلف علينا" type="number" min="0" step="any" value={form.decorCost} onChange={set('decorCost')} />
          </div>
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
          {hint && (
            <div className="hint">
              {hint.average === null ? <span>لسه مفيش مبيعات متسجلة ليوم {hint.weekday} قبل كده علشان يتحسب متوسط</span> : (
                <>
                  <div>متوسط مبيعات يوم {hint.weekday} في نفس الوقت: <b>{fmt(hint.average)} ج</b> <button type="button" onClick={() => setForm({ ...form, fee: String(hint.average) })}>اكتبه في السعر</button></div>
                  <small>من آخر {hint.days.length} أيام {hint.weekday}، وأعلى يوم فيهم {fmt(hint.max)} ج</small>
                  <div className="hint-days">{hint.days.map((d) => <small key={d.day}>{d.day.slice(5)} <b>{fmt(d.sales)}</b></small>)}</div>
                </>
              )}
            </div>
          )}
          <Field label="السعر المتفق عليه (سيبه فاضي = التسعيرة)" type="number" min="0" value={form.fee} placeholder={String(q?.total ?? '')} onChange={set('fee')} />
          <Field label="مينيمم تشارج للفرد (سيبه فاضي = التسعيرة)" type="number" min="0" value={form.minPerson} placeholder={String(q?.minPerson ?? '')} onChange={set('minPerson')} />
          {minPerson > 0 && Number(form.guests) > 0 && <p className="muted-line">أقل طلبات للحجز {fmt(minPerson * Number(form.guests))} ج. لو طلبوا أقل، الفرق بيتضاف على الفاتورة.</p>}
          <label className="field"><span>الاتفاق والملاحظات</span><textarea rows="4" value={form.note} onChange={set('note')} /></label>
          <div className="total">رسوم الحجز: {fmt(fee)} ج</div>
          {form.id ? <p className="muted-line">الديبوزيت والمشتريات من زرار «الديبوزيت والمشتريات» جنب الحجز</p> : (
            <div className="event-fee">
              <PayFields label="الديبوزيت المدفوع دلوقتي" value={deposit} onChange={setDeposit} methods={data.methods} placeholder={String(half(fee, pct))} need={data.requirePhotos} />
              {fee > 0 && pct > 0 && <button type="button" onClick={() => setDeposit({ ...deposit, amount: String(half(fee, pct)) })}>{pct}% = {fmt(half(fee, pct))} ج</button>}
              {Number(deposit.amount) > 0 && <p className="muted-line">الباقي يوم المناسبة {fmt(fee - Number(deposit.amount))} ج</p>}
            </div>
          )}
          <button className="primary big" onClick={() => run(async () => {
            const e = await call('saveEvent', { ...form, deposit });
            toast(`اتسجل حجز #${e.id} — ${fmt(e.fee)} ج`);
            onDone();
            if (!form.id) call('print', { kind: 'booking', id: e.id }).catch((x) => toast(x.message, true));
          })}>{form.id ? 'حفظ الحجز' : 'حفظ الحجز وطباعة الريسيت'}</button>
        </div>
      </div>
    </Modal>
  );
}

// فلوس الحجز: الديبوزيت اللي اتدفع أو اترد، والمشتريات الخاصة بالمناسبة
function MoneyForm({ data, event: e, setEvent, onClose }) {
  const { run, toast, prompt, user } = useUi();
  const [pay, setPay] = useState(NO_PAY);
  const [buy, setBuy] = useState({ ...NO_PAY, item: '', qty: '' });
  const [back, setBack] = useState(null);
  const open = e.status === 'active' && !e.billed;
  const save = (name, args, message) => run(async () => { setEvent(await call(name, args)); toast(message); setPay(NO_PAY); setBuy({ ...NO_PAY, item: '', qty: '' }); setBack(null); });
  const left = Math.max(0, half(e.fee, data.policy.pct) - e.deposit);
  return (
    <Modal title={`حجز #${e.id} — ${e.customer}`} wide onClose={onClose}>
      <div className="stats">
        {[['قيمة الحجز', e.fee], ['الديبوزيت المدفوع', e.deposit], ['الباقي', e.rest], ['مشتريات المناسبة', e.bought]].map(([l, v]) => <div className="stat" key={l}><small>{l}</small><b dir="ltr">{fmt(v)}</b></div>)}
      </div>
      <div className="two-cols">
        <div>
          <h3>الديبوزيت</h3>
          <table><tbody>
            {e.deposits.map((d) => (
              <tr key={d.id}><td>{d.at.slice(0, 16)}</td><td>{d.amount < 0 ? 'اترد' : 'اتدفع'} {d.method}{d.note && <small> {d.note}</small>}</td><td>{fmt(d.amount)}</td><td>{d.by}</td>
                <td><ProofView file={d.photo} label="صورة" />{open && !d.closed_at && <button className="danger" onClick={async () => { if (await prompt(`إلغاء حركة ديبوزيت ${fmt(d.amount)} ج؟`, false)) save('voidEventDeposit', { id: d.id }, 'اتلغت'); }}>إلغاء</button>}</td></tr>
            ))}
          </tbody></table>
          {!e.deposits.length && <p>لسه مدفعش ديبوزيت</p>}
          {open && e.rest > 0 && (
            <div className="event-fee">
              <PayFields label="ديبوزيت جديد" value={pay} onChange={setPay} methods={data.methods} placeholder={left ? String(left) : ''} need={data.requirePhotos} />
              <button className="primary" disabled={!(Number(pay.amount) > 0)} onClick={() => save('addEventDeposit', { eventId: e.id, ...pay }, 'اتسجل الديبوزيت')}>تسجيل الديبوزيت</button>
            </div>
          )}
          {open && e.deposit > 0 && can(user, 'discount') && !back && <button onClick={() => setBack({ ...NO_PAY, reason: '' })}>رد جزء من الديبوزيت من غير إلغاء الحجز</button>}
          {back && (
            <div className="event-fee">
              <PayFields label="المبلغ المردود" value={back} onChange={setBack} methods={data.methods} />
              <Field label="السبب" value={back.reason} onChange={(x) => setBack({ ...back, reason: x.target.value })} />
              <button className="danger" onClick={() => save('refundEventDeposit', { eventId: e.id, ...back }, 'اتسجل الرد')}>رد المبلغ</button>
            </div>
          )}
          <button className="primary big" onClick={() => run(() => call('print', { kind: 'booking', id: e.id }))}>طباعة ريسيت الحجز</button>
        </div>
        <div>
          <h3>مشتريات خاصة بالمناسبة</h3>
          <table><tbody>
            {e.purchases.map((p) => (
              <tr key={p.id}><td>{p.item}{p.qty ? ` × ${fmt(p.qty)}` : ''}</td><td>{fmt(p.total)}</td><td>{p.method}</td><td>{p.by}</td>
                <td><ProofView file={p.photo} label="الفاتورة" />{!p.closed_at && <button className="danger" onClick={async () => { const reason = await prompt(`سبب إلغاء ${p.item}`); if (reason) save('voidEventPurchase', { id: p.id, reason }, 'اتلغت'); }}>إلغاء</button>}</td></tr>
            ))}
          </tbody></table>
          {!e.purchases.length && <p>مفيش مشتريات للمناسبة دي</p>}
          {e.status === 'active' && (
            <div className="event-fee">
              {e.decor && <button type="button" onClick={() => setBuy({ ...buy, item: `ديكور: ${e.decor}`, amount: e.decor_cost ? String(e.decor_cost) : '' })}>تكلفة الديكور{e.decor_cost > 0 ? ` (${fmt(e.decor_cost)} ج)` : ''}</button>}
              <Field label="اشتريت إيه" value={buy.item} onChange={(x) => setBuy({ ...buy, item: x.target.value })} />
              <Field label="الكمية (لو في)" type="number" min="0" step="any" value={buy.qty} onChange={(x) => setBuy({ ...buy, qty: x.target.value })} />
              <PayFields label="بكام" value={buy} onChange={setBuy} methods={data.methods} photo="صورة الفاتورة / الإيصال" always need={data.requirePhotos} />
              <button className="primary" disabled={!buy.item || !(Number(buy.amount) > 0)} onClick={() => save('addEventPurchase', { eventId: e.id, ...buy }, 'اتسجلت وراحت لفواتير المشتريات')}>تسجيل المشتريات</button>
              <p className="muted-line">بتتضاف لفواتير المشتريات وبتتخصم من ربح المناسبة. الحاجة اللي هتتباع للعميل «منتج اسبيشيال» اكتب توريدها هناك بس علشان متتحسبش مرتين.</p>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// إلغاء الحجز: البرنامج بيحسب المردود من السياسة
function CancelForm({ data, event: e, onDone, onClose }) {
  const { run, toast, user } = useUi();
  const [reason, setReason] = useState('');
  const [back, setBack] = useState({ ...NO_PAY, amount: String(e.refund?.amount ?? 0) });
  const kept = Math.round((e.deposit - (Number(back.amount) || 0)) * 100) / 100;
  return (
    <Modal title={`إلغاء حجز ${e.customer}`} onClose={onClose}>
      <form onSubmit={(x) => { x.preventDefault(); run(async () => {
        const r = await call('cancelEvent', { id: e.id, reason, refund: back.amount, method: back.method, photo: back.photo });
        toast('الحجز اتلغى والترابيزات فضيت');
        onDone();
        if (e.deposit > 0) call('print', { kind: 'booking', id: r.id }).catch((err) => toast(err.message, true));
      }); }}>
        <Field label="سبب الإلغاء" required autoFocus value={reason} onChange={(x) => setReason(x.target.value)} />
        {e.deposit > 0 && (
          <>
            <div className="line"><span>الديبوزيت المدفوع</span><b>{fmt(e.deposit)} ج</b></div>
            <p className="hint">{e.refund.why}: يرد {e.refund.pct}% = {fmt(e.refund.amount)} ج</p>
            <PayFields label="هيترد للعميل" value={back} onChange={setBack} methods={data.methods} />
            <div className="line"><span>هيفضل للكافيه (إيراد)</span><b>{fmt(kept)} ج</b></div>
            {!can(user, 'discount') && <p className="muted-line">أكتر من المبلغ ده محتاج حد معاه صلاحية الخصم</p>}
          </>
        )}
        <button className="danger big">تأكيد إلغاء الحجز</button>
      </form>
    </Modal>
  );
}

function PricingForm({ data, onDone, onClose }) {
  const { run, toast } = useUi();
  const keys = Object.keys(data.labels);
  const [p, setP] = useState({ ...data.policy });
  const setPolicy = (key) => (e) => setP({ ...p, [key]: e.target.value });
  const setShift = (i, key, value) => setP({ ...p, shifts: p.shifts.map((s, j) => (j === i ? { ...s, [key]: value } : s)) });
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
      </div>
      <div className="two-cols">
        <div>
          <h3>الديبوزيت وسياسة الإلغاء</h3>
          <Field label="الديبوزيت المقترح (% من قيمة الحجز)" type="number" min="0" max="100" step="any" value={p.pct} onChange={setPolicy('pct')} />
          <Field label="يرد بالكامل لو اتلغى قبل الميعاد بكام ساعة" type="number" min="0" step="any" value={p.fullHours} onChange={setPolicy('fullHours')} />
          <Field label="بعد كده يرد كام % من الديبوزيت" type="number" min="0" max="100" step="any" value={p.latePct} onChange={setPolicy('latePct')} />
          <label className="field"><span>الجملة اللي في ريسيت الحجز (سيبها فاضية = بتتكتب لوحدها من الأرقام)</span><textarea rows="4" value={p.text} placeholder={simple(data.autoText.ar)} onChange={setPolicy('text')} /></label>
          <label className="field"><span>نفس الجملة بالإنجليزي</span><textarea rows="4" dir="ltr" data-keep="1" value={p.textEn} placeholder={data.autoText.en} onChange={setPolicy('textEn')} /></label>
        </div>
        <div>
          <h3>الشيفتات</h3>
          {p.shifts.map((s, i) => (
            <div className="row" key={i}>
              <Field label="الاسم" value={s.name} onChange={(e) => setShift(i, 'name', e.target.value)} />
              <Field label="من" type="time" value={s.from} onChange={(e) => setShift(i, 'from', e.target.value)} />
              <Field label="لـ" type="time" value={s.to} onChange={(e) => setShift(i, 'to', e.target.value)} />
              {p.shifts.length > 1 && <button className="danger" onClick={() => setP({ ...p, shifts: p.shifts.filter((_, j) => j !== i) })}>شيل</button>}
            </div>
          ))}
          <button onClick={() => setP({ ...p, shifts: [...p.shifts, { name: '', from: p.shifts.at(-1).to, to: '' }] })}>+ شيفت</button>
          <Field label="متوسط المبيعات من آخر كام أسبوع" type="number" min="1" max="52" step="1" value={p.weeks} onChange={setPolicy('weeks')} />
        </div>
      </div>
      <button className="primary big" onClick={() => run(async () => { await call('saveEventPolicy', p); await call('saveEventPricing', { kinds }); toast('اتحفظت التسعيرة'); onDone(); })}>حفظ</button>
    </Modal>
  );
}

export default function Events() {
  const { run, user } = useUi();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [pricing, setPricing] = useState(false);
  const [money, setMoney] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [past, setPast] = useState(false);
  const [search, setSearch] = useState('');
  const load = () => run(async () => { setData(await call('events', past ? {} : { from: new Date(Date.now() - 86400000).toLocaleDateString('en-CA') })); setForm(null); setPricing(false); setCancelling(null); });
  useEffect(() => { load(); }, [past]);
  if (!data) return <Loader />;
  const rows = data.rows.filter((e) => (past || e.status === 'active') && matches(`${e.customer} ${e.phone} ${e.kind} ${e.note} ${e.decor || ''} ${e.starts_at}`, search));
  const live = rows.filter((e) => e.status === 'active');
  const edit = (e) => setForm({ id: e.id, kind: e.kind, customer: e.customer, phone: e.phone || '', day: e.starts_at.slice(0, 10), time: e.starts_at.slice(11), hours: String(e.hours), tables: e.tables, guests: String(e.guests), cake: !!e.cake, food: !!e.food, span: e.span || '', decor: e.decor || '', decorPrice: e.decor_price ? String(e.decor_price) : '', decorCost: e.decor_cost ? String(e.decor_cost) : '', fee: String(e.fee), minPerson: String(e.min_person), note: e.note || '' });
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
          <div className="stat"><small>ديبوزيت مدفوع</small><b dir="ltr">{fmt(live.filter((e) => !e.billed).reduce((s, e) => s + e.deposit, 0))}</b></div>
          <div className="stat"><small>لسه متحاسبتش</small><b dir="ltr">{fmt(live.filter((e) => !e.billed).reduce((s, e) => s + e.rest, 0))}</b></div>
        </div>
        <h2>الحجوزات والمناسبات</h2>
        <div className="table-wrap">
          <table className="data bookings">
            <thead><tr><th>#</th><th>صاحب الحجز</th><th>الميعاد</th><th>الرسوم</th><th>ديبوزيت</th><th>الباقي</th><th>الاتفاق</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td>{e.id}</td>
                  <td><b>{e.customer}</b><small>{e.kind}</small>{e.phone && <small>{e.phone}</small>}</td>
                  <td>{span(e)}{e.span && <small>{e.span}</small>}<small>ترابيزات {e.tables.join('، ')} — {e.guests} فرد</small></td>
                  <td>{fmt(e.fee)}{e.min_person > 0 && <small>مينيمم للفرد {fmt(e.min_person)}</small>}</td>
                  <td>{fmt(e.status === 'cancelled' ? e.kept : e.deposit)}</td><td>{e.status === 'cancelled' || e.billed ? '—' : fmt(e.rest)}</td>
                  <td>{e.status === 'cancelled' ? <small>اتلغى: {e.cancel_reason}</small> : <>{e.decor && <small>ديكور: {e.decor}</small>}<small>{e.note}</small></>}</td>
                  <td>{e.state}{e.orderId ? <small>أوردر #{e.orderId}</small> : ''}</td>
                  <td><div className="nowrap-actions"><button className="primary" onClick={() => setMoney(e)}>الديبوزيت والمشتريات</button>{e.status === 'active' && !e.billed && <><button onClick={() => edit(e)}>تعديل</button><button className="danger" onClick={() => setCancelling(e)}>إلغاء</button></>}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p className="empty">مفيش حجوزات</p>}
      </div>
      {form && <EventForm data={data} initial={form} onDone={load} onClose={() => setForm(null)} />}
      {money && <MoneyForm data={data} event={money} setEvent={setMoney} onClose={() => { setMoney(null); load(); }} />}
      {cancelling && <CancelForm data={data} event={cancelling} onDone={load} onClose={() => setCancelling(null)} />}
      {pricing && <PricingForm data={data} onDone={load} onClose={() => setPricing(false)} />}
    </div>
  );
}
