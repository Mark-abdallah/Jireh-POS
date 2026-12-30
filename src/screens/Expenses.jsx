import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { DueDate, SupplierSelect, Field, ProofPhoto, ProofView, call, can, fmt, useUi, PayProof } from '../ui';

const EMPTY = { isPurchase: false, category: '', ingredientId: '', qty: '', amount: '', method: 'كاش', supplier: '', note: '', dueOn: '', photo: '' };

export default function Expenses() {
  const { run, toast, prompt, user } = useUi();
  const [lists, setLists] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const load = () => run(async () => setLists(await call('expenseLists')));
  useEffect(() => { load(); }, []);
  if (!lists) return <Loader />;

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const unit = lists.ingredients.find((i) => i.id === Number(form.ingredientId))?.unit;

  const save = (e) => {
    e.preventDefault();
    run(async () => {
      await call('addExpense', { ...form, ingredientId: Number(form.ingredientId) || null });
      setForm({ ...EMPTY, isPurchase: form.isPurchase });
      toast(form.method === 'آجل' ? 'اتسجل على حساب المورد' : 'اتسجل');
      load();
    });
  };

  return (
    <div className="page split">
      <form className="card" onSubmit={save}>
        <div className="chips">
          <button type="button" className={!form.isPurchase ? 'on' : ''} onClick={() => setForm(EMPTY)}>مصروف</button>
          <button type="button" className={form.isPurchase ? 'on' : ''} onClick={() => setForm({ ...EMPTY, isPurchase: true })}>مشتريات</button>
        </div>
        {form.isPurchase ? (
          <>
            <label className="field"><span>الخامة (بتزوّد المخزون)</span>
              <select value={form.ingredientId} onChange={set('ingredientId')}>
                <option value="">— حاجة تانية —</option>
                {lists.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </label>
            {form.ingredientId
              ? <Field label={`الكمية (${unit})`} type="number" min="0" step="any" value={form.qty} onChange={set('qty')} />
              : <Field label="اسم المشتريات" value={form.category} onChange={set('category')} />}
          </>
        ) : (
          <label className="field"><span>البند</span>
            <select value={form.category} onChange={set('category')}>
              <option value="">— اختار —</option>
              {lists.types.filter((t) => !['مرتبات', 'إيجار', 'سلف'].includes(t.name)).map((t) => <option key={t.name} value={t.name}>{t.name} ({t.kind})</option>)}
            </select>
          </label>
        )}
        <Field label="المبلغ (ج)" type="number" min="0" step="any" value={form.amount} onChange={set('amount')} />
        <label className="field"><span>طريقة الدفع</span>
          <select value={form.method} onChange={set('method')}>{[...lists.methods, ...(form.isPurchase ? ['آجل'] : [])].map((m) => <option key={m} value={m}>{m === 'آجل' ? 'آجل (هندفع بعدين)' : m}</option>)}</select>
        </label>
        <SupplierSelect label={form.method === 'آجل' ? 'المورد (لازم للآجل)' : 'المورد'} value={form.supplier} onChange={set('supplier')} list={lists.suppliers} />
        {form.method === 'آجل' && <DueDate value={form.dueOn} onChange={(dueOn) => setForm({ ...form, dueOn })} />}
        {form.method === 'آجل' && <p><small>الآجل مبيطلعش فلوس دلوقتي — بيتسجل على حساب المورد في صفحة الموردين ويجيلك تنبيه قبل ميعاده.</small></p>}
        <Field label="ملاحظة" value={form.note} onChange={set('note')} />
        {['كاش', 'آجل'].includes(form.method)
          ? <ProofPhoto value={form.photo} onChange={(photo) => setForm({ ...form, photo })} label="صورة الفاتورة / الإيصال" required />
          : <PayProof method={form.method} value={form.photo} onChange={(photo) => setForm({ ...form, photo })} />}
        <button className="primary">تسجيل</button>
      </form>
      <div className="card">
        <h2>مصروفات ومشتريات الوردية</h2>
        <table>
          <thead><tr><th>الوقت</th><th>البند</th><th>المبلغ</th><th>الدفع</th><th>بواسطة</th><th /></tr></thead>
          <tbody>
            {lists.rows.map((r) => (
              <tr key={r.id}>
                <td>{r.at.slice(11, 16)}</td><td>{r.category}{r.note && <small> — {r.note}</small>}</td><td>{fmt(r.amount)}</td><td>{r.method}</td><td>{r.by}</td>
                <td><ProofView file={r.photo} label="صورة" />{can(user, 'expenses') && (
                  <button className="danger" onClick={async () => {
                    if (await prompt(`إلغاء ${r.category} ${fmt(r.amount)} ج؟`, false)) run(async () => { await call('voidExpense', { id: r.id }); load(); });
                  }}>إلغاء</button>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
