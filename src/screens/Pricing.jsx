import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { Sections, pick, useSection } from '../Sections';
import { Field, call, fmt, useUi, matches } from '../ui';

const STATUS_CLASS = { 'بالسالب': 'rejected', 'أقل من النسبة': 'pending', 'من غير وصفة': '', 'تمام': 'approved' };

const EMPTY = { percent: '', reason: '', active: false, from: '', to: '' };
const when = (t) => t.replace('T', ' ');

// رفع الأسعار بنسبة (للقسم المختار أو المنيو كله) + ملخص تكلفة ومكسب كل مشروب
export default function Pricing() {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [min, setMin] = useState('');
  const [search, setSearch] = useState('');
  const [only, setOnly] = useState(false);
  const [prices, setPrices] = useState({});
  // القسم بيتختار من كل المنتجات: اللي ليها سعر واللي لسه من غير سعر
  const all = data ? [...data.rows, ...data.unpriced.filter((u) => !data.rows.some((r) => r.id === u.id))] : [];
  const { section, inSection } = useSection(all);
  const load = () => run(async () => {
    const d = await call('pricingData');
    setData(d);
    setMin(String(d.min));
  });
  useEffect(() => { load(); }, []);
  // الخانات بتاعة القسم المختار، وبتتملى من جديد لما القسم أو الرفع نفسه يتغير
  const rises = data?.rises || [];
  const saved = rises.find((r) => r.category === section);
  useEffect(() => { setForm(saved || EMPTY); }, [section, JSON.stringify(saved)]);
  if (!data) return <Loader />;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const save = () => run(async () => {
    await call('saveRise', { ...form, category: section, active: true });
    toast('الرفع شغال');
    load();
  });
  const stop = (r) => run(async () => { await call('saveRise', { ...r, active: false }); toast('رجعت الأسعار الأصلية'); load(); });
  const running = rises.filter((r) => r.active);
  const whole = section && !saved?.live && rises.find((r) => !r.category && r.live);
  const rows = data.rows.filter((r) => (search ? matches(`${r.name} ${r.nameEn || ''}`, search) : inSection(r)) && (!only || ['بالسالب', 'أقل من النسبة'].includes(r.status)));
  const unpriced = data.unpriced.filter(inSection);
  const bad = data.rows.filter((r) => inSection(r) && ['بالسالب', 'أقل من النسبة'].includes(r.status)).length;

  return (
    <div className="page">
      <div className="card">
        <h2>القسم اللي بتشتغل عليه</h2>
        <Sections list={all} section={section} />
      </div>

      <div className="card">
        <h2>{section ? `تسعير جديد بنسبة — قسم ${section}` : 'تسعير جديد بنسبة — المنيو كله'}</h2>
        <p className={saved?.live || whole ? 'warn-line' : 'muted-line'}>
          {saved?.live
            ? `التسعير الجديد شغال دلوقتي: +${saved.percent}%${saved.since ? ` من ${saved.since}` : ''}${saved.reason ? ` — ${saved.reason}` : ''}${saved.to ? ` لحد ${when(saved.to)}` : ''}`
            : whole ? `القسم ده ماشي على رفع المنيو كله: +${whole.percent}%. لو فعّلت نسبة للقسم، هتمشي عليه لوحدها بدلها`
              : saved?.active ? 'الرفع متفعل بس لسه مجاش وقته (أو خلص وقته) — الأسعار الأصلية شغالة' : 'مفيش رفع شغال — الأسعار الأصلية'}
        </p>
        <div className="new-recipe">
          <Field label="نسبة الرفع %" type="number" min="1" max="300" value={form.percent} onChange={set('percent')} />
          <Field label="السبب (اختياري)" value={form.reason} onChange={set('reason')} />
          <Field label="من (اختياري)" type="datetime-local" value={form.from} onChange={set('from')} />
          <Field label="لحد (اختياري)" type="datetime-local" value={form.to} onChange={set('to')} />
        </div>
        <div className="row">
          <button className="primary" onClick={save}>{saved?.active ? 'حفظ وتفعيل' : section ? `تفعيل الرفع على ${section}` : 'تفعيل الرفع على المنيو كله'}</button>
          {saved?.active && <button className="danger" onClick={() => stop(saved)}>إيقاف ورجوع الأسعار الأصلية</button>}
        </div>
        <small>السعر الأصلي للمنتج مبيتغيرش أبداً — التسعير بيتحسب فوقه وبيتشال لما توقفه، والعاملين والزبون بيشوفوا "أحدث تسعير بتاريخ…" بس. الأوردرات المفتوحة بتفضل بسعرها اللي اتضافت بيه. الأسعار بتتقرب لأقرب جنيه.</small>
        {!!running.length && (
          <table>
            <thead><tr><th>الرفع على</th><th>النسبة</th><th>من</th><th>لحد</th><th>السبب</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {running.map((r) => (
                <tr key={r.category}><td>{r.category || 'المنيو كله'}</td><td>+{r.percent}%</td><td>{when(r.from || r.since || '')}</td><td>{r.to ? when(r.to) : 'لحد ما أوقفه'}</td><td>{r.reason}</td>
                  <td><span className={`status ${r.live ? 'approved' : 'pending'}`}>{r.live ? 'شغال' : 'مش في وقته'}</span></td>
                  <td><button onClick={() => pick(r.category)}>تعديل</button> <button className="danger" onClick={() => stop(r)}>إيقاف</button></td></tr>
              ))}
            </tbody>
          </table>
        )}
        {!!data.history.length && (
          <table>
            <tbody>{data.history.slice(0, 6).map((h, i) => <tr key={i}><td>{h.at}</td><td>{h.user}</td><td>{h.action}</td><td>{h.details}</td></tr>)}</tbody>
          </table>
        )}
      </div>

      {!!unpriced.length && (
        <div className="card">
          <h2>منتجات من غير سعر ({unpriced.length})</h2>
          <p className="muted-line">دي مخفية عن منيو الزبون على الموبايل، وبتظهر للكاشير والمحاسب علشان تتسعّر.</p>
          <table>
            <tbody>
              {unpriced.map((p) => (
                <tr key={p.id}><td>{p.name}{p.nameEn && <small dir="ltr" data-keep="1"> {p.nameEn}</small>}</td><td>{p.category}</td>
                  <td><input type="number" min="0" step="any" placeholder="السعر" value={prices[p.id] ?? ''} onChange={(e) => setPrices({ ...prices, [p.id]: e.target.value })} /></td>
                  <td><button className="primary" disabled={!(Number(prices[p.id]) > 0)} onClick={() => run(async () => { await call('setProductPrice', { id: p.id, price: prices[p.id] }); toast('اتسعّر'); load(); })}>سعّر</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <h2>تكلفة ومكسب كل مشروب</h2>
        <div className="row">
          <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="field"><span>نبّهني لو المكسب أقل من (%)</span>
            <input type="number" min="0" max="99" value={min} onChange={(e) => setMin(e.target.value)} />
          </label>
          <button onClick={() => run(async () => { await call('saveMinMargin', { value: min }); toast('اتحفظت'); load(); })}>حفظ النسبة</button>
          <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> اللي فيهم مشكلة بس ({bad})</label>
        </div>
        <table>
          <thead><tr><th>المشروب</th><th>القسم</th><th>بيتباع بـ</th><th>تكلفته عليا</th><th>المكسب</th><th>نسبة المكسب</th><th>الحالة</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}{r.nameEn && <small dir="ltr" data-keep="1"> {r.nameEn}</small>}</td><td>{r.category}</td>
                <td>{fmt(r.price)} ج{r.price !== r.basePrice && <small> (الأصلي {fmt(r.basePrice)})</small>}</td>
                <td>{r.lines ? `${fmt(r.cost)} ج` : '—'}</td>
                <td style={r.profit < 0 ? { color: '#b42318', fontWeight: 700 } : null}>{r.lines ? `${fmt(r.profit)} ج` : '—'}</td>
                <td>{r.lines ? `${r.margin}%` : '—'}</td>
                <td><span className={`status ${STATUS_CLASS[r.status]}`}>{r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        <small>التكلفة من الوصفة وأسعار الخامات الحالية. لو خامة سعرها اتغير، التكلفة هنا بتتغير على طول والتنبيه بيظهر في الجرس.</small>
      </div>
    </div>
  );
}
