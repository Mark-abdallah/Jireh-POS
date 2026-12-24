// شؤون العاملين: الموظفين والهيكل، والإجازات وموافقاتها، وتقرير العاملين، والقواعد
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { PasswordInput, Field, Modal, call, fmt, shrinkImage, today, useUi, matches } from '../ui';

export const SUBS = ['الموظفين والهيكل', 'الإجازات', 'تقرير العاملين', 'القواعد'];

const STATUS = { pending: 'مستنية', approved: 'موافق عليها', rejected: 'مرفوضة' };
const monthStart = () => `${today().slice(0, 7)}-01`;

// شجرة الموظفين: كل واحد تحت مديره المباشر
function Tree({ list, parent = null, onPick }) {
  const kids = list.filter((e) => (e.manager_id || null) === parent);
  if (!kids.length) return null;
  return (
    <ul className="tree">
      {kids.map((e) => (
        <li key={e.id}>
          <button className="ghost" onClick={() => onPick(e)}><b>{e.name}</b>{e.job && <small> — {e.job}</small>}</button>
          <Tree list={list} parent={e.id} onPick={onPick} />
        </li>
      ))}
    </ul>
  );
}

function Employees() {
  const { run, toast, prompt } = useUi();
  const [list, setList] = useState(null);
  const [form, setForm] = useState(null);
  const [search, setSearch] = useState('');
  const [jobs, setJobs] = useState([]);
  const load = () => run(async () => { setList(await call('employeesList')); setJobs((await call('hrPolicy')).jobs || []); });
  useEffect(() => { load(); }, []);
  if (!list) return <Loader />;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const edit = (e) => setForm(e ? {
    id: e.id, name: e.name, job: e.job, phone: e.phone, baseSalary: e.base_salary, hiredOn: e.hired_on, managerId: e.manager_id || '',
    workFrom: e.work_from, workTo: e.work_to, mealAllowance: e.meal_allowance, pin: '',
  } : { name: '', job: '', phone: '', baseSalary: '', hiredOn: '', managerId: '', workFrom: '09:00', workTo: '17:00', mealAllowance: '', pin: '' });
  const save = (e) => {
    e.preventDefault();
    run(async () => { await call('saveEmployee', { ...form, managerId: Number(form.managerId) || null }); setForm(null); toast('اتحفظ'); load(); });
  };

  return (
    <>
      <div className="grid">
        <div className="card">
          <h2>الهيكل — مين يوافق على إجازات مين</h2>
          <p><small>كل موظف طلبات إجازته بتروح لمديره المباشر يوافق عليها من موبايله. اللي ملوش مدير بتوافق عليه شؤون العاملين.</small></p>
          <Tree list={list} onPick={edit} />
          {!list.length && <p>ضيف أول موظف</p>}
        </div>
        <div className="card">
          <div className="row"><button className="primary" onClick={() => edit(null)}>+ موظف جديد</button><input placeholder="بحث بالاسم أو الوظيفة" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <table className="data">
            <thead><tr><th>الاسم</th><th>الوظيفة</th><th>المدير المباشر</th><th>الميعاد</th><th>المرتب</th><th>ضيافة شهرية</th><th /></tr></thead>
            <tbody>
              {list.filter((e) => matches(`${e.name} ${e.job || ''}`, search)).map((e) => (
                <tr key={e.id}>
                  <td>{e.name} {!e.hasPin && <small className="warn">(من غير رقم سري)</small>}</td><td>{e.job}</td><td>{e.manager || '—'}</td>
                  <td dir="ltr">{e.work_from} - {e.work_to}</td><td>{fmt(e.base_salary)}</td><td>{fmt(e.meal_allowance)}</td>
                  <td>
                    <button onClick={() => edit(e)}>تعديل</button>{' '}
                    <button className="danger" onClick={async () => { if (await prompt(`إيقاف ${e.name}؟`, false)) run(async () => { await call('disableEmployee', { id: e.id }); load(); }); }}>إيقاف</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {form && (
        <Modal title={form.id ? `تعديل ${form.name}` : 'موظف جديد'} onClose={() => setForm(null)}>
          <form onSubmit={save}>
            <Field label="الاسم" value={form.name} onChange={set('name')} />
            <label className="field"><span>الوظيفة</span>
              <select value={form.job || ''} onChange={set('job')}>
                <option value="">— اختار —</option>
                {[...new Set([...jobs, form.job].filter(Boolean))].map((j) => <option key={j} value={j}>{j}</option>)}
              </select>
            </label>
            <label className="field"><span>المدير المباشر (اللي بيوافق على إجازاته)</span>
              <select value={form.managerId} onChange={set('managerId')}>
                <option value="">— ملوش (شؤون العاملين بتوافق) —</option>
                {list.filter((e) => e.id !== form.id).map((e) => <option key={e.id} value={e.id}>{e.name}{e.job ? ` — ${e.job}` : ''}</option>)}
              </select>
            </label>
            <div className="grid two">
              <Field label="ميعاد الدخول" type="time" value={form.workFrom} onChange={set('workFrom')} />
              <Field label="ميعاد الخروج" type="time" value={form.workTo} onChange={set('workTo')} />
            </div>
            <Field label="التليفون" value={form.phone} onChange={set('phone')} />
            <Field label="تاريخ التعيين" type="date" value={form.hiredOn} onChange={set('hiredOn')} />
            <Field label="المرتب الأساسي" type="number" min="0" value={form.baseSalary} onChange={set('baseSalary')} />
            <Field label="ضيافة أثناء أيام العمل (قيمة شهرية — بتتفتح ÷ 30 × أيام الشغل الفعلية)" type="number" min="0" value={form.mealAllowance} onChange={set('mealAllowance')} />
            <PasswordInput label="باسورد الموبايل (8 حروف على الأقل: حرف ورقم ورمز — سيبه فاضي لو مش هتغيّره)" value={form.pin} onChange={set('pin')} />
            <button className="primary">حفظ</button>
          </form>
        </Modal>
      )}
    </>
  );
}

function Leaves() {
  const { run, toast, prompt } = useUi();
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState('pending');
  const [form, setForm] = useState(null);
  const [photo, setPhoto] = useState(null);
  const load = () => run(async () => setData(await call('leaves', { status: filter || undefined })));
  useEffect(() => { load(); }, [filter]);
  if (!data) return <Loader />;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const decide = async (l, approve) => {
    const note = approve ? '' : await prompt(`سبب رفض إجازة ${l.name}`);
    if (!approve && !note) return;
    run(async () => { await call('decideLeaveDesk', { leaveId: l.id, approve, note }); toast(approve ? 'اتوافق' : 'اترفض'); load(); });
  };
  const attach = async (e) => {
    const file = e.target.files[0];
    if (file) setForm({ ...form, attachment: await shrinkImage(file) });
  };
  const add = (e) => {
    e.preventDefault();
    run(async () => { await call('addLeaveDesk', form); setForm(null); toast('اتسجلت وموافق عليها'); load(); });
  };

  return (
    <div className="card">
      <div className="row">
        <div className="chips">
          {[['pending', 'مستنية الموافقة'], ['approved', 'موافق عليها'], ['rejected', 'مرفوضة'], ['', 'الكل']].map(([k, label]) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
        <button className="primary" onClick={() => setForm({ employeeId: data.employees[0]?.id || '', type: data.types[0]?.name, from: today(), to: today(), reason: '', attachment: null })}>+ تسجيل إجازة لموظف</button>
      </div>
      <table className="data">
        <thead><tr><th>الموظف</th><th>المدير</th><th>النوع</th><th>من</th><th>إلى</th><th>أيام</th><th>السبب</th><th>مرفق</th><th>الحالة</th><th /></tr></thead>
        <tbody>
          {data.rows.map((l) => (
            <tr key={l.id}>
              <td>{l.name}</td><td>{l.manager || '—'}</td><td>{l.type}</td><td>{l.from}</td><td>{l.to}</td><td>{l.days}</td><td>{l.reason}</td>
              <td>{l.hasFile ? <button onClick={() => run(async () => setPhoto({ title: `${l.name} — ${l.type}`, src: await call('leaveFileDesk', { leaveId: l.id }) }))}>📎</button> : '—'}</td>
              <td>{STATUS[l.status]}{l.decidedBy && <small><br />{l.decidedBy}{l.note && ` — ${l.note}`}</small>}</td>
              <td>{l.status === 'pending' && <><button className="primary" onClick={() => decide(l, true)}>موافقة</button> <button className="danger" onClick={() => decide(l, false)}>رفض</button></>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!data.rows.length && <p>مفيش طلبات</p>}
      {form && (
        <Modal title="تسجيل إجازة (بتتسجل موافق عليها)" onClose={() => setForm(null)}>
          <form onSubmit={add}>
            <label className="field"><span>الموظف</span>
              <select value={form.employeeId} onChange={set('employeeId')}>{data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
            </label>
            <label className="field"><span>النوع</span>
              <select value={form.type} onChange={set('type')}>{data.types.map((t) => <option key={t.name}>{t.name}</option>)}</select>
            </label>
            <Field label="من" type="date" value={form.from} onChange={set('from')} />
            <Field label="إلى" type="date" value={form.to} onChange={set('to')} />
            <Field label="السبب" value={form.reason} onChange={set('reason')} />
            <label className="field"><span>مرفق (زي الكشف الطبي) {form.attachment && '✔'}</span><input type="file" accept="image/*" onChange={attach} /></label>
            <button className="primary">حفظ</button>
          </form>
        </Modal>
      )}
      {photo && <Modal title={photo.title} onClose={() => setPhoto(null)}>{photo.src ? <img className="photo" src={photo.src} alt="" /> : <p>المرفق مش موجود</p>}</Modal>}
    </div>
  );
}

function Report() {
  const { run } = useUi();
  const [range, setRange] = useState({ from: monthStart(), to: today() });
  const [data, setData] = useState(null);
  const load = () => run(async () => setData(await call('hrReport', range)));
  useEffect(() => { load(); }, [range]);
  if (!data) return <Loader />;
  const pct = (v) => (v === null ? '—' : `${v}%`);
  const headers = ['الموظف', 'الوظيفة', 'المدير', 'الميعاد', 'أيام الفترة', 'حضر', 'غياب', 'تأخير (دقيقة)', 'ساعات', 'نسبة الحضور', 'نسبة الساعات',
    ...data.types, 'طلبات مستنية', 'المرتب', 'سلف', 'مكافآت', 'خصومات', 'مرتبات اتصرفت', 'ضيافة اتفتحت', 'ضيافة اتصرفت'];
  const rowOf = (r) => [r.name, r.job, r.manager || '—', r.schedule, r.workdays, r.present, r.absent, r.late, r.hours, pct(r.attendanceRate), pct(r.hoursRate),
    ...data.types.map((t) => r.leaves[t] || 0), r.pending, fmt(r.baseSalary), fmt(r.advances), fmt(r.bonuses), fmt(r.deductions), fmt(r.salaries), fmt(r.mealsEarned), fmt(r.mealsUsed)];
  const print = () => run(() => call('printReport', {
    paper: 'a4',
    doc: {
      title: 'تقرير العاملين', range: `من ${data.from} لـ ${data.to}`,
      tables: [
        { title: 'الموظفين', headers, rows: data.rows.map(rowOf) },
        { title: 'الإجازات في الفترة', headers: ['الموظف', 'النوع', 'من', 'إلى', 'أيام', 'الحالة', 'وافق/رفض'], rows: data.leaves.map((l) => [l.name, l.type, l.from, l.to, l.days, STATUS[l.status], l.decidedBy]) },
      ],
    },
  }));

  return (
    <>
      <div className="card">
        <div className="row">
          <Field label="من" type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
          <Field label="إلى" type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
          <button className="primary" onClick={print}>طباعة (A4)</button>
        </div>
        <table className="data">
          <thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.id}>{rowOf(r).map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
        </table>
        <p><small>نسبة الحضور = أيام الحضور ÷ (أيام الفترة − أيام الراحة − الإجازات الموافق عليها). نسبة الساعات = الساعات الفعلية ÷ ساعات الشفتات اللي حضرها. الغياب والنسب لحد امبارح.</small></p>
      </div>
      <div className="card">
        <h2>الإجازات في الفترة</h2>
        <table>
          <thead><tr><th>الموظف</th><th>النوع</th><th>من</th><th>إلى</th><th>أيام</th><th>الحالة</th><th>وافق/رفض</th></tr></thead>
          <tbody>{data.leaves.map((l) => <tr key={l.id}><td>{l.name}</td><td>{l.type}</td><td>{l.from}</td><td>{l.to}</td><td>{l.days}</td><td>{STATUS[l.status]}</td><td>{l.decidedBy}</td></tr>)}</tbody>
        </table>
        {!data.leaves.length && <p>مفيش إجازات في الفترة دي</p>}
      </div>
    </>
  );
}

// القواعد اللي كانت ثابتة: أنواع الإجازات وشروطها، وأيام الراحة، والسلفة، وفرق الأسعار
function Rules() {
  const { run, toast } = useUi();
  const [form, setForm] = useState(null);
  const load = () => run(async () => setForm(await call('hrPolicy')));
  useEffect(() => { load(); }, []);
  if (!form) return <Loader />;
  const setType = (i, key, value) => setForm({ ...form, leaveTypes: form.leaveTypes.map((t, j) => (j === i ? { ...t, [key]: value } : t)) });
  const save = () => run(async () => { setForm(await call('saveHrPolicy', form)); toast('اتحفظت القواعد'); });
  return (
    <div className="card">
      <h2>أنواع الإجازات وقواعدها</h2>
      <table className="data">
        <thead><tr><th>النوع</th><th>أقصى أيام متصلة</th><th>يتطلب قبلها بكام يوم</th><th>ينفع بأثر رجعي كام يوم</th><th>مرفق مطلوب لو أكتر من (يوم) — فاضي = مش مطلوب</th><th>شغال</th></tr></thead>
        <tbody>
          {form.leaveTypes.map((t, i) => (
            <tr key={i}>
              <td><input value={t.name} onChange={(e) => setType(i, 'name', e.target.value)} /></td>
              <td><input type="number" min="1" value={t.maxDays} onChange={(e) => setType(i, 'maxDays', e.target.value)} /></td>
              <td><input type="number" min="0" value={t.noticeDays} onChange={(e) => setType(i, 'noticeDays', e.target.value)} /></td>
              <td><input type="number" min="0" value={t.retroDays} onChange={(e) => setType(i, 'retroDays', e.target.value)} /></td>
              <td><input type="number" min="0" value={t.fileAfterDays ?? ''} onChange={(e) => setType(i, 'fileAfterDays', e.target.value)} /></td>
              <td><input type="checkbox" checked={t.active !== false} onChange={(e) => setType(i, 'active', e.target.checked)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button onClick={() => setForm({ ...form, leaveTypes: [...form.leaveTypes, { name: '', maxDays: 1, noticeDays: 0, retroDays: 0, fileAfterDays: '', active: true }] })}>+ نوع إجازة</button>
      <h2>تصنيف الموظفين (الوظايف)</h2>
      <p className="muted-line">وظيفة في كل سطر. أي وظيفة فيها كلمة «باريستا» بيتحمّل عجز الجرد.</p>
      <textarea rows={6} value={(form.jobs || []).join('\n')} onChange={(e) => setForm({ ...form, jobs: e.target.value.split('\n') })} />
      <h2>المرتبات والسلف والمشتريات</h2>
      <div className="grid">
        <Field label="أيام راحة مدفوعة في الشهر (الغياب بعدها بيتخصم)" type="number" min="0" value={form.offDays} onChange={(e) => setForm({ ...form, offDays: e.target.value })} />
        <Field label="أيام شغل بتفضل متعلقة لآخر الشهر (مش بتتاخد سلفة)" type="number" min="0" value={form.advanceHoldDays} onChange={(e) => setForm({ ...form, advanceHoldDays: e.target.value })} />
        <Field label="فرق سعر الشراء اللي يعتبر غريب (%)" type="number" min="0" value={form.priceTolerance} onChange={(e) => setForm({ ...form, priceTolerance: e.target.value })} />
      </div>
      <button className="primary big" onClick={save}>حفظ القواعد</button>
    </div>
  );
}

const SECTIONS = { 'الموظفين والهيكل': Employees, 'الإجازات': Leaves, 'تقرير العاملين': Report, 'القواعد': Rules };

export default function Hr({ sub }) {
  const Section = SECTIONS[sub] || Employees;
  return <div className="page"><Section /></div>;
}
