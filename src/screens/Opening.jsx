import { useEffect, useRef, useState } from 'react';
import { call, fmt, useUi, matches } from '../ui';
import { Loader } from '../Logo';
import Settings from './Settings';
import Hr from './Hr';
import Suppliers from './Suppliers';
import { Waiters } from './Sales';
import { Assets } from './Reports';

// معالج الافتتاح: كل الداتا الافتتاحية خطوة بخطوة، وآخر خطوة جرد أول المدة اللي بيفتح البرنامج
const STEPS = [
  { title: 'الكافيه والإيصال والطابعات', hint: 'اسم الكافيه واللوجو والطابعات وعدد الترابيزات', view: () => <Settings sub="الإيصال والطابعات" /> },
  { title: 'الضريبة والخدمة', hint: 'نسبة الخدمة والضريبة وعلى إيه بتتحسب', view: () => <Settings sub="الضريبة والخدمة" /> },
  { title: 'المستخدمين', hint: 'حسابات الدخول: صاحب الكافيه والمحاسب والكاشير والويتر', view: () => <Settings sub="المستخدمين" /> },
  { title: 'الموظفين', hint: 'تسجيل العاملين بالوظيفة والمرتب ومواعيد الشغل', view: () => <Hr sub="الموظفين والهيكل" /> },
  { title: 'الموردين', hint: 'الموردين اللي هتشتري منهم، واللي عليك لكل واحد وميعاد سداده', view: () => <Suppliers /> },
  { title: 'الويترز', hint: 'أسماء الويترز اللي بتتحسب عليهم الطلبات', view: () => <Waiters /> },
  { title: 'الأصول الثابتة', hint: 'الأجهزة والمعدات والفرش بتكلفتها ومدة إهلاكها بالسنين، والإهلاك بيتخصم كل شهر لوحده', view: () => <div className="card"><Assets /></div> },
  { title: 'جرد أول المدة', hint: 'رصيد المخزن اللي البرنامج بيبدأ بيه' },
];

// بداية فتح البرنامج: جرد أول المدة لكل الخامات. ده الرصيد اللي البرنامج بيبدأ بيه، وقبله مفيش بيع ولا مشتريات
export default function Opening({ user, onDone, onLogout }) {
  const [step, setStep] = useState(Number(localStorage.getItem('openingStep')) || 0);
  const go = (n) => { localStorage.setItem('openingStep', String(n)); setStep(n); window.scrollTo(0, 0); };
  const desk = ['accountant', 'owner', 'programmer'].includes(user.role);
  if (!desk) return <OpeningCount user={user} onDone={onDone} onLogout={onLogout} />;
  const current = STEPS[step];
  return (
    <div className="opening page">
      <div className="card opening-head">
        <h2>افتتاح البرنامج — خطوة {step + 1} من {STEPS.length}: {current.title}</h2>
        <p className="muted-line">{current.hint}. تقدر ترجع لأي خطوة، وكل ده يتعدل بعدين من جوه البرنامج.</p>
        <div className="chips">{STEPS.map((x, i) => <button key={x.title} className={i === step ? 'on' : i < step ? 'done' : ''} onClick={() => go(i)}>{i < step ? '✔ ' : ''}{x.title}</button>)}</div>
        <div className="row">
          <button disabled={!step} onClick={() => go(step - 1)}>→ السابق</button>
          <span className="grow" />
          <button className="ghost" onClick={onLogout}>خروج</button>
          {step < STEPS.length - 1 && <button className="primary" onClick={() => go(step + 1)}>التالي ←</button>}
        </div>
      </div>
      {current.view ? <current.view key={step} /> : <OpeningCount user={user} onDone={() => { localStorage.removeItem('openingStep'); onDone(); }} onLogout={onLogout} embedded />}
    </div>
  );
}

function OpeningCount({ user, onDone, onLogout, embedded }) {
  const { run, toast, prompt } = useUi();
  const [rows, setRows] = useState(null);
  const [actual, setActual] = useState({});
  const [search, setSearch] = useState('');
  const inputs = useRef([]);
  const desk = ['accountant', 'owner', 'programmer'].includes(user.role);
  useEffect(() => { if (desk) run(async () => setRows((await call('stockCountData')).rows)); }, []);

  if (!desk) {
    return (
      <div className="opening-gate card">
        <h2>البرنامج لسه مفتحش</h2>
        <p>أول خطوة هي جرد أول المدة، والمحاسب أو صاحب الكافيه هو اللي بيعمله. بعده البيع يشتغل على طول.</p>
        <button onClick={onLogout}>خروج</button>
      </div>
    );
  }
  if (!rows) return <Loader full />;
  const has = (r) => actual[r.id] !== undefined && actual[r.id] !== '';
  const done = rows.filter(has).length;
  const value = rows.filter(has).reduce((s, r) => s + Number(actual[r.id]) * r.unit_cost, 0);
  const shown = rows.filter((r) => matches(r.name, search));
  const next = (e, i) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const el = inputs.current[i + 1];
    if (el) { el.focus(); el.select(); } else e.target.blur();
  };
  const sheet = (withQty) => ({
    title: withQty ? 'رصيد أول المدة' : 'ورقة جرد أول المدة', range: new Date().toLocaleString('ar-EG-u-nu-latn'),
    kpis: withQty ? [['عدد الخامات', rows.length], ['قيمة المخزون', Math.round(value * 100) / 100]] : [],
    tables: [{ title: 'الخامات', headers: ['الخامة', 'الوحدة', 'الرصيد', 'تكلفة الوحدة', 'القيمة'], nums: [2, 3, 4],
      totals: withQty ? ['الإجمالي', '', '', '', Math.round(value * 100) / 100] : undefined,
      rows: rows.map((r) => (withQty && has(r) ? [r.name, r.unit || '', Number(actual[r.id]), r.unit_cost, Math.round(Number(actual[r.id]) * r.unit_cost * 100) / 100] : [r.name, r.unit || '', '', r.unit_cost, ''])) }],
  });
  const importFile = () => run(async () => {
    const r = await call('importCount');
    if (!r) return;
    setActual({ ...actual, ...r.actual });
    toast(`اتحمّل ${Object.keys(r.actual).length} خامة من الملف${r.unknown.length ? ` — مش معروف: ${r.unknown.slice(0, 5).join('، ')}` : ''}`, !!r.unknown.length);
  });
  const zeroRest = () => setActual(Object.fromEntries(rows.map((r) => [r.id, has(r) ? actual[r.id] : '0'])));
  const apply = async () => {
    if (done < rows.length) return toast(`لسه ${rows.length - done} خامة من غير رصيد — اكتب 0 للي مش موجود أو دوس «الباقي صفر»`, true);
    if (!(await prompt(`اعتماد رصيد أول المدة؟ ${rows.length} خامة بقيمة ${fmt(value)} ج. ده الرصيد اللي البرنامج هيبدأ بيه ومش هيتعدل بعد كده غير بجرد عادي`, false))) return;
    run(async () => {
      const r = await call('applyOpening', { rows: rows.map((x) => ({ id: x.id, actual: actual[x.id] })) });
      await call('printReport', { paper: 'a4', doc: sheet(true) }).catch(() => {});
      toast(`البرنامج اتفتح — رصيد أول المدة ${fmt(r.value)} ج`);
      onDone();
    });
  };
  return (
    <div className={embedded ? '' : 'opening page'}>
      <div className="card">
        <h2>جرد أول المدة</h2>
        <p className="muted-line">اعدّ كل الخامات اللي في الكافيه واكتب الرصيد الفعلي. ده رصيد أول المدة اللي البرنامج هيبدأ بيه، وبعد ما تعتمده البيع والمشتريات يشتغلوا. اكتب الرقم ودوس إنتر يروح للخانة اللي بعدها.</p>
        <div className="row">
          <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
          <b>اتكتب: {done} من {rows.length} · القيمة: {fmt(value)} ج</b>
          <span className="grow" />
          <button onClick={() => run(() => call('printReport', { paper: 'a4', doc: sheet(false) }))}>طباعة ورقة العدّ</button>
          <button onClick={() => run(async () => { const f = await call('exportCount', { actual }); if (f) toast(`اتحفظ: ${f}`); })}>تصدير إكسيل</button>
          <button onClick={importFile}>استيراد إكسيل</button>
          <button onClick={zeroRest}>الباقي صفر</button>
          <button className="primary" onClick={apply}>اعتماد وفتح البرنامج</button>
          {!embedded && <button className="ghost" onClick={onLogout}>خروج</button>}
        </div>
        <table>
          <thead><tr><th>الخامة</th><th>الوحدة</th><th>الرصيد الفعلي</th><th>تكلفة الوحدة</th><th>القيمة</th></tr></thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={r.id} className={has(r) ? 'checked' : ''}>
                <td>{r.name}</td><td>{r.unit}</td>
                <td><input ref={(el) => { inputs.current[i] = el; }} type="number" min="0" step="any" value={actual[r.id] ?? ''} onKeyDown={(e) => next(e, i)} onChange={(e) => setActual({ ...actual, [r.id]: e.target.value })} /></td>
                <td>{fmt(r.unit_cost)}</td>
                <td>{has(r) ? `${fmt(Number(actual[r.id]) * r.unit_cost)} ج` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
