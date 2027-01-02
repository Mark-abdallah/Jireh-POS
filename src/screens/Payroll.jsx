import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { Field, Modal, call, can, fmt, useUi, PayProof } from '../ui';

const hours = (minutes) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;

function Methods({ list, value, onChange, fromDrawer, onDrawer, photo, onPhoto }) {
  return (
    <>
      <label className="field"><span>طريقة الدفع</span>
        <select value={value} onChange={(e) => onChange(e.target.value)}>{list.map((m) => <option key={m}>{m}</option>)}</select>
      </label>
      <label className="check"><input type="checkbox" checked={!!fromDrawer} onChange={(e) => onDrawer(e.target.checked)} /> الفلوس خرجت من درج الكاشير</label>
      <PayProof method={value} value={photo} onChange={onPhoto} />
    </>
  );
}

// طلبات صرف من الكاشير أكتر من المتاح للموظف: المحاسب أو صاحب البيزنس يوافق أو يرفض
const PAYOUT_STATUS = { pending: 'مستني موافقتك', approved: 'اتوافق عليه — الكاشير يصرفه', rejected: 'اترفض', paid: 'اتصرف' };
function PayoutRequests({ onChange }) {
  const { run, toast, prompt } = useUi();
  const [rows, setRows] = useState(null);
  const load = () => run(async () => setRows(await call('payoutRequests')));
  useEffect(() => { load(); }, []);
  if (!rows?.length) return null;
  const decide = async (r, approve) => {
    const note = approve
      ? ((await prompt(`موافقة على صرف ${fmt(r.amount)} ج لـ ${r.name}؟ (المتاح كان ${fmt(r.available)} ج)`, false)) ? '' : null)
      : await prompt(`سبب رفض صرف ${fmt(r.amount)} ج لـ ${r.name}`);
    if (note === null || note === false || note === undefined) return;
    run(async () => { await call('decidePayout', { id: r.id, approve, note }); toast(approve ? 'اتوافق — الكاشير هيصرفها' : 'اترفض'); load(); onChange(); });
  };
  return (
    <div className="card">
      <h2>طلبات صرف من الكاشير أكتر من المتاح</h2>
      <table>
        <thead><tr><th>الموظف</th><th>المطلوب</th><th>المتاح وقتها</th><th>طلبه</th><th>الحالة</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}><td>{r.name}</td><td><b>{fmt(r.amount)} ج</b></td><td>{fmt(r.available)} ج</td><td>{r.requested_by} <small>{r.requested_at}</small>{r.note && <small> — {r.note}</small>}</td>
              <td>{PAYOUT_STATUS[r.status]}{r.decided_by && <small> ({r.decided_by}{r.decision_note ? `: ${r.decision_note}` : ''})</small>}</td>
              <td>{r.status === 'pending' && <><button className="primary" onClick={() => decide(r, true)}>موافقة</button> <button className="danger" onClick={() => decide(r, false)}>رفض</button></>}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// الموظفين نفسهم بقوا في شؤون العاملين
export const SUBS = ['قبض الشهر', 'المرتبات', 'الإيجارات'];

export default function Payroll({ sub }) {
  const { run, toast, prompt, user } = useUi();
  const [data, setData] = useState(null);
  const tab = sub || SUBS[0];
  // اللي معاه عرض بس (زي شؤون العاملين) بيشوف من غير أزرار صرف
  const canPay = can(user, 'payroll_pay');
  const [month, setMonth] = useState('');
  const [form, setForm] = useState(null); // { kind: 'employee' | 'salary' | 'rent', ... }
  const [jobs, setJobs] = useState([]);
  useEffect(() => { call('hrPolicy').then((p) => setJobs(p.jobs || [])).catch(() => {}); }, []);
  const load = () => run(async () => setData(await call('payroll', { month })));
  useEffect(() => { load(); }, [month]);
  if (!data) return <Loader />;

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const save = (name, done) => (e) => {
    e.preventDefault();
    run(async () => { await call(name, form); setForm(null); toast(done); load(); });
  };
  const remove = async (row, label) => {
    if (await prompt(`إلغاء ${label}؟`, false)) run(async () => { await call('voidExpense', { id: row.expense_id }); load(); });
  };
  const print = (kind, id) => run(() => call('print', { kind, id }));
  const salaryFor = (row) => setForm({ kind: 'salary', employeeId: row.id, name: row.name, month: data.month, base: row.base, bonus: row.bonus, deductions: row.deductions, advance: row.advance, method: 'كاش', note: '', fromDrawer: false });
  const adjust = (row, type) => setForm({ kind: 'adjust', type, employeeId: row.id, name: row.name, month: data.month, amount: '', note: '', method: 'كاش', fromDrawer: false });
  const saveAdjust = (e) => {
    e.preventDefault();
    run(async () => { await call('addAdjustment', { ...form, kind: form.type }); setForm(null); toast('اتسجلت'); load(); });
  };
  const net = form?.kind === 'salary' ? Number(form.base || 0) + Number(form.bonus || 0) - Number(form.deductions || 0) - Number(form.advance || 0) : 0;
  const paymentProps = form && { list: data.methods, value: form.method, fromDrawer: form.fromDrawer, photo: form.photo, onPhoto: (photo) => setForm({ ...form, photo }),
    onChange: (method) => setForm({ ...form, method }), onDrawer: (fromDrawer) => setForm({ ...form, fromDrawer }) };

  return (
    <div className="page">

      {tab === 'قبض الشهر' && (
        <>
          {canPay && <PayoutRequests onChange={load} />}
          <div className="card">
            <div className="row">
              <input type="month" value={data.month} onChange={(e) => setMonth(e.target.value)} />
              <b>إجمالي الباقي صرفه: {fmt(data.summary.filter((r) => !r.paid).reduce((s, r) => s + r.net, 0))} ج</b>
            </div>
            <table className="data">
              <thead><tr>{['الموظف', 'الأساسي', 'زيادة الشهر', 'المكافآت', 'أيام الغياب', 'خصم الغياب', 'خصومات تانية', 'السلف', 'هيقبض', 'أيام', 'شفتات', 'ساعات', 'من غير انصراف', ''].map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {data.summary.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td><td>{fmt(r.base)}</td><td>{fmt(r.raise)}</td><td>{fmt(r.bonus)}</td><td>{r.absent}</td><td>{fmt(r.paid ? 0 : r.absenceCut)}</td><td>{fmt(r.paid ? r.deductions : r.otherCuts)}</td><td>{fmt(r.advance)}</td>
                    <td><b>{fmt(r.net)}</b></td><td>{r.days}</td><td>{r.shifts}</td><td>{hours(r.minutes)}</td><td className={r.missingOut ? 'warn' : ''}>{r.missingOut}</td>
                    <td>{r.paid ? 'اتصرف ✔' : canPay && (
                      <>
                        {['سلفة', 'مكافأة', 'خصم', 'زيادة'].map((t) => <button key={t} onClick={() => adjust(r, t)}>{t}</button>)}
                        <button className="primary" onClick={() => salaryFor(r)}>صرف</button>
                      </>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p><small>أيام الراحة المدفوعة في الشهر من شؤون العاملين ← القواعد، وكل يوم غياب بعدها بيتخصم بالمرتب ÷ 30. الإجازات الموافق عليها مش غياب. الغياب بيتعد لحد امبارح.</small></p>
            {!data.summary.length && <p>ضيف الموظفين من شؤون العاملين الأول</p>}
          </div>
          <div className="card">
            <h2>سلف ومكافآت وخصومات وزيادات الشهر</h2>
            <table>
              <thead><tr>{['التاريخ', 'الموظف', 'النوع', 'المبلغ', 'السبب', 'سجّلها', ''].map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {data.adjustments.map((a) => (
                  <tr key={a.id}><td>{a.at.slice(0, 16)}</td><td>{a.name}</td><td>{a.kind}</td><td>{fmt(a.amount)}</td><td>{a.note}</td><td>{a.by}</td>
                    <td>{canPay && <button className="danger" onClick={async () => { if (await prompt(`إلغاء ${a.kind} ${a.name}؟`, false)) run(async () => { await call('voidAdjustment', { id: a.id }); load(); }); }}>إلغاء</button>}</td></tr>
                ))}
              </tbody>
            </table>
            {!data.adjustments.length && <p>مفيش حاجة مسجلة في الشهر ده</p>}
          </div>
        </>
      )}

      {tab === 'الموظفين' && (
        <div className="card">
          <div className="row"><button className="primary" onClick={() => setForm({ kind: 'employee', name: '', pin: '', job: '', phone: '', baseSalary: '', hiredOn: '' })}>+ موظف جديد</button></div>
          <table>
            <thead><tr><th>الاسم</th><th>الوظيفة</th><th>التليفون</th><th>تاريخ التعيين</th><th>المرتب الأساسي</th><th /></tr></thead>
            <tbody>
              {data.employees.map((e) => (
                <tr key={e.id}><td>{e.name} {!e.hasPin && <small>(من غير رقم حضور)</small>}</td><td>{e.job}</td><td>{e.phone}</td><td>{e.hired_on}</td><td>{fmt(e.base_salary)}</td>
                  <td>
                                        <button onClick={() => setForm({ kind: 'employee', id: e.id, name: e.name, job: e.job, phone: e.phone, baseSalary: e.base_salary, hiredOn: e.hired_on })}>تعديل</button>{' '}
                    <button className="danger" onClick={async () => { if (await prompt(`إيقاف ${e.name}؟`, false)) run(async () => { await call('disableEmployee', { id: e.id }); load(); }); }}>إيقاف</button>
                  </td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'المرتبات' && (
        <div className="card">
          <p><small>صرف مرتب جديد من تاب قبض الشهر.</small></p>
          <table className="data">
            <thead><tr>{['الشهر', 'الموظف', 'الأساسي', 'الإضافي', 'الخصومات', 'السلف', 'الصافي', 'الدفع', 'تاريخ الصرف', 'ملاحظة', ''].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {data.salaries.map((s) => (
                <tr key={s.id}><td>{s.month}</td><td>{s.name}</td><td>{fmt(s.base)}</td><td>{fmt(s.bonus)}</td><td>{fmt(s.deductions)}</td><td>{fmt(s.advance)}</td><td><b>{fmt(s.net)}</b></td><td>{s.method}</td><td>{s.at}</td><td>{s.note}</td>
                  <td><button onClick={() => print('salary', s.id)}>طباعة</button>{' '}{canPay && <button className="danger" onClick={() => remove(s, `مرتب ${s.name}`)}>إلغاء</button>}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'الإيجارات' && (
        <div className="card">
          <div className="row"><button className="primary" onClick={() => setForm({ kind: 'rent', title: 'إيجار الكافيه', landlord: data.rents[0]?.landlord ?? '', month: data.month, amount: data.rents[0]?.amount ?? '', method: 'كاش', note: '', fromDrawer: false })}>+ دفع إيجار</button></div>
          <table className="data">
            <thead><tr>{['الشهر', 'البيان', 'المؤجر', 'المبلغ', 'الدفع', 'تاريخ الدفع', 'ملاحظة', ''].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {data.rents.map((r) => (
                <tr key={r.id}><td>{r.month}</td><td>{r.title}</td><td>{r.landlord}</td><td><b>{fmt(r.amount)}</b></td><td>{r.method}</td><td>{r.at}</td><td>{r.note}</td>
                  <td><button onClick={() => print('rent', r.id)}>طباعة</button>{' '}<button className="danger" onClick={() => remove(r, r.title)}>إلغاء</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form?.kind === 'employee' && (
        <Modal title="موظف" onClose={() => setForm(null)}>
          <form onSubmit={save('saveEmployee', 'اتحفظ')}>
            <Field label="الاسم" value={form.name} onChange={set('name')} />
            <label className="field"><span>الوظيفة</span>
              <select value={form.job || ''} onChange={set('job')}>
                <option value="">— اختار —</option>
                {[...new Set([...jobs, form.job].filter(Boolean))].map((j) => <option key={j} value={j}>{j}</option>)}
              </select>
            </label>
            <Field label="التليفون" value={form.phone} onChange={set('phone')} />
            <Field label="تاريخ التعيين" type="date" value={form.hiredOn} onChange={set('hiredOn')} />
            <Field label="رقم سري للحضور (4 أرقام أو أكتر — سيبه فاضي لو مش هتغيّره)" type="password" inputMode="numeric" value={form.pin || ''} onChange={set('pin')} />
            <Field label="المرتب الأساسي" type="number" min="0" value={form.baseSalary} onChange={set('baseSalary')} />
            <button className="primary">حفظ</button>
          </form>
        </Modal>
      )}
      {form?.kind === 'adjust' && (
        <Modal title={`${form.type} — ${form.name}`} onClose={() => setForm(null)}>
          <form onSubmit={saveAdjust}>
            <Field label="على شهر" type="month" value={form.month} onChange={set('month')} />
            <Field label={form.type === 'زيادة' ? 'قيمة الزيادة على المرتب الأساسي' : 'المبلغ'} type="number" min="1" value={form.amount} onChange={set('amount')} />
            <Field label="السبب" value={form.note} onChange={set('note')} />
            {form.type === 'سلفة' && <Methods {...paymentProps} />}
            <button className="primary">تسجيل</button>
          </form>
        </Modal>
      )}
      {form?.kind === 'salary' && (
        <Modal title={`مرتب ${form.name}`} onClose={() => setForm(null)}>
          <form onSubmit={save('paySalary', 'المرتب اتصرف')}>
            <Field label="عن شهر" type="month" value={form.month} onChange={set('month')} />
            <Field label="الأساسي" type="number" min="0" value={form.base} onChange={set('base')} />
            <Field label="إضافي / حوافز" type="number" min="0" value={form.bonus} readOnly />
            <Field label="خصومات (غياب / جزاءات)" type="number" min="0" value={form.deductions} readOnly />
            <Field label="سلف مخصومة" type="number" min="0" value={form.advance} readOnly />
            <Field label="ملاحظة" value={form.note} onChange={set('note')} />
            <Methods {...paymentProps} />
            <div className="total">الصافي: {fmt(net)} ج</div>
            <button className="primary">صرف</button>
          </form>
        </Modal>
      )}
      {form?.kind === 'rent' && (
        <Modal title="دفع إيجار" onClose={() => setForm(null)}>
          <form onSubmit={save('payRent', 'الإيجار اتسجل')}>
            <Field label="البيان" value={form.title} onChange={set('title')} />
            <Field label="المؤجر" value={form.landlord} onChange={set('landlord')} />
            <Field label="عن شهر" type="month" value={form.month} onChange={set('month')} />
            <Field label="المبلغ" type="number" min="0" value={form.amount} onChange={set('amount')} />
            <Field label="ملاحظة" value={form.note} onChange={set('note')} />
            <Methods {...paymentProps} />
            <button className="primary">دفع</button>
          </form>
        </Modal>
      )}
    </div>
  );
}
