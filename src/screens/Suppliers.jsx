import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { DueDate, Field, Modal, call, dueClass, dueText, fmt, useUi } from '../ui';

export default function Suppliers() {
  const { run, toast, prompt } = useUi();
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(null);
  const load = (id = selected) => run(async () => setData(await call('suppliers', { id })));
  useEffect(() => { load(); }, [selected]);
  if (!data) return <Loader />;

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const save = (name, done) => (e) => {
    e.preventDefault();
    run(async () => { await call(name, { ...form, ingredientId: Number(form.ingredientId) || null }); setForm(null); toast(done); load(); });
  };
  const current = data.suppliers.find((s) => s.id === selected);
  const unit = data.ingredients.find((i) => i.id === Number(form?.ingredientId))?.unit;
  const invoice = () => setForm({ kind: 'invoice', supplierId: selected, ingredientId: '', item: '', qty: '', total: '', terms: 'آجل', paid: '', dueOn: '', method: 'كاش', fromDrawer: false, note: '' });
  const payment = (supplierId = selected, amount = current.balance) => setForm({ kind: 'payment', supplierId, amount, method: 'كاش', fromDrawer: false, note: '' });
  const Due = ({ days, on }) => (on ? <span className={dueClass(days, data.alertDays)}>{on}{days !== null && <small> · {dueText(days)}</small>}</span> : '—');

  const methods = form && (
    <>
      <label className="field"><span>طريقة الدفع</span>
        <select value={form.method} onChange={set('method')}>{data.methods.map((m) => <option key={m}>{m}</option>)}</select>
      </label>
      <label className="check"><input type="checkbox" checked={!!form.fromDrawer} onChange={(e) => setForm({ ...form, fromDrawer: e.target.checked })} /> الفلوس خرجت من درج الكاشير</label>
    </>
  );

  return (
    <div className="page">
      <div className="card">
        <h2>مواعيد السداد (الآجل)</h2>
        <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { await call('saveSettings', { dueAlertDays: e.target.days.value }); toast('اتحفظ'); load(); }); }}>
          <span>نبّهني قبل ميعاد السداد بـ</span>
          <input name="days" type="number" min="0" max="60" defaultValue={data.alertDays} key={data.alertDays} style={{ width: 90 }} />
          <span>يوم</span>
          <button>حفظ</button>
        </form>
        <table className="data">
          <thead><tr><th>المورد</th><th>الفاتورة</th><th>تاريخها</th><th>ميعاد السداد</th><th>الباقي منها</th><th /></tr></thead>
          <tbody>
            {data.dues.map((d) => (
              <tr key={d.id}>
                <td data-keep="1">{d.supplier}</td><td>{d.item}</td><td>{d.at.slice(0, 10)}</td><td><Due days={d.days} on={d.dueOn} /></td><td><b>{fmt(d.remaining)}</b></td>
                <td><button className="primary" onClick={() => payment(d.supplierId, d.remaining)}>دفع</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.dues.length && <p>مفيش فلوس آجلة علينا دلوقتي</p>}
      </div>

      <div className="card">
        <div className="row">
          <button className="primary" onClick={() => setForm({ kind: 'supplier', name: '', phone: '', note: '' })}>+ مورد جديد</button>
          <b>إجمالي اللي علينا للموردين: {fmt(data.suppliers.reduce((s, x) => s + x.balance, 0))} ج</b>
        </div>
        <table className="data">
          <thead><tr><th>المورد</th><th>التليفون</th><th>إجمالي الفواتير</th><th>المدفوع</th><th>الباقي عليه</th><th>أقرب ميعاد سداد</th></tr></thead>
          <tbody>
            {data.suppliers.map((s) => (
              <tr key={s.id} className="click" onClick={() => setSelected(s.id)}>
                <td data-keep="1">{s.id === selected ? '◀ ' : ''}{s.name}</td><td>{s.phone}</td><td>{fmt(s.total)}</td><td>{fmt(s.paid)}</td><td className={s.balance > 0 ? 'warn' : ''}><b>{fmt(s.balance)}</b></td><td><Due days={s.nextDays} on={s.nextDue} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.suppliers.length && <p>ضيف أول مورد</p>}
      </div>

      {current && (
        <div className="card">
          <h2>كشف حساب المورد — <span data-keep="1">{current.name}</span></h2>
          <div className="row">
            <button className="primary" onClick={invoice}>+ فاتورة مشتريات</button>
            <button disabled={current.balance <= 0} onClick={() => payment()}>دفع للمورد</button>
            <button onClick={() => setForm({ kind: 'supplier', id: current.id, name: current.name, phone: current.phone, note: current.note })}>تعديل</button>
          </div>
          <table className="data">
            <thead><tr><th>التاريخ</th><th>البيان</th><th>الكمية</th><th>قيمة الفاتورة</th><th>المدفوع</th><th>الدفع</th><th>ميعاد السداد</th><th>الرصيد</th><th>سجّله</th><th /></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.at.slice(0, 16)}</td><td>{r.item}{r.note && <small> — {r.note}</small>}</td><td>{r.qty ?? '—'}</td><td>{fmt(r.total)}</td><td>{fmt(r.paid)}</td><td>{r.method || 'آجل'}</td><td>{r.remaining > 0 ? <Due days={r.days} on={r.dueOn} /> : r.dueOn ? 'اتسدد ✔' : '—'}</td><td><b>{fmt(r.balance)}</b></td><td>{r.by}</td>
                  <td><button onClick={() => setForm({ kind: 'edit', id: r.id, purchaseId: r.purchaseId, item: r.item, total: r.total, dueOn: r.dueOn, note: r.note || '' })}>تعديل</button> <button className="danger" onClick={async () => { if (await prompt('إلغاء الحركة دي؟', false)) run(async () => { await call('voidSupplierTxn', { id: r.id }); load(); }); }}>إلغاء</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.rows.length && <p>لسه مفيش حركات</p>}
        </div>
      )}

      {form?.kind === 'supplier' && (
        <Modal title="مورد" onClose={() => setForm(null)}>
          <form onSubmit={save('saveSupplier', 'اتحفظ')}>
            <Field label="اسم المورد" value={form.name} onChange={set('name')} />
            <Field label="التليفون" value={form.phone} onChange={set('phone')} />
            <Field label="ملاحظة" value={form.note} onChange={set('note')} />
            <button className="primary">حفظ</button>
          </form>
        </Modal>
      )}
      {form?.kind === 'invoice' && (
        <Modal title="فاتورة مشتريات" onClose={() => setForm(null)}>
          <form onSubmit={save('addSupplierInvoice', 'اتسجلت الفاتورة')}>
            <label className="field"><span>الخامة (بتزوّد المخزون)</span>
              <select value={form.ingredientId} onChange={set('ingredientId')}>
                <option value="">— حاجة تانية —</option>
                {data.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </label>
            {form.ingredientId
              ? <Field label={`الكمية (${unit})`} type="number" min="0" step="any" value={form.qty} onChange={set('qty')} />
              : <Field label="اسم المشتريات" value={form.item} onChange={set('item')} />}
            <Field label="قيمة الفاتورة (ج)" type="number" min="0" step="any" value={form.total} onChange={set('total')} />
            <div className="chips">
              {['كاش', 'آجل'].map((t) => <button type="button" key={t} className={form.terms === t ? 'on' : ''} onClick={() => setForm({ ...form, terms: t })}>{t}</button>)}
            </div>
            {form.terms === 'آجل' && <Field label="دفعت منها دلوقتي (ج) — سيبها فاضية لو كله آجل" type="number" min="0" step="any" value={form.paid} onChange={set('paid')} />}
            {form.terms === 'آجل' && Number(form.paid || 0) < Number(form.total || 0) && <DueDate value={form.dueOn} onChange={(dueOn) => setForm({ ...form, dueOn })} />}
            {(form.terms === 'كاش' || Number(form.paid) > 0) && methods}
            <Field label="ملاحظة" value={form.note} onChange={set('note')} />
            <button className="primary">تسجيل</button>
          </form>
        </Modal>
      )}
      {form?.kind === 'edit' && (
        <Modal title="تعديل الفاتورة" onClose={() => setForm(null)}>
          <form onSubmit={save('editSupplierInvoice', 'اتعدلت')}>
            {form.purchaseId ? <p><b>{form.item}</b><br /><small>دي فاتورة مشتريات — القيمة والأصناف بتتعدل بإلغائها وتسجيلها تاني، وهنا الميعاد والملاحظة بس.</small></p> : (
              <>
                <Field label="البيان" value={form.item} onChange={set('item')} />
                <Field label="قيمة الفاتورة (ج)" type="number" min="0" step="any" value={form.total} onChange={set('total')} />
              </>
            )}
            <DueDate value={form.dueOn} onChange={(dueOn) => setForm({ ...form, dueOn })} />
            <Field label="ملاحظة" value={form.note} onChange={set('note')} />
            <button className="primary">حفظ التعديل</button>
          </form>
        </Modal>
      )}
      {form?.kind === 'payment' && (
        <Modal title="دفع للمورد" onClose={() => setForm(null)}>
          <form onSubmit={save('paySupplier', 'اتسجلت الدفعة')}>
            <Field label="المبلغ (ج)" type="number" min="0" step="any" value={form.amount} onChange={set('amount')} />
            {methods}
            <Field label="ملاحظة" value={form.note} onChange={set('note')} />
            <button className="primary">تسجيل</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
