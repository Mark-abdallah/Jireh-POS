// سجل العمليات: كل حاجة اتعملت في البرنامج، ببحث وفلاتر وتقارير (طباعة وExcel للي ظاهر بعد الفلتر)
import { useEffect, useState } from 'react';
import { Loader } from '../Logo';
import { call, useUi } from '../ui';

const PAGE = 200;
const ROLES = { programmer: 'مبرمج', owner: 'صاحب البيزنس', accountant: 'محاسب', manager: 'مدير', cashier: 'كاشير', waiter: 'ويتر', hr: 'شؤون العاملين', chef: 'شيف', custom: 'صلاحيات خاصة' };
const HEAD = ['الوقت', 'المستخدم', 'الدور', 'الجهاز', 'العملية', 'التفاصيل'];
const cells = (a) => [a.at, a.user || '—', ROLES[a.role] || '', a.device || '', a.action, a.details || ''];

// آخر فلتر على الشاشة: زراير الطباعة اللي فوق بتطبع نفس اللي ظاهر
let filter = {};
export async function auditDoc(range, max = 1500) {
  const d = await call('audit', { ...filter, ...range, limit: max });
  const words = [filter.user && `المستخدم: ${filter.user}`, filter.action && `العملية: ${filter.action}`, filter.q && `بحث: ${filter.q}`].filter(Boolean).join(' — ');
  return {
    title: `سجل العمليات${words ? ` (${words})` : ''}`,
    kpis: [['عدد العمليات', String(d.total)], ['المستخدمين', String(d.byUser.length)], ['أنواع العمليات', String(d.byAction.length)]],
    tables: [
      { title: 'لكل مستخدم', headers: ['المستخدم', 'عدد العمليات', 'أول عملية', 'آخر عملية'], rows: d.byUser.map((u) => [u.name, String(u.count), u.first, u.last]), nums: [1], half: true },
      { title: 'لكل نوع عملية', headers: ['العملية', 'العدد', 'آخر مرة'], rows: d.byAction.map((u) => [u.name, String(u.count), u.last]), nums: [1], half: true },
      { title: d.total > d.rows.length ? `العمليات (آخر ${d.rows.length} من ${d.total})` : 'العمليات', headers: HEAD, rows: d.rows.map(cells), nums: [] },
    ],
  };
}

export default function AuditLog({ range }) {
  const { run, toast } = useUi();
  const [f, setF] = useState({ q: '', user: '', action: '' });
  const [d, setD] = useState(null);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    filter = f;
    let alive = true;
    const timer = setTimeout(() => run(async () => { const r = await call('audit', { ...f, ...range, limit }); if (alive) setD(r); }), 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [f, range.from, range.to, limit]);
  useEffect(() => () => { filter = {}; }, []);
  if (!d) return <Loader />;
  const put = (key) => (value) => { setLimit(PAGE); setF({ ...f, [key]: value }); };
  const excel = () => run(async () => {
    const doc = await auditDoc(range, 20000);
    const file = await call('exportTable', { doc, name: `سجل العمليات ${range.from} لـ ${range.to}` });
    if (file) toast(`اتحفظ: ${file}`);
  });
  const summary = (title, rows, key) => (
    <div className="card">
      <h2>{title}</h2>
      <div className="table-wrap short">
        <table className="data">
          <thead><tr><th>{key === 'user' ? 'المستخدم' : 'العملية'}</th><th className="num">العدد</th><th>آخر مرة</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.name} className="click" onClick={() => r.name !== '—' && put(key)(f[key] === r.name ? '' : r.name)}><td>{r.name}</td><td className="num">{r.count}</td><td>{r.last}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
  return (
    <>
      <div className="card">
        <div className="row audit-filter">
          <input placeholder="ابحث: اسم، رقم أوردر، صنف، مبلغ…" value={f.q} onChange={(e) => put('q')(e.target.value)} />
          <select value={f.user} onChange={(e) => put('user')(e.target.value)}><option value="">كل المستخدمين</option>{d.users.map((u) => <option key={u}>{u}</option>)}</select>
          <select value={f.action} onChange={(e) => put('action')(e.target.value)}><option value="">كل العمليات</option>{d.actions.map((u) => <option key={u}>{u}</option>)}</select>
          {(f.q || f.user || f.action) && <button onClick={() => { setLimit(PAGE); setF({ q: '', user: '', action: '' }); }}>مسح الفلتر</button>}
          <button className="primary" onClick={excel}>السجل Excel</button>
        </div>
        <p className="muted-line">{d.total} عملية. دوس على مستخدم أو عملية تحت علشان تشوف بتاعته بس.</p>
      </div>
      <div className="two-cols">{summary('لكل مستخدم', d.byUser, 'user')}{summary('لكل نوع عملية', d.byAction, 'action')}</div>
      <div className="card">
        <h2>العمليات</h2>
        <div className="table-wrap">
          <table className="data">
            <thead><tr>{HEAD.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{d.rows.map((a) => <tr key={a.id}>{cells(a).map((v, i) => <td key={HEAD[i]}>{i === 4 ? <b>{v}</b> : v}</td>)}</tr>)}</tbody>
          </table>
        </div>
        {!d.rows.length && <p className="empty">مفيش عمليات بالفلتر ده في الفترة دي</p>}
        {d.total > d.rows.length && <button onClick={() => setLimit(limit + 500)}>عرض أكتر ({d.total - d.rows.length} كمان)</button>}
      </div>
    </>
  );
}
