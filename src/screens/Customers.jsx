// حسابات العملاء (الآجل): مين عليه كام، وفواتيره، والتحصيل منه
import { useEffect, useState } from 'react';
import { Loader } from '../Logo';
import InvoiceView from '../InvoiceView';
import { CollectModal, finds } from '../Credit';
import { Field, Modal, ProofView, call, fmt, useUi } from '../ui';

export default function Customers() {
  const { run, toast, prompt } = useUi();
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(null);
  const [collect, setCollect] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const load = (id = selected) => run(async () => setData(await call('customers', { id })));
  useEffect(() => { load(); }, [selected]);
  if (!data) return <Loader />;

  const current = data.customers.find((c) => c.id === selected);
  const owing = data.customers.filter((c) => c.balance > 0);
  const rows = (all || q ? data.customers : owing).filter((c) => finds(c, q)).sort((a, b) => b.balance - a.balance);
  const save = (e) => {
    e.preventDefault();
    run(async () => { await call('saveCustomer', form); setForm(null); toast('اتحفظ'); load(); });
  };
  const remove = async (c) => {
    if (!(await prompt(`مسح ${c.name} من العملاء؟`, false))) return;
    run(async () => { await call('deleteCustomer', { id: c.id }); setSelected(null); toast('اتمسح'); load(null); });
  };
  const undo = async (r) => {
    if (!(await prompt(`إلغاء تحصيل ${fmt(r.paid)} ج؟ المبلغ هيرجع على ${current.name} ويخرج من الدرج`, false))) return;
    run(async () => { await call('voidCollection', { id: r.id }); toast('اتلغى'); load(); });
  };

  return (
    <div className="page">
      <h2>حسابات العملاء (الآجل)</h2>
      <div className="kpis">
        <div className="kpi"><small>إجمالي اللي على العملاء</small><b>{fmt(data.owed)} ج</b></div>
        <div className="kpi"><small>عملاء عليهم حساب</small><b>{owing.length}</b></div>
      </div>
      <div className="card">
        <div className="row">
          <button className="primary" onClick={() => setForm({ name: '', phone: '', note: '' })}>+ عميل جديد</button>
          <input type="search" placeholder="اسم العميل أو تليفونه" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> كل العملاء، حتى اللي خلّص حسابه</label>
        </div>
        <table className="data">
          <thead><tr><th>العميل</th><th>التليفون</th><th>فواتير آجل</th><th>إجمالي الآجل</th><th>دفع منه</th><th>الباقي عليه</th><th /></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="click" onClick={() => setSelected(c.id)}>
                <td data-keep="1"><b>{c.name}</b></td><td>{c.phone || '—'}</td><td>{c.bills}</td><td>{fmt(c.total)}</td><td>{fmt(c.paid)}</td><td><b>{fmt(c.balance)} ج</b></td>
                <td>{c.balance > 0 && <button className="primary" onClick={(e) => { e.stopPropagation(); setCollect(c); }}>تحصيل</button>}<button onClick={(e) => { e.stopPropagation(); setSelected(c.id); }}>كشف حساب</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p>{q ? 'مفيش عميل بالاسم ده' : 'مفيش حد عليه حساب دلوقتي'}</p>}
      </div>

      {current && (
        <Modal title={`كشف حساب ${current.name}`} wide onClose={() => setSelected(null)}>
          <div className="total">الباقي عليه: {fmt(current.balance)} ج</div>
          {current.note && <p className="muted-line">{current.note}</p>}
          <div className="row">
            {current.balance > 0 && <button className="primary" onClick={() => setCollect(current)}>تحصيل</button>}
            <button onClick={() => setForm({ id: current.id, name: current.name, phone: current.phone || '', note: current.note || '' })}>تعديل بياناته</button>
            {!data.rows?.length && <button className="danger" onClick={() => remove(current)}>مسح</button>}
          </div>
          <table className="data">
            <thead><tr><th>الوقت</th><th>الحركة</th><th>عليه</th><th>المدفوع</th><th>الباقي</th><th>سجّله</th><th /></tr></thead>
            <tbody>
              {(data.rows || []).map((r) => (
                <tr key={r.id ? `p${r.id}` : `o${r.orderId}`}>
                  <td>{r.at.slice(0, 16)}</td>
                  <td data-keep="1">{r.id ? <><span>تحصيل</span> <span>{r.method}</span>{r.note ? <small> — {r.note}</small> : ''}</> : <><span>فاتورة</span> #{r.orderId}{r.total !== r.bill && <small> — من إجمالي {fmt(r.total)} ج</small>}</>}</td>
                  <td>{r.bill ? fmt(r.bill) : ''}</td><td>{r.paid ? fmt(r.paid) : ''}</td><td><b>{fmt(r.balance)}</b></td><td>{r.by}</td>
                  <td>{r.id ? <><ProofView file={r.photo} label="صورة الدفع" />{r.open && <button className="danger" onClick={() => undo(r)}>إلغاء</button>}</> : <button onClick={() => setInvoice(r.orderId)}>الفاتورة</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.rows && !data.rows.length && <p>لسه مفيش حركة على العميل ده</p>}
        </Modal>
      )}
      {form && (
        <Modal title={form.id ? 'تعديل بيانات عميل' : 'عميل جديد'} onClose={() => setForm(null)}>
          <form onSubmit={save}>
            <Field label="اسم العميل" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Field label="التليفون (اختياري)" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <Field label="ملاحظات" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            <button className="primary">حفظ</button>
          </form>
        </Modal>
      )}
      {collect && <CollectModal customer={collect} onClose={() => setCollect(null)} onDone={() => { setCollect(null); load(); }} />}
      {invoice && <InvoiceView id={invoice} onClose={() => setInvoice(null)} />}
    </div>
  );
}
