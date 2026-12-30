// تغيير وحدة خامة: يحوّل كل الأرقام، أو يصلّح اسم الوحدة بس
import { useEffect, useState } from 'react';
import { Field, Modal, call, fmtQty, useUi } from './ui';

export const UNITS = ['جرام', 'كيلو', 'مل', 'لتر', 'قطعة', 'فتلة', 'معلقة', 'علبة', 'كيس', 'زجاجة', 'كرتونة'];
// الوحدة الكبيرة ← الصغيرة وعددها
const KNOWN = [['كيلو', 'جرام', 1000], ['لتر', 'مل', 1000]];
const cost = (v) => String(Number(Number(v).toPrecision(6)));

export default function UnitChange({ id, onClose, onDone }) {
  const { run, toast } = useUi();
  const [plan, setPlan] = useState(null);
  const [choice, setChoice] = useState('');
  const [other, setOther] = useState('');
  const [convert, setConvert] = useState(true);
  const [flip, setFlip] = useState(false); // false: 1 جديدة = كام قديمة
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { run(async () => setPlan(await call('unitPlan', { id }))); }, [id]);
  if (!plan) return null;
  const to = choice === 'other' ? other.trim() : choice;
  const pick = (unit) => {
    setChoice(unit);
    const big = KNOWN.find(([b, s]) => b === unit && s === plan.unit);
    const small = KNOWN.find(([b, s]) => s === unit && b === plan.unit);
    setFlip(!!small);
    setRate(big || small ? String((big || small)[2]) : '');
  };
  const n = Number(rate);
  const factor = !convert ? 1 : n > 0 ? (flip ? n : 1 / n) : 0;
  const ready = to && to !== plan.unit && factor > 0;
  const liquid = [['جرام', 'لتر'], ['لتر', 'جرام']].some(([a, b]) => a === plan.unit && b === to);
  return (
    <Modal title={`وحدة ${plan.name}`} onClose={onClose}>
      <p>الوحدة دلوقتي: <b>{plan.unit}</b></p>
      <label className="field"><span>الوحدة الجديدة</span>
        <select value={choice} onChange={(e) => pick(e.target.value)}>
          <option value="">— اختار —</option>
          {UNITS.filter((u) => u !== plan.unit).map((u) => <option key={u} value={u}>{u}</option>)}
          <option value="other">وحدة تانية…</option>
        </select>
      </label>
      {choice === 'other' && <Field label="اسم الوحدة" value={other} onChange={(e) => setOther(e.target.value)} />}
      {to && (
        <>
          <label className="check"><input type="radio" name="unit-mode" checked={convert} onChange={() => setConvert(true)} /> حوّل الكميات والأسعار للوحدة الجديدة</label>
          <label className="check"><input type="radio" name="unit-mode" checked={!convert} onChange={() => setConvert(false)} /> اسم الوحدة بس كان غلط، والأرقام صح</label>
        </>
      )}
      {to && convert && (
        <>
          <label className="field"><span>{flip ? `1 ${plan.unit} فيه كام ${to}؟` : `1 ${to} فيه كام ${plan.unit}؟`}</span>
            <input type="number" min="0" step="any" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
          <button type="button" onClick={() => { setFlip(!flip); setRate(''); }}>⇄ اكتبها بالعكس</button>
          {liquid && !flip && <p className="muted-line">المية واللبن اللتر حوالي 1000 جرام، والعسل والصوصات التقيلة أكتر</p>}
        </>
      )}
      {ready && (
        <>
          <table>
            <thead><tr><th /><th>قبل</th><th>بعد</th></tr></thead>
            <tbody>
              <tr><td>الرصيد</td><td>{fmtQty(plan.stock)} {plan.unit}</td><td>{fmtQty(plan.stock * factor)} {to}</td></tr>
              <tr><td>سعر الوحدة</td><td>{cost(plan.unit_cost)} ج</td><td>{cost(plan.unit_cost / factor)} ج</td></tr>
              {plan.sample && <tr><td>{plan.sample.name}</td><td>{fmtQty(plan.sample.qty)} {plan.unit}</td><td>{fmtQty(plan.sample.qty * factor)} {to}</td></tr>}
            </tbody>
          </table>
          {convert && !!plan.recipes && <p className="muted-line">هتتحول في {plan.recipes} وصفة، والتكلفة هتفضل زي ما هي</p>}
          {convert && factor !== 1 && !!plan.together.length && <p className="warn-line">أنواع اللبن بتتبدل مكان بعض في الأوردر، فهتتحول معاها: {plan.together.join('، ')}</p>}
        </>
      )}
      <button className="primary" disabled={!ready || busy} onClick={() => run(async () => {
        setBusy(true);
        try { await call('changeUnit', { id, unit: to, factor }); toast('الوحدة اتغيرت'); onDone(); } finally { setBusy(false); }
      })}>تغيير الوحدة</button>
    </Modal>
  );
}
