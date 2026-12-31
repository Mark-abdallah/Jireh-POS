// أحجام المنتج: كل حجم بسعره ووصفته وكوبايته، والعميل بيشوفهم في كارت واحد
import { useEffect, useState } from 'react';
import { Field, Modal, call, matches, simple, useUi } from './ui';

// الأحجام الشائعة بأساميها الإنجليزي ونسبة مكوناتها من الأساسي
const PRESETS = [
  ['صغير ووسط وكبير', [['صغير', 'Small', 75], ['وسط', 'Medium', 100], ['كبير', 'Large', 150]], 1],
  ['وسط وكبير', [['وسط', 'Medium', 100], ['كبير', 'Large', 150]], 0],
  ['سنجل ودبل', [['سنجل', 'Single', 100], ['دبل', 'Double', 200]], 0],
];

export default function SizesModal({ id, onClose, onDone }) {
  const { run, toast, prompt } = useUi();
  const [data, setData] = useState(null);
  const [rows, setRows] = useState([]);
  const [title, setTitle] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    run(async () => {
      const d = await call('productSizes', { id });
      setData(d);
      setTitle(simple(d.title));
      setTitleEn(d.titleEn);
      setRows(d.rows.length ? d.rows : [{ id: d.id, name: d.name, size: '', sizeEn: '', price: d.price, cup: d.cup, active: true }]);
    });
  }, [id]);
  if (!data) return null;
  const had = data.rows.length > 0;
  const base = rows.find((r) => r.id === data.id);
  const edit = (i, part) => setRows(rows.map((r, j) => (j === i ? { ...r, ...part } : r)));
  const move = (i, to) => { const next = [...rows]; next.splice(to, 0, ...next.splice(i, 1)); setRows(next); };
  const preset = ([, list, at]) => setRows(list.map(([size, sizeEn, percent], i) => (i === at ? { ...base, size, sizeEn } : { size, sizeEn, percent, price: '', cup: data.cup, active: true })));
  const save = (list) => run(async () => {
    setBusy(true);
    try {
      await call('saveSizes', { id: data.id, title, titleEn, rows: list.map((r) => ({ id: r.id, from: r.from, size: r.size, sizeEn: r.sizeEn, price: r.price, cup: r.cup, active: r.active, ...(!r.id && !r.from && { factor: (Number(r.percent) || 0) / 100 }) })) });
      toast(list.length ? 'الأحجام اتحفظت' : 'كل حجم رجع منتج لوحده');
      onDone();
    } finally { setBusy(false); }
  });
  const found = search ? data.others.filter((p) => !rows.some((r) => r.from === p.id) && matches(`${p.name} ${p.nameEn || ''} ${p.category}`, search)).slice(0, 12) : [];
  return (
    <Modal title={`أحجام ${data.name}`} wide onClose={onClose}>
      <p className="muted-line">كل حجم ليه سعره ووصفته وكوبايته. الكاشير والعميل بيشوفوا كارت واحد ويختاروا الحجم منه.</p>
      {rows.length < 2 && <div className="chips"><b>ابدأ بـ</b>{PRESETS.map((p) => <button type="button" key={p[0]} onClick={() => preset(p)}>{p[0]}</button>)}</div>}
      {rows.length > 1 && (
        <div className="new-recipe">
          <Field label="اسم المنتج في المنيو" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Field label="الاسم بالإنجليزي" dir="ltr" value={titleEn} onChange={(e) => setTitleEn(e.target.value)} />
        </div>
      )}
      {rows.map((r, i) => (
        <div className="size-card" key={r.id || r.from || `n${i}`}>
          <div className="row">
            <b>{r.id === data.id ? 'الأساسي' : r.from ? r.name : r.id ? `حجم ${i + 1}` : 'حجم جديد'}</b>
            {r.id && r.id !== data.id && <small>{r.name}</small>}
            <span className="grow" />
            <button type="button" aria-label="لفوق" disabled={!i} onClick={() => move(i, i - 1)}>▲</button>
            <button type="button" aria-label="لتحت" disabled={i === rows.length - 1} onClick={() => move(i, i + 1)}>▼</button>
            {r.id !== data.id && <button type="button" className="danger" onClick={() => setRows(rows.filter((_, j) => j !== i))}>شيل</button>}
          </div>
          <div className="size-fields">
            <Field label="اسم الحجم" placeholder="صغير، وسط، دبل…" maxLength="30" value={simple(r.size)} onChange={(e) => edit(i, { size: e.target.value })} />
            <Field label="بالإنجليزي" dir="ltr" maxLength="30" value={r.sizeEn} onChange={(e) => edit(i, { sizeEn: e.target.value })} />
            <Field label="السعر" type="number" min="0" step="any" value={r.price} onChange={(e) => edit(i, { price: e.target.value })} />
            <label className="field"><span>الكوباية</span>
              <select value={r.cup || ''} onChange={(e) => edit(i, { cup: e.target.value ? Number(e.target.value) : 0 })}>
                <option value="">من غير كوباية</option>
                {data.cups.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            {!r.id && !r.from && <Field label="كمية المكونات % من الأساسي" type="number" min="10" max="1000" step="any" value={r.percent} onChange={(e) => edit(i, { percent: e.target.value })} />}
          </div>
          {r.id && rows.length > 1 && <label className="check inline"><input type="checkbox" checked={r.active} onChange={(e) => edit(i, { active: e.target.checked })} /> متاح للبيع</label>}
        </div>
      ))}
      {rows.length > 1 && rows.some((r) => !r.id && !r.from) && <p className="muted-line">وصفة الحجم الجديد بتتعمل من وصفة الأساسي بالنسبة اللي كتبتها، وبعدها عدّلها براحتك من الوصفات.</p>}
      <div className="row">
        <button type="button" disabled={rows.length >= 8} onClick={() => setRows([...rows, { size: '', sizeEn: '', percent: 150, price: '', cup: data.cup, active: true }])}>+ حجم جديد</button>
        <input type="search" placeholder="أو ابحث عن منتج موجود يبقى حجم" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {search && (
        <div className="bulk-list"><div>
          {found.map((p) => <button type="button" key={p.id} disabled={rows.length >= 8} onClick={() => { setRows([...rows, { from: p.id, name: p.name, size: '', sizeEn: '', price: p.price, cup: p.cup, active: true }]); setSearch(''); }}>{p.name} <small>{p.category}</small></button>)}
          {!found.length && <p className="muted-line">مفيش منتج بالاسم ده ينفع يبقى حجم</p>}
        </div></div>
      )}
      <div className="row">
        <button type="button" className="primary" disabled={busy || rows.length < 2 || rows.some((r) => !String(r.size).trim() || !(Number(r.price) > 0))} onClick={() => save(rows)}>حفظ الأحجام</button>
        {had && <button type="button" className="danger" disabled={busy} onClick={async () => { if (await prompt(`شيل أحجام ${data.name}؟ كل حجم هيرجع منتج لوحده بسعره ووصفته`, false)) save([]); }}>شيل كل الأحجام</button>}
      </div>
    </Modal>
  );
}
