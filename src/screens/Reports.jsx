import { useEffect, useState } from 'react';
import { Field, Modal, call, fmt, fmtQty, today, useUi } from '../ui';
import { BarList, Columns } from '../Charts';
import { Loader } from '../Logo';
import InvoiceView from '../InvoiceView';
import AccountTree, { treeDoc } from './AccountTree';
import AuditLog, { auditDoc } from './AuditLog';
import { lang, tr } from '../i18n';

const BRAND = '#b0502f';
const BLUE = '#2a78d6';
const GREEN = '#5f8a1f';
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (key) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const ymd = (d) => d.toLocaleDateString('en-CA');

const PRESETS = [
  ['النهارده', () => ({ from: today(), to: today() })],
  ['امبارح', () => { const d = new Date(); d.setDate(d.getDate() - 1); return { from: ymd(d), to: ymd(d) }; }],
  ['آخر 7 أيام', () => { const d = new Date(); d.setDate(d.getDate() - 6); return { from: ymd(d), to: today() }; }],
  ['الشهر ده', () => ({ from: `${today().slice(0, 7)}-01`, to: today() })],
  ['الشهر اللي فات', () => { const d = new Date(); return { from: ymd(new Date(d.getFullYear(), d.getMonth() - 1, 1)), to: ymd(new Date(d.getFullYear(), d.getMonth(), 0)) }; }],
  ['السنة دي', () => ({ from: `${today().slice(0, 4)}-01-01`, to: today() })],
];

// جدول موصوف بأعمدة: [العنوان, القيمة من السطر, النوع, يتجمع؟]
// النوع: money فلوس، qty عدد، pct نسبة، ومن غير نوع = كلام
const show = (v, type) => (v === null || v === undefined || v === '' ? '—' : type === 'pct' ? `${fmt(v)}%` : type === 'qty' ? fmtQty(v) : type ? fmt(v) : String(v));
const cellClass = (v, type) => (type ? `num${Number(v) < 0 ? ' neg' : ''}` : '');
const totalsOf = (spec) => (spec.cols.some((c) => c[3]) && spec.rows.length > 1
  ? spec.cols.map((c, j) => (j === 0 ? 'الإجمالي' : c[3] ? Math.round(spec.rows.reduce((s, r) => s + (Number(c[1](r)) || 0), 0) * 100) / 100 : null))
  : null);

function SpecTable({ spec, onRow }) {
  const totals = totalsOf(spec);
  return (
    <div className="card">
      {spec.title && <h2>{spec.title}</h2>}
      {spec.note && <p className="note">{spec.note}</p>}
      <div className="table-wrap">
        <table className="data">
          <thead><tr>{spec.cols.map(([h, , type]) => <th key={h} className={type ? 'num' : ''}>{h}</th>)}</tr></thead>
          <tbody>
            {spec.rows.map((r, i) => (
              <tr key={i} onClick={onRow ? () => onRow(i) : undefined} className={onRow ? 'click' : ''}>
                {spec.cols.map(([h, get, type]) => { const v = get(r); return <td key={h} className={cellClass(v, type)}>{type ? <span dir="ltr">{show(v, type)}</span> : show(v, type)}</td>; })}
              </tr>
            ))}
          </tbody>
          {totals && (
            <tfoot><tr>{totals.map((v, j) => <td key={j} className={j ? cellClass(v, spec.cols[j][2]) : ''}>{j === 0 ? v : v === null ? '' : <span dir="ltr">{show(v, spec.cols[j][2])}</span>}</td>)}</tr></tfoot>
          )}
        </table>
      </div>
      {!spec.rows.length && <p className="empty">مفيش بيانات في الفترة دي</p>}
    </div>
  );
}

// نفس الجدول بس نصوص جاهزة للورق
const printTable = (spec, extra = {}) => {
  const totals = totalsOf(spec);
  return {
    title: spec.title,
    headers: spec.cols.map((c) => c[0]),
    rows: spec.rows.map((r) => spec.cols.map(([, get, type]) => show(get(r), type))),
    nums: spec.cols.map((c, j) => (c[2] ? j : -1)).filter((j) => j >= 0),
    totals: totals && totals.map((v, j) => (j === 0 ? v : v === null ? '' : show(v, spec.cols[j][2]))),
    ...extra,
  };
};

// ===== الملخص =====
const numbers = (data) => ({ avg: data.orders ? data.net / data.orders : 0, paid: data.byMethod.reduce((s, m) => s + m.amount, 0) });

const incomeRows = (data) => [
  { label: 'إجمالي المبيعات', value: data.gross },
  { label: 'الخصومات', value: -data.discount },
  { label: 'الضيافة', value: -data.hospitality },
  ...(data.events ? [{ label: 'رسوم حجز ومناسبات', value: data.events }] : []),
  { label: 'صافي المبيعات', value: data.net, strong: true },
  { label: 'تكلفة الخامات (من الوصفات)', value: -data.cost },
  ...(data.eventCost ? [{ label: 'مشتريات المناسبات', value: -data.eventCost }] : []),
  { label: 'مجمل الربح', value: data.grossProfit, strong: true },
  { label: 'المصروفات', value: -data.expenses },
  ...(data.waste ? [{ label: 'الهالك (بالتكلفة)', value: -data.waste }] : []),
  ...(data.countDiff ? [{ label: 'فرق الجرد', value: data.countDiff }] : []),
  ...(data.depreciation ? [{ label: 'إهلاك الأصول الثابتة', value: -data.depreciation }] : []),
  ...(data.assetGain ? [{ label: 'ربح / خسارة بيع أصول', value: data.assetGain }] : []),
  { label: 'صافي الربح', value: data.profit, strong: true, final: true },
].map((r) => ({ ...r, pct: pct(r.value, data.net) }));

const specs = {
  income: (data) => ({ title: 'قائمة الدخل', rows: incomeRows(data), cols: [['البند', (r) => r.label], ['% من المبيعات', (r) => r.pct, 'pct'], ['المبلغ', (r) => r.value, 'money']] }),
  methods: (data) => ({ title: 'طرق الدفع', rows: data.byMethod, cols: [['طريقة الدفع', (m) => m.method], ['النسبة %', (m) => pct(m.amount, numbers(data).paid), 'pct'], ['المبلغ', (m) => m.amount, 'money', true]] }),
  types: (data) => ({ title: 'صالة / تيك أواي', rows: data.byType, cols: [['النوع', (t) => t.type], ['الأوردرات', (t) => t.orders, 'qty', true], ['المبيعات', (t) => t.amount, 'money', true]] }),
  topQty: (books) => ({ title: 'أعلى 10 مبيعاً (بالكمية)', rows: [...books.products].filter((p) => p.sold > 0).sort((a, b) => b.sold - a.sold).slice(0, 10),
    cols: [['المنتج', (p) => p.name], ['المبيعات', (p) => p.sales, 'money'], ['الكمية', (p) => p.sold, 'qty']] }),
  topProfit: (books) => ({ title: 'أعلى 10 ربحاً (بالجنيه)', rows: [...books.products].filter((p) => p.sold > 0).map((p) => ({ ...p, earned: Math.round((p.sales - p.sold * p.unitCost) * 100) / 100 }))
    .sort((a, b) => b.earned - a.earned).slice(0, 10), cols: [['المنتج', (p) => p.name], ['الكمية', (p) => p.sold, 'qty'], ['الربح', (p) => p.earned, 'money']] }),
  spendShort: (books) => {
    const total = books.spend.reduce((s, r) => s + r.total, 0);
    return { title: 'الفلوس بتتصرف فين', rows: books.spend, cols: [['البند', (r) => r.name], ['النسبة %', (r) => pct(r.total, total), 'pct'], ['المبلغ', (r) => r.total, 'money', true]] };
  },
  monthlyShort: (books) => ({ title: 'شهرياً', rows: books.monthly, cols: [['الشهر', (m) => monthName(m.month)], ['صافي المبيعات', (m) => m.net, 'money', true], ['تكلفة الخامات', (m) => m.cost, 'money', true],
    ['المصروفات', (m) => m.expenses, 'money', true], ['صافي الربح', (m) => m.profit, 'money', true], ['النسبة %', (m) => m.margin, 'pct']] }),
};

const kpiList = (data) => {
  const { avg } = numbers(data);
  return [
    ['صافي المبيعات', data.net], ['مجمل الربح', data.grossProfit], ['المصروفات', data.expenses], ['صافي الربح', data.profit],
    ['عدد الأوردرات', data.orders, 'qty'], ['متوسط الأوردر', avg], ['إجمالي المبيعات', data.gross], ['الخصومات', data.discount],
    ['الضيافة', data.hospitality], ...(data.events ? [['رسوم حجز ومناسبات', data.events]] : []), ['تكلفة الخامات', data.cost], ['المشتريات (كاش)', data.purchases], ['آجل علينا للموردين', data.owed],
    ...(data.deposits ? [['ديبوزيت دخل في الفترة', data.deposits]] : []),
    ...(data.creditGiven || data.creditCollected || data.creditOwed ? [['آجل على العملاء في الفترة', data.creditGiven], ['آجل اتحصّل من العملاء', data.creditCollected], ['باقي على العملاء دلوقتي', data.creditOwed]] : []),
    ['فرق الكاش', data.cashDiff], ['فرق الإلكتروني', data.electronicDiff],
  ];
};

function Kpi({ label, value, tone, children }) {
  return (
    <div className={`kpi ${tone || ''}`}>
      <small>{label}</small>
      <b><span dir="ltr">{fmt(value)}</span> <span>ج</span></b>
      {children && <em>{children}</em>}
    </div>
  );
}

// الفروق والملاحظات: كل يوم فيه فرق أو ملاحظة، ومنين جت
function DiffModal({ range, onClose }) {
  const { run } = useUi();
  const [rows, setRows] = useState(null);
  useEffect(() => { run(async () => setRows(await call('shiftDiffs', range))); }, []);
  const sign = (v) => (v === 0 ? '—' : v > 0 ? `زيادة ${fmt(v)}` : `عجز ${fmt(-v)}`);
  return (
    <Modal title="الفروق والملاحظات" wide onClose={onClose}>
      {!rows ? <Loader /> : !rows.length ? <p>مفيش فروق ولا ملاحظات في الفترة دي</p> : rows.map((s) => (
        <div className="card" key={s.id}>
          <h3>{s.business_date} — قفل {s.closed_by}</h3>
          <table><tbody>
            <tr><td>الكاش: المفروض {fmt(s.expected_cash)} / الفعلي {fmt(s.actual_cash)}</td><td className={s.cashDiff < 0 ? 'neg' : ''}>{sign(s.cashDiff)}</td></tr>
            <tr><td>الإلكتروني: المفروض {fmt(s.expected_electronic)} / الفعلي {fmt(s.actual_electronic)}</td><td className={s.electronicDiff < 0 ? 'neg' : ''}>{sign(s.electronicDiff)}</td></tr>
          </tbody></table>
          {s.note && <p><b>ملاحظة الكاشير:</b> {s.note}</p>}
          {s.owner.length > 0 && <p><b>خاص بصاحب الكافيه:</b> {s.owner.map((r) => `${r.kind} ${fmt(r.amount)} — ${r.details}${r.note ? ` (${r.note})` : ''}`).join('؛ ')}</p>}
          {s.held.length > 0 && <p><b>ضيافة معلقة وقت التقفيل:</b> {s.held.map((h) => `#${h.id} ${h.hosp_reason} (${h.hosp_by})`).join('؛ ')}</p>}
        </div>
      ))}
    </Modal>
  );
}

// ===== أكتر الأيام مبيعًا =====
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const weekdayOf = (day) => new Date(`${day}T12:00:00`).getDay();
const round = (v) => Math.round(v * 100) / 100;
// المتوسط أعدل من الإجمالي: الفترة ممكن يكون فيها 5 أيام خميس و4 جمعة
const weekdayRows = (books) => [6, 0, 1, 2, 3, 4, 5].map((i) => {
  const days = books.daily.filter((d) => weekdayOf(d.day) === i && d.net > 0);
  const total = round(days.reduce((s, d) => s + d.net, 0));
  const top = [...days].sort((a, b) => b.net - a.net)[0];
  return { name: WEEKDAYS[i], count: days.length, total, average: days.length ? round(total / days.length) : 0, top };
});
const bestDays = (books, n = 10) => books.daily.filter((d) => d.net > 0).sort((a, b) => b.net - a.net).slice(0, n);

function WeekdayChart({ books }) {
  const rows = weekdayRows(books);
  const max = Math.max(...rows.map((r) => r.average));
  return <BarList title="أكتر أيام الأسبوع مبيعًا" note="متوسط صافي المبيعات لكل يوم من الأيام اللي كان فيها بيع"
    rows={max > 0 ? rows.map((r) => ({ label: r.name, note: r.count ? `(${r.count})` : '', value: r.average, best: r.average === max })) : []} />;
}

function MonthChart({ books }) {
  const months = [...new Set(books.daily.map((d) => d.day.slice(0, 7)))];
  const [picked, setPicked] = useState(null);
  const month = months.includes(picked) ? picked : months.at(-1);
  if (!month) return null;
  const last = month === today().slice(0, 7) ? Number(today().slice(8)) : new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
  const days = Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const values = days.map((day) => books.daily.find((d) => d.day === day)?.net || 0);
  const top = days.map((_, i) => i).filter((i) => values[i] > 0).sort((a, b) => values[b] - values[a]).slice(0, 3);
  return (
    <div className="chart-wide day-chart">
      {months.length > 1 && <div className="chips">{months.map((m) => <button key={m} className={m === month ? 'on' : ''} onClick={() => setPicked(m)}>{monthName(m)}</button>)}</div>}
      <Columns title={`أكتر أيام الشهر مبيعًا — ${monthName(month)}`} note="أعلى 3 أيام بلون أغمق ومبيعاتهم مكتوبة فوقهم" labels={days.map((d) => d.slice(8))} subs={days.map((d) => (lang === 'en' ? tr(WEEKDAYS[weekdayOf(d)]).slice(0, 3) : WEEKDAYS[weekdayOf(d)]))} best={top}
        series={[{ name: 'صافي المبيعات', color: BRAND, values }]} />
    </div>
  );
}

const weekdaySpec = (books) => ({ title: 'أيام الأسبوع', note: 'الترتيب بمتوسط اليوم', rows: weekdayRows(books).filter((r) => r.count).sort((a, b) => b.average - a.average), cols: [
  ['اليوم', (r) => r.name], ['عدد الأيام', (r) => r.count, 'qty', true], ['متوسط اليوم', (r) => r.average, 'money'], ['إجمالي المبيعات', (r) => r.total, 'money', true], ['أعلى يوم فيهم', (r) => r.top.day], ['مبيعاته', (r) => r.top.net, 'money']] });
const bestSpec = (books) => ({ title: 'أعلى 10 أيام مبيعًا', rows: bestDays(books), cols: [['اليوم', (d) => WEEKDAYS[weekdayOf(d.day)]], ['التاريخ', (d) => d.day], ['الوحدات', (d) => d.units, 'qty'], ['صافي المبيعات', (d) => d.net, 'money']] });

function BestDays({ books }) {
  return (
    <div className="grid">
      <MonthChart books={books} />
      <WeekdayChart books={books} />
      <SpecTable spec={bestSpec(books)} />
      <div className="chart-wide"><SpecTable spec={weekdaySpec(books)} /></div>
    </div>
  );
}

function Summary({ data, books, range }) {
  const { avg } = numbers(data);
  const [diffs, setDiffs] = useState(false);
  return (
    <>
      {diffs && <DiffModal range={range} onClose={() => setDiffs(false)} />}
      <div className="kpis">
        <Kpi label="صافي المبيعات" value={data.net}><span>أوردرات</span> {data.orders} · <span>متوسط الأوردر</span> {fmt(avg)}</Kpi>
        <Kpi label="مجمل الربح" value={data.grossProfit}><span dir="ltr">{fmt(pct(data.grossProfit, data.net))}</span><span>% من صافي المبيعات</span></Kpi>
        <Kpi label="المصروفات" value={data.expenses}><span dir="ltr">{fmt(pct(data.expenses, data.net))}</span><span>% من صافي المبيعات</span></Kpi>
        <Kpi label="صافي الربح" value={data.profit} tone={data.profit >= 0 ? 'good' : 'bad'}><span dir="ltr">{fmt(pct(data.profit, data.net))}</span><span>% من صافي المبيعات</span></Kpi>
      </div>
      <div className="stats small">
        {kpiList(data).slice(6).map(([label, value]) => (
          <div className={`stat${(label.startsWith('فرق') && value < 0) ? ' bad' : ''}${label.startsWith('فرق') ? ' click' : ''}`} key={label} onClick={label.startsWith('فرق') ? () => setDiffs(true) : undefined}><small>{label}</small><b dir="ltr">{fmt(value)}</b>{label.startsWith('فرق') && <small>دوس تشوف منين</small>}</div>
        ))}
      </div>
      <div className="grid">
        <div className="card income">
          <h2>قائمة الدخل</h2>
          {incomeRows(data).map((r) => (
            <div key={r.label} className={`income-row${r.strong ? ' strong' : ''}${r.final ? (r.value >= 0 ? ' good' : ' bad') : ''}`}>
              <span>{r.label}</span><small dir="ltr">{fmt(r.pct)}%</small><b dir="ltr" className={r.value < 0 ? 'neg' : ''}>{fmt(r.value)}</b>
            </div>
          ))}
          <p className="note">تكلفة الخامات محسوبة من الوصفات على اللي اتباع فعلاً، والمشتريات مش بتتخصم هنا علشان متتحسبش مرتين.</p>
        </div>
        <BarList title="طرق الدفع" rows={data.byMethod.map((m) => ({ label: m.method, value: m.amount }))} />
        {books.monthly.length > 1 && (
          <Columns title="شهرياً" labels={books.monthly.map((m) => monthName(m.month))} series={[
            { name: 'صافي المبيعات', color: BRAND, values: books.monthly.map((m) => m.net) },
            { name: 'المصروفات', color: BLUE, values: books.monthly.map((m) => m.expenses) },
            { name: 'صافي الربح', color: GREEN, values: books.monthly.map((m) => m.profit) },
          ]} />
        )}
        <WeekdayChart books={books} />
        <MonthChart books={books} />
        <BarList title="أعلى 10 مبيعاً (بالكمية)" rows={specs.topQty(books).rows.map((p) => ({ label: p.name, value: p.sold }))} />
        <BarList title="أعلى 10 ربحاً (بالجنيه)" rows={specs.topProfit(books).rows.map((p) => ({ label: p.name, value: p.earned }))} />
        <BarList title="الفلوس بتتصرف فين" rows={books.spend.map((s) => ({ label: s.name, value: s.total }))} />
        <SpecTable spec={specs.types(data)} />
      </div>
    </>
  );
}

const summaryDoc = ({ data, books }) => ({
  title: 'ملخص الفترة',
  kpis: kpiList(data).map(([label, value, type]) => [label, show(value, type || 'money')]),
  tables: [
    printTable(specs.income(data), { half: true }),
    printTable(specs.methods(data), { half: true, bars: data.byMethod.map((m) => m.amount) }),
    printTable(specs.topQty(books), { half: true }),
    printTable(specs.topProfit(books), { half: true }),
    printTable(specs.spendShort(books), { half: true }),
    printTable(specs.types(data), { half: true }),
    printTable({ ...bestSpec(books), title: 'أكتر الأيام مبيعًا' }, { half: true }),
    printTable(specs.monthlyShort(books)),
  ],
});

// ===== التقفيل اليومي والشهري =====
const DAILY = [
  ['التاريخ', (d) => d.day], ['الوحدات', (d) => d.units, 'qty', true], ['صافي المبيعات', (d) => d.net, 'money', true],
  ['كاش', (d) => d.cash, 'money', true], ['إلكتروني', (d) => d.electronic, 'money', true], ['تكلفة الخامات', (d) => d.cost, 'money', true],
  ['المصروفات', (d) => d.expenses, 'money', true], ['المشتريات', (d) => d.purchases, 'money', true], ['صافي اليوم', (d) => d.profit, 'money', true],
  ['عجز / زيادة', (d) => (d.closed ? d.cashDiff + d.electronicDiff : null), 'money', true], ['قفل بواسطة', (d) => (d.closed ? d.closedBy : 'لسه مفتوح')],
];
const DAILY_FULL = [
  ['التاريخ', (d) => d.day], ['الوحدات', (d) => d.units, 'qty', true], ['المبيعات', (d) => d.gross, 'money', true], ['الخصومات', (d) => d.discount, 'money', true],
  ['الضيافة', (d) => d.hospitality, 'money', true], ['رسوم حجز', (d) => d.events, 'money', true], ['صافي المبيعات', (d) => d.net, 'money', true], ['ديبوزيت دخل', (d) => d.deposits, 'money', true], ['آجل على العملاء', (d) => d.creditGiven, 'money', true], ['آجل اتحصّل', (d) => d.creditCollected, 'money', true], ['المفروض كاش', (d) => d.cash, 'money', true],
  ['المفروض إلكتروني', (d) => d.electronic, 'money', true], ['تكلفة الخامات', (d) => d.cost, 'money', true], ['مشتريات المناسبات', (d) => d.eventCost, 'money', true], ['المصروفات', (d) => d.expenses, 'money', true],
  ['المشتريات', (d) => d.purchases, 'money', true], ['كاش فعلي', (d) => d.actualCash, 'money', true], ['إلكتروني فعلي', (d) => d.actualElectronic, 'money', true],
  ['المحصل', (d) => (d.closed ? d.actualCash + d.actualElectronic : null), 'money', true], ['عجز / زيادة', (d) => (d.closed ? d.cashDiff + d.electronicDiff : null), 'money', true],
  ['فرق الكاش', (d) => (d.closed ? d.cashDiff : null), 'money', true], ['فرق الإلكتروني', (d) => (d.closed ? d.electronicDiff : null), 'money', true],
  ['صافي اليوم', (d) => d.profit, 'money', true], ['قفل بواسطة', (d) => d.closedBy], ['ملاحظات', (d) => d.note],
];
const dailySpec = (books, full) => ({ title: 'التقفيل اليومي', note: 'صافي اليوم = صافي المبيعات − تكلفة الخامات − مشتريات المناسبات − المصروفات. العجز بالسالب والزيادة بالموجب.', rows: books.daily, cols: full ? DAILY_FULL : DAILY });

function Daily({ books, range }) {
  const [full, setFull] = useState(false);
  const [diffs, setDiffs] = useState(false);
  return (
    <>
      {diffs && <DiffModal range={range} onClose={() => setDiffs(false)} />}
      <button onClick={() => setDiffs(true)}>الفروق والملاحظات</button>
      <label className="check inline"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} /> كل الأعمدة (زي الشيت)</label>
      <SpecTable spec={dailySpec(books, full)} />
    </>
  );
}

const monthlySpec = (books) => ({ title: 'التقفيل الشهري', note: 'النسبة = صافي الربح ÷ صافي المبيعات. بعد الإهلاك = صافي الربح − إهلاك الأصول.', rows: books.monthly, cols: [
  ['الشهر', (m) => monthName(m.month)], ['الوحدات', (m) => m.units, 'qty', true], ['صافي المبيعات', (m) => m.net, 'money', true], ['تكلفة الخامات', (m) => m.cost, 'money', true], ['مشتريات المناسبات', (m) => m.eventCost, 'money', true],
  ['مجمل الربح', (m) => m.grossProfit, 'money', true], ['المصروفات', (m) => m.expenses, 'money', true], ['صافي الربح', (m) => m.profit, 'money', true], ['النسبة %', (m) => m.margin, 'pct'],
  ['المشتريات', (m) => m.purchases, 'money', true], ['عجز / زيادة', (m) => m.cashDiff + m.electronicDiff, 'money', true], ['أيام اتقفلت', (m) => m.closedDays, 'qty', true],
  ['الإهلاك', (m) => m.depreciation, 'money', true], ['بعد الإهلاك', (m) => m.afterDepreciation, 'money', true], ['شراء أصول', (m) => m.assetPurchases, 'money', true],
] });

// ===== الصرف =====
const spendSpec = (books) => {
  const months = books.monthly.map((m) => m.month);
  const total = books.spend.reduce((s, r) => s + r.total, 0);
  return { title: 'تحليل الصرف', note: 'المصروفات والمشتريات اللي اتدفعت في الفترة، موزعة على الشهور.', rows: books.spend, cols: [
    ['البند', (r) => r.name], ['النوع', (r) => r.kind], ...months.map((m) => [monthName(m), (r) => r.months[m] || 0, 'money', true]),
    ['الإجمالي', (r) => r.total, 'money', true], ['النسبة %', (r) => pct(r.total, total), 'pct']] };
};

function Spend({ books }) {
  const total = books.spend.reduce((s, r) => s + r.total, 0);
  const fixed = books.spend.filter((r) => r.kind === 'ثابت').reduce((s, r) => s + r.total, 0);
  return (
    <>
      <div className="stats">
        <div className="stat"><small>مصاريف ثابتة</small><b>{fmt(fixed)}</b></div>
        <div className="stat"><small>مصاريف متغيرة ومشتريات</small><b>{fmt(total - fixed)}</b></div>
        <div className="stat"><small>الإجمالي</small><b>{fmt(total)}</b></div>
      </div>
      <BarList title="الفلوس بتتصرف فين" rows={books.spend.map((s) => ({ label: s.name, value: s.total }))} />
      <SpecTable spec={spendSpec(books)} />
    </>
  );
}

// ===== المنتجات والمخزون والمبيعات =====
const productsSpec = (books) => ({ title: 'المنتجات والتكلفة', note: 'دوس على أي منتج تشوف وصفته', rows: books.products, cols: [
  ['المنتج', (p) => p.name], ['القسم', (p) => p.category], ['سعر البيع', (p) => p.price || null, 'money'], ['تكلفة الوحدة', (p) => p.unitCost, 'money'],
  ['ربح الوحدة', (p) => p.profit, 'money'], ['نسبة الربح %', (p) => p.margin, 'pct'], ['الكمية المباعة', (p) => p.sold, 'qty', true], ['إجمالي المبيعات', (p) => p.sales, 'money', true]] });

function Products({ books }) {
  const { run } = useUi();
  const [recipe, setRecipe] = useState(null);
  return (
    <>
      <SpecTable spec={productsSpec(books)} onRow={(i) => run(async () => setRecipe({ name: books.products[i].name, rows: await call('recipe', { id: books.products[i].id }) }))} />
      {recipe && (
        <Modal title={`وصفة ${recipe.name}`} onClose={() => setRecipe(null)}>
          <SpecTable spec={{ rows: recipe.rows, cols: [['الخامة', (r) => r.name], ['الكمية', (r) => r.qty, 'qty'], ['الوحدة', (r) => r.unit], ['التكلفة', (r) => r.cost, 'money', true]] }} />
        </Modal>
      )}
    </>
  );
}

const stockSpec = (books) => ({ title: 'جرد الخامات', note: `قيمة المخزون: ${fmt(books.stock.reduce((s, i) => s + i.value, 0))} ج — تعديل الرصيد من الإعدادات ← المخزن`, rows: books.stock, cols: [
  ['الخامة', (i) => i.name], ['الوحدة', (i) => i.unit], ['أول المدة', (i) => i.stock - i.purchased - i.produced + i.consumed, 'qty'], ['المشتريات', (i) => i.purchased, 'qty'],
  ['المستهلك', (i) => i.consumed, 'qty'], ['الإنتاج', (i) => i.produced, 'qty'], ['الرصيد الحالي', (i) => i.stock, 'qty'], ['حد الطلب', (i) => i.reorder_level, 'qty'], ['الحالة', (i) => (i.low ? 'اطلب' : '')],
  ['سعر الوحدة', (i) => i.unit_cost, 'money'], ['قيمة المخزون', (i) => i.value, 'money', true]] });

const salesSpec = (books) => ({ title: 'سجل المبيعات (آخر 2000 سطر)', rows: books.sales, cols: [
  ['الوقت', (s) => s.at], ['أوردر', (s) => s.orderId], ['النوع', (s) => (s.tableNo ? `ترابيزة ${s.tableNo}` : s.type)], ['المنتج', (s) => s.name], ['الاختيارات', (s) => s.options],
  ['الكمية', (s) => s.qty, 'qty', true], ['السعر', (s) => s.price, 'money'], ['الإجمالي', (s) => s.total, 'money', true], ['تكلفة الخامات', (s) => s.cost, 'money', true], ['الدفع', (s) => s.methods || 'ضيافة']] });

// ===== الأصول والسجل (بيتحملوا لوحدهم) =====
// ===== الأصول الثابتة والإهلاكات =====
// الإهلاك على التكلفة كلها بالتساوي على شهور المدة. لو الأصل اتباع أو اتخرد، الفرق بين سعره والقيمة الدفترية ربح أو خسارة
const assetsSpec = (list) => ({ title: 'الأصول', note: 'دوس على أصل علشان تعدله أو تبيعه أو تخرده', rows: list, cols: [
  ['الأصل', (a) => a.name], ['الفئة', (a) => a.category], ['اتشرى', (a) => a.bought_on], ['التكلفة', (a) => a.cost, 'money'], ['المدة (سنين)', (a) => a.life_years, 'qty'],
  ['القسط الشهري', (a) => a.monthly, 'money'], ['شهور اتحسبت', (a) => `${a.months} من ${a.totalMonths}`], ['مجمع الإهلاك', (a) => a.accumulated, 'money'],
  ['القيمة الدفترية', (a) => (a.gone ? null : a.bookValue), 'money', true], ['الحالة', (a) => a.status], ['تاريخ البيع', (a) => a.disposed_on || '']] });
const assetMonthsSpec = (r) => ({ title: 'الإهلاك كل شهر', rows: r.months, cols: [['الشهر', (m) => monthName(m.month)], ['أصول', (m) => m.assets, 'qty'], ['الإهلاك (الشهر كامل)', (m) => m.depreciation, 'money']] });
const disposalsSpec = (r) => ({ title: 'بيع / تخريد', rows: r.disposed, cols: [['الأصل', (a) => a.name], ['التاريخ', (a) => a.disposed_on], ['اتباع بـ', (a) => a.disposed_value, 'money', true],
  ['الدفترية', (a) => Math.round((a.disposed_value - a.gain) * 100) / 100, 'money', true], ['ربح / خسارة', (a) => a.gain, 'money', true]] });
const assetKpis = (t) => [['الأصول الشغالة', t.count, 'qty'], ['إجمالي التكلفة', t.cost], ['مجمع الإهلاك', t.accumulated], ['القيمة الدفترية', t.bookValue],
  ['إهلاك الفترة', t.period], ['القسط الشهري دلوقتي', t.monthlyNow], ['أصول اتشرت في الفترة', t.bought], ['ربح / خسارة بيع أصول', t.gain]];
const assetDoc = (r) => ({ title: 'الأصول الثابتة والإهلاكات', kpis: assetKpis(r.totals).map(([l, v, type]) => [l, type === 'qty' ? v : fmt(v)]),
  tables: [printTable(assetsSpec(r.list)), printTable(assetMonthsSpec(r), { half: true }), ...(r.disposed.length ? [printTable(disposalsSpec(r), { half: true })] : [])] });

const yearToDate = () => ({ from: `${today().slice(0, 4)}-01-01`, to: today() });

export function Assets({ range = yearToDate() }) {
  const { run, toast, prompt } = useUi();
  const empty = { name: '', category: '', boughtOn: today(), cost: '', lifeYears: '', note: '' };
  const [r, setR] = useState(null);
  const [form, setForm] = useState(null);
  const [sell, setSell] = useState(null); // { id, name, bookValue, on, value }
  const load = () => run(async () => setR(await call('assetReport', range)));
  useEffect(() => { setR(null); load(); }, [range.from, range.to]);
  if (!r) return <Loader />;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const asset = form?.id ? r.list.find((a) => a.id === form.id) : null;
  return (
    <>
      <div className="row"><button className="primary" onClick={() => setForm(empty)}>+ أصل جديد</button></div>
      <div className="kpis small">{assetKpis(r.totals).map(([l, v, type]) => (
        <div className="kpi" key={l}><small>{l}</small><b><span dir="ltr">{type === 'qty' ? v : fmt(v)}</span>{type === 'qty' ? '' : ' ج'}</b></div>
      ))}</div>
      <SpecTable spec={assetsSpec(r.list)} onRow={(i) => { const a = r.list[i]; setForm({ id: a.id, name: a.name, category: a.category || '', boughtOn: a.bought_on, cost: String(a.cost), lifeYears: String(a.life_years), note: a.note || '' }); }} />
      <div className="two-cols">
        <SpecTable spec={assetMonthsSpec(r)} />
        <SpecTable spec={disposalsSpec(r)} />
      </div>
      {form && (
        <Modal title={form.id ? `${form.name}${asset?.gone ? ` — ${asset.status} ${asset.disposed_on}` : ''}` : 'أصل جديد'} onClose={() => setForm(null)}>
          <Field label="الأصل" value={form.name} onChange={set('name')} />
          <Field label="الفئة" value={form.category} onChange={set('category')} />
          <Field label="تاريخ الشراء" type="date" value={form.boughtOn} onChange={set('boughtOn')} />
          <Field label="التكلفة" type="number" min="0" value={form.cost} onChange={set('cost')} />
          <Field label="مدة الإهلاك (سنين — ممكن 1.5 يعني سنة ونص)" type="number" min="0" step="any" value={form.lifeYears} onChange={set('lifeYears')} />
          {Number(form.cost) > 0 && Number(form.lifeYears) > 0 && (
            <p className="muted-line">هيتخصم كل شهر <b>{fmt(Number(form.cost) / Math.max(1, Math.round(Number(form.lifeYears) * 12)))} ج</b> لمدة {Math.max(1, Math.round(Number(form.lifeYears) * 12))} شهر من شهر الشراء</p>
          )}
          <Field label="المورد / ملاحظات" value={form.note} onChange={set('note')} />
          {asset?.gone && <p className="warn-line">{asset.status} بـ {fmt(asset.disposed_value)} ج — {asset.gain >= 0 ? 'ربح' : 'خسارة'} {fmt(Math.abs(asset.gain))} ج</p>}
          <div className="row">
            <button className="primary" onClick={() => run(async () => { await call('saveAsset', form); setForm(null); toast('اتحفظ'); load(); })}>حفظ</button>
            {asset && !asset.gone && <button onClick={() => setSell({ id: asset.id, name: asset.name, bookValue: asset.bookValue, on: today(), value: '' })}>بيع / تخريد</button>}
            {asset?.gone && <button onClick={async () => { if (await prompt(`إلغاء بيع "${asset.name}"؟ الإهلاك هيرجع يتحسب`, false)) run(async () => { await call('undisposeAsset', { id: asset.id }); setForm(null); load(); }); }}>إلغاء البيع</button>}
            {form.id && <button className="danger" onClick={async () => { if (await prompt(`مسح "${form.name}"؟ إهلاكه هيتشال من كل التقارير`, false)) run(async () => { await call('deleteAsset', { id: form.id }); setForm(null); load(); }); }}>مسح الأصل</button>}
          </div>
        </Modal>
      )}
      {sell && (
        <Modal title={`بيع / تخريد: ${sell.name}`} onClose={() => setSell(null)}>
          <p className="muted-line">القيمة الدفترية دلوقتي {fmt(sell.bookValue)} ج. الإهلاك بيقف في شهر البيع، والفرق بين سعر البيع والقيمة الدفترية بيدخل الربح.</p>
          <Field label="تاريخ البيع" type="date" value={sell.on} max={today()} onChange={(e) => setSell({ ...sell, on: e.target.value })} />
          <Field label="اتباع بكام (اكتب 0 لو اتخرد من غير فلوس)" type="number" min="0" value={sell.value} onChange={(e) => setSell({ ...sell, value: e.target.value })} />
          <button className="primary big" onClick={() => run(async () => {
            if (sell.value === '') throw new Error('اكتب اتباع بكام، أو 0 لو اتخرد');
            const res = await call('disposeAsset', { id: sell.id, on: sell.on, value: sell.value });
            toast(`اتسجل — القيمة الدفترية ${fmt(res.bookValue)} ج، ${res.gain >= 0 ? 'ربح' : 'خسارة'} ${fmt(Math.abs(res.gain))} ج`);
            setSell(null); setForm(null); load();
          })}>تسجيل البيع</button>
        </Modal>
      )}
    </>
  );
}

// ===== الخدمة والضريبة =====
const taxSpec = (d) => ({ title: 'أوردرات فيها خدمة أو ضريبة', note: 'دوس على أي أوردر تفتح فاتورته', rows: d.rows, cols: [
  ['#', (r) => r.id], ['الوقت', (r) => r.at], ['النوع', (r) => (r.table_no ? `ترابيزة ${r.table_no}` : r.type)], ['الكاشير', (r) => r.by],
  ['قبل الخدمة والضريبة', (r) => r.net, 'money', true], ['الخدمة', (r) => r.service, 'money', true], ['الضريبة', (r) => r.tax, 'money', true], ['الإجمالي', (r) => r.total, 'money', true]] });
const taxDaysSpec = (d) => ({ title: 'يومياً', rows: d.days, cols: [['اليوم', (r) => r.day], ['أوردرات', (r) => r.orders, 'qty', true], ['الخدمة', (r) => r.service, 'money', true], ['الضريبة', (r) => r.tax, 'money', true]] });

function TaxService({ range }) {
  const { run } = useUi();
  const [d, setD] = useState(null);
  const [invoice, setInvoice] = useState(null);
  useEffect(() => { setD(null); run(async () => setD(await call('taxService', range))); }, [range.from, range.to]);
  if (!d) return <Loader />;
  return (
    <>
      <div className="stats">
        <div className="stat"><small>إجمالي الخدمة</small><b dir="ltr">{fmt(d.service)}</b></div>
        <div className="stat"><small>إجمالي الضريبة</small><b dir="ltr">{fmt(d.tax)}</b></div>
        <div className="stat"><small>الاتنين</small><b dir="ltr">{fmt(d.service + d.tax)}</b></div>
      </div>
      <SpecTable spec={taxDaysSpec(d)} />
      <SpecTable spec={taxSpec(d)} onRow={(i) => setInvoice(d.rows[i].id)} />
      {invoice && <InvoiceView id={invoice} onClose={() => setInvoice(null)} />}
    </>
  );
}

// كل قسم: شكله على الشاشة + اللي بيتطبع
const one = (spec) => ({ title: spec.title, tables: [printTable(spec)] });
const SECTIONS = {
  'الملخص': { view: Summary, doc: summaryDoc },
  'أكتر الأيام مبيعًا': { view: BestDays, doc: ({ books }) => ({ title: 'أكتر الأيام مبيعًا', tables: [
    printTable(weekdaySpec(books), { bars: weekdaySpec(books).rows.map((r) => r.average) }), printTable(bestSpec(books), { bars: bestSpec(books).rows.map((r) => r.net) })] }) },
  'الشجرة المحاسبية': { view: ({ range }) => <AccountTree range={range} />, doc: async ({ range }) => treeDoc(await call('accountTree', range)) },
  'الخدمة والضريبة': { view: ({ range }) => <TaxService range={range} />, doc: async ({ range }) => { const d = await call('taxService', range); return { title: 'الخدمة والضريبة', kpis: [['إجمالي الخدمة', show(d.service, 'money')], ['إجمالي الضريبة', show(d.tax, 'money')]], tables: [printTable(taxDaysSpec(d)), printTable(taxSpec(d))] }; } },
  'التقفيل اليومي': { view: Daily, doc: ({ books }) => one(dailySpec(books, false)) },
  'التقفيل الشهري': { view: ({ books }) => <SpecTable spec={monthlySpec(books)} />, doc: ({ books }) => one(monthlySpec(books)) },
  'تحليل الصرف': { view: Spend, doc: ({ books }) => one(spendSpec(books)) },
  'المبيعات': { view: ({ books }) => <SpecTable spec={salesSpec(books)} />, doc: ({ books }) => one(salesSpec(books)) },
  'المنتجات': { view: Products, doc: ({ books }) => one(productsSpec(books)) },
  'الخامات': { view: ({ books }) => <SpecTable spec={stockSpec(books)} />, doc: ({ books }) => one(stockSpec(books)) },
  'الأصول': { view: ({ range }) => <Assets range={range} />, doc: async ({ range }) => assetDoc(await call('assetReport', range)) },
  'سجل العمليات': { view: ({ range }) => <AuditLog range={range} />, doc: ({ range }) => auditDoc(range) },
};

export const SUBS = Object.keys(SECTIONS);

// في الإنجليزي التقرير المطبوع بيتترجم هو كمان
const localize = (doc) => {
  if (lang !== 'en') return { ...doc, dir: 'rtl' };
  const t = (v) => (typeof v === 'string' ? tr(v) : v);
  return {
    ...doc, dir: 'ltr', title: t(doc.title), range: t(doc.range),
    kpis: doc.kpis?.map(([l, v]) => [t(l), v]),
    tables: doc.tables.map((x) => ({ ...x, title: t(x.title), headers: x.headers.map(t), rows: x.rows.map((r) => r.map(t)), totals: x.totals?.map(t) })),
  };
};

export default function Reports({ sub }) {
  const { run, toast } = useUi();
  const [range, setRange] = useState(PRESETS[3][1]);
  const section = SECTIONS[sub] ? sub : SUBS[0];
  const [state, setState] = useState(null);
  useEffect(() => {
    setState(null);
    run(async () => {
      const [data, books] = await Promise.all([call('report', range), call('books', range)]);
      setState({ data, books });
    });
  }, [range.from, range.to]);

  const print = (paper) => run(async () => {
    const doc = await SECTIONS[section].doc({ ...state, range });
    await call('printReport', { paper, doc: localize({ ...doc, title: section === 'الملخص' ? doc.title : `تقرير ${doc.title}`, range: `من ${range.from} لـ ${range.to}` }) });
  });
  const View = SECTIONS[section].view;

  return (
    <div className="page reports">
      <div className="toolbar card">
        <div className="chips">
          {PRESETS.map(([label, make]) => {
            const r = make();
            return <button key={label} className={r.from === range.from && r.to === range.to ? 'on' : ''} onClick={() => setRange(r)}>{label}</button>;
          })}
        </div>
        <div className="row">
          <label className="date"><span>من</span><input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
          <label className="date"><span>لـ</span><input type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
          <span className="grow" />
          <button disabled={!state} onClick={() => print('a4')}>🖨️ طباعة A4</button>
          <button disabled={!state} onClick={() => print('slip')}>🧾 طباعة ريسيت</button>
          <button className="primary" onClick={() => run(async () => { if (await call('exportReport', range)) toast('اتحفظ'); })}>تصدير Excel</button>
          <button className="primary" onClick={() => run(async () => { const f = await call('exportSales', range); if (f) toast(`اتحفظ شيت المبيعات: ${f}`); })}>📊 شيت المبيعات بالصور</button>
        </div>
      </div>
      {state ? <View data={state.data} books={state.books} range={range} /> : <Loader />}
    </div>
  );
}
