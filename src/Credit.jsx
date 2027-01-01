// آجل العملاء: اختيار العميل وقت الدفع، وشباك التحصيل (من الدرج ومن شاشة حسابات العملاء)
import { useEffect, useState } from 'react';
import { Field, Modal, PayProof, call, fmt, matches, useUi } from './ui';

export const finds = (c, q) => matches(`${c.name} ${c.phone || ''}`, q);

export function CustomerPicker({ onPick, onClose }) {
  const { run } = useUi();
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [phone, setPhone] = useState('');
  useEffect(() => { run(async () => setList((await call('customers')).customers)); }, []);
  const found = (list || []).filter((c) => finds(c, q));
  const fresh = q.trim() && !(list || []).some((c) => c.name === q.trim().replace(/\s+/g, ' '));
  const add = () => run(async () => onPick({ ...(await call('saveCustomer', { name: q, phone })), balance: 0 }));
  return (
    <div className="card">
      <div className="line"><h3>الحساب على مين؟</h3><button onClick={onClose}>إلغاء</button></div>
      <input type="search" autoFocus placeholder="اسم العميل أو تليفونه" value={q} onChange={(e) => setQ(e.target.value)} />
      {found.length > 0 && (
        <div className="pick-list">
          {found.map((c) => <button key={c.id} onClick={() => onPick(c)}>{c.name}{c.phone ? ` — ${c.phone}` : ''}{c.balance > 0 && <small> · عليه {fmt(c.balance)} ج</small>}</button>)}
        </div>
      )}
      {list && !found.length && !q.trim() && <p>لسه مفيش عملاء — اكتب اسم العميل فوق وضيفه</p>}
      {fresh && (
        <div className="row">
          <input type="tel" placeholder="التليفون (اختياري)" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button className="primary" onClick={add}>+ عميل جديد: {q.trim()}</button>
        </div>
      )}
    </div>
  );
}

export function CollectModal({ customer, onDone, onClose }) {
  const { run, toast } = useUi();
  const [methods, setMethods] = useState(['كاش']);
  const [form, setForm] = useState({ amount: String(customer.balance), method: 'كاش', note: '' });
  useEffect(() => { call('customers').then((d) => setMethods(d.methods)).catch(() => {}); }, []);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const left = Math.round((customer.balance - (Number(form.amount) || 0)) * 100) / 100;
  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await call('collectCredit', { id: customer.id, ...form });
      toast(r.balance ? `اتحصّل — الباقي على ${customer.name}: ${fmt(r.balance)} ج` : `${customer.name} خلّص حسابه`);
      onDone();
    });
  };
  return (
    <Modal title={`تحصيل من ${customer.name}`} onClose={onClose}>
      <form onSubmit={save}>
        <div className="total">عليه: {fmt(customer.balance)} ج</div>
        <Field label="المبلغ اللي دفعه" type="number" min="0" step="any" max={customer.balance} value={form.amount} onChange={set('amount')} />
        <label className="field"><span>طريقة الدفع</span>
          <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value, photo: undefined })}>{methods.map((m) => <option key={m}>{m}</option>)}</select>
        </label>
        <PayProof method={form.method} value={form.photo} onChange={(photo) => setForm({ ...form, photo })} />
        <Field label="ملاحظات" value={form.note} onChange={set('note')} />
        <p className="muted-line">{left > 0 ? `هيفضل عليه ${fmt(left)} ج. ` : ''}المبلغ بيدخل درج النهارده.</p>
        <button className="primary" disabled={!(Number(form.amount) > 0) || left < 0}>تحصيل</button>
      </form>
    </Modal>
  );
}
