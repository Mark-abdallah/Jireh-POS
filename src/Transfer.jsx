// تحويل من خزنة لخزنة: الخزن هي طرق الدفع. إنستاباي والبنك خزنة واحدة
import { useState } from 'react';
import { Field, call, fmt, useUi } from './ui';

const CASH = 'كاش';
const EMPTY = { from: CASH, to: '', amount: '', reason: '', takenBy: '' };
const flat = (v) => v.replace(/[أإآ]/g, 'ا');
export const boxName = (m) => (m === CASH ? 'كاش (الدرج)' : /^انستا/.test(flat(m)) && !/بنك/.test(m) ? `${m} / البنك` : m);

export default function Transfer({ drawer, reload }) {
  const { run, toast, prompt, user } = useUi();
  const first = drawer.methods.find((m) => /^انستا/.test(flat(m))) || drawer.methods.find((m) => m !== CASH) || '';
  const [form, setForm] = useState({ ...EMPTY, to: first });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const has = (m) => (m === CASH ? drawer.expectedCash : drawer.electronicLeft.find((r) => r.method === m)?.amount || 0);
  const amount = Number(form.amount) || 0;
  const over = amount > has(form.from);
  const pick = (key, other) => (e) => setForm({ ...form, [key]: e.target.value, ...(e.target.value === form[other] ? { [other]: form[key] } : {}) });
  const box = (label, key, other) => (
    <label className="field"><span>{label}</span>
      <select value={form[key]} onChange={pick(key, other)}>{drawer.methods.map((m) => <option key={m} value={m}>{boxName(m)}</option>)}</select>
    </label>
  );
  const save = (e) => {
    e.preventDefault();
    run(async () => { await call('addTransfer', form); setForm({ ...EMPTY, from: form.from, to: form.to }); toast('اتحول'); reload(); });
  };
  if (drawer.methods.length < 2) return null;
  return (
    <div className="card">
      <h2>تحويل من خزنة لخزنة</h2>
      <p><small>نقل فلوس من مكان لمكان، زي كاش الدرج لما يتحول على إنستاباي. مش بيع ولا مصروف.</small></p>
      <form onSubmit={save}>
        {box('من خزنة', 'from', 'to')}
        <Field label="المبلغ اللي هيتحول" type="number" min="0" step="any" value={form.amount} onChange={set('amount')} />
        {form.from === CASH
          ? <p className={over ? 'warn-line' : 'muted-line'}>{`في الدرج دلوقتي ${fmt(has(CASH))} ج`}</p>
          : <p className="muted-line">{over ? `دخلها النهارده ${fmt(has(form.from))} ج بس، والباقي هيتحسب من رصيد الأيام اللي فاتت` : `فيها من النهارده ${fmt(has(form.from))} ج`}</p>}
        {box('إلى خزنة', 'to', 'from')}
        <Field label="السبب" value={form.reason} onChange={set('reason')} />
        <Field label="مين اللي أخد الفلوس" value={form.takenBy} onChange={set('takenBy')} />
        <p className="muted-line">{`اللي عمل التحويل: ${user.name}`}</p>
        <button className="primary" disabled={form.from === CASH && over}>حوّل</button>
      </form>
      <table><tbody>
        {drawer.transfers.map((r) => (
          <tr key={r.id}><td>{r.at.slice(11, 16)}</td>
            <td><b>{`${boxName(r.method)} ← ${boxName(r.to_method)}`}</b> {r.reason} <small>{`أخدها ${r.taken_by} — سجلها ${r.by}`}</small></td><td>{fmt(r.amount)}</td>
            <td><button className="danger" onClick={async () => { if (await prompt(`إلغاء تحويل ${fmt(r.amount)} ج؟`, false)) run(async () => { await call('voidTransfer', { id: r.id }); reload(); }); }}>إلغاء</button></td></tr>
        ))}
      </tbody></table>
    </div>
  );
}
