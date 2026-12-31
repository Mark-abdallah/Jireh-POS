// ترتيب المنيو: الأقسام والمنتجات جوه كل قسم، وقسم جديد بمنتجاته
import { useEffect, useState } from 'react';
import { Field, Modal, call, matches, simple, useUi } from './ui';

const move = (list, from, to) => { const next = [...list]; next.splice(to, 0, ...next.splice(from, 1)); return next; };

function Sortable({ items, current, onPick, onMove, label }) {
  const [drag, setDrag] = useState(null);
  return (
    <ol className="sort-list" aria-label={label}>
      {items.map((it, i) => (
        <li key={it.key} className={`${it.key === current ? 'on' : ''}${drag === i ? ' dragging' : ''}`} draggable
          onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setDrag(i); }} onDragEnd={() => setDrag(null)}
          onDragOver={(e) => { if (drag === null) return; e.preventDefault(); if (drag !== i) { onMove(drag, i); setDrag(i); } }} onDrop={(e) => e.preventDefault()}>
          <span className="grip" aria-hidden="true">⠿</span><small className="sort-no">{i + 1}</small>
          {onPick ? <button type="button" className="sort-name" aria-pressed={it.key === current} onClick={() => onPick(it.key)}><span>{it.name}</span>{it.tag && <small> {it.tag}</small>}</button> : <span className="sort-name"><span>{it.name}</span>{it.tag && <small> {it.tag}</small>}</span>}
          <button type="button" title="لفوق" aria-label={`${simple(it.name)} لفوق`} disabled={!i} onClick={() => onMove(i, i - 1)}>▲</button>
          <button type="button" title="لتحت" aria-label={`${simple(it.name)} لتحت`} disabled={i === items.length - 1} onClick={() => onMove(i, i + 1)}>▼</button>
        </li>
      ))}
    </ol>
  );
}

const BLANK = { name: '', nameEn: '', price: '' };

export function SectionForm({ section, products, onClose, onDone, before }) {
  const { run, toast } = useUi();
  const [name, setName] = useState(simple(section?.name));
  const [nameEn, setNameEn] = useState(section?.nameEn || '');
  const [picked, setPicked] = useState(new Set());
  const [items, setItems] = useState(section ? [] : [BLANK]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const others = products.filter((p) => p.category !== section?.name && !p.size_of);
  const rows = others.filter((p) => (search ? matches(`${p.name} ${p.name_en || ''} ${p.category}`, search) : picked.has(p.id)));
  const flip = (id) => setPicked((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  const edit = (i, key) => (e) => setItems(items.map((x, j) => (j === i ? { ...x, [key]: e.target.value } : x)));
  return (
    <Modal title={section ? 'تعديل القسم' : 'قسم جديد'} wide onClose={onClose}>
      <div className="new-recipe">
        <Field label="اسم القسم" value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="اسم القسم بالإنجليزي" dir="ltr" value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
      </div>
      <h3>منتجات جديدة في القسم</h3>
      {items.map((p, i) => (
        <div className="row item-row" key={i}>
          <input placeholder="اسم المنتج" value={p.name} onChange={edit(i, 'name')} />
          <input placeholder="الاسم بالإنجليزي" dir="ltr" value={p.nameEn} onChange={edit(i, 'nameEn')} />
          <input type="number" min="0" step="any" placeholder="السعر" value={p.price} onChange={edit(i, 'price')} />
          <button type="button" className="danger" onClick={() => setItems(items.filter((_, j) => j !== i))}>شيل</button>
        </div>
      ))}
      <button type="button" onClick={() => setItems([...items, BLANK])}>+ منتج</button>
      <h3>انقل له منتجات موجودة</h3>
      <input type="search" placeholder="بحث باسم المنتج أو القسم" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="bulk-list">
        <div>
          {rows.map((p) => <label className="check" key={p.id}><input type="checkbox" checked={picked.has(p.id)} onChange={() => flip(p.id)} /> <span>{p.name}</span> <small className="tag">{p.category}</small></label>)}
        </div>
        {!rows.length && <p className="muted-line">{search ? 'مفيش منتج بالاسم ده' : 'ابحث واختار المنتجات اللي هتتنقل للقسم ده'}</p>}
      </div>
      <button className="primary" disabled={busy || !name.trim()} onClick={() => run(async () => {
        setBusy(true);
        try {
          await before?.();
          const r = await call('saveSection', { was: section?.name, name, nameEn, productIds: [...picked], items: items.filter((p) => p.name.trim()) });
          toast('القسم اتحفظ');
          onDone(r.name);
        } finally { setBusy(false); }
      })}>حفظ</button>
    </Modal>
  );
}

export default function MenuOrder({ onClose }) {
  const { run, toast, prompt } = useUi();
  const [data, setData] = useState(null);
  const [current, setCurrent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [form, setForm] = useState(null); // 'new' أو القسم
  const load = (pick) => run(async () => {
    const d = await call('menuLayout');
    setData(d);
    setDirty(false);
    setCurrent((old) => [pick, old].find((n) => d.sections.some((s) => s.name === n)) ?? d.sections[0]?.name ?? '');
  });
  useEffect(() => { load(); }, []);
  if (!data) return null;
  const mine = data.products.filter((p) => p.category === current && !p.size_of); // الأحجام بتمشي مع منتجها
  const section = data.sections.find((s) => s.name === current);
  const change = (next) => { setData({ ...data, ...next }); setDirty(true); };
  const moveProduct = (from, to) => { const next = move(mine, from, to); let i = 0; change({ products: data.products.map((p) => (p.category === current && !p.size_of ? next[i++] : p)) }); };
  // ترتيب المنتجات بيتحفظ قسم قسم زي ما الأقسام مترتبة
  const store = () => call('saveMenuOrder', { sections: data.sections.map((s) => s.name), products: data.sections.flatMap((s) => data.products.filter((p) => p.category === s.name).map((p) => p.id)) });
  const save = () => run(async () => { await store(); setDirty(false); toast('الترتيب اتحفظ'); });
  return (
    <div className="card">
      <div className="row">
        <button className="primary" disabled={!dirty} onClick={save}>حفظ الترتيب</button>
        <button onClick={() => setForm('new')}>+ قسم جديد</button>
        <button onClick={async () => { if (!dirty || await prompt('الترتيب لسه متحفظش — تخرج من غير حفظ؟', false)) onClose(); }}>رجوع للمنتجات</button>
        {dirty && <span className="warn-line">الترتيب لسه متحفظش</span>}
      </div>
      <p className="muted-line">اسحب السطر بالماوس أو استخدم الأسهم. نفس الترتيب بيظهر في شاشة البيع ومنيو الزبون.</p>
      <div className="menu-order">
        <div>
          <h3>الأقسام</h3>
          <Sortable label="الأقسام" current={current} onPick={setCurrent} onMove={(a, b) => change({ sections: move(data.sections, a, b) })}
            items={data.sections.map((s) => ({ key: s.name, name: s.name, tag: s.count || 'فاضي' }))} />
        </div>
        {section && (
          <div>
            <div className="row"><h3>{current}</h3>
              <button onClick={() => setForm(section)}>تعديل القسم وإضافة منتجات</button>
              {!section.count && <button className="danger" onClick={async () => { if (await prompt(`مسح قسم ${current}؟`, false)) run(async () => { if (dirty) await store(); await call('deleteSection', { name: current }); load(); }); }}>مسح القسم</button>}
            </div>
            <Sortable label="المنتجات" onMove={moveProduct} items={mine.map((p) => ({ key: p.id, name: p.size_title || p.name, tag: p.active ? '' : p.addon ? 'من الإضافات' : 'مخفي' }))} />
            {!mine.length && <p className="empty">القسم فاضي، ومش هيظهر في البيع غير لما تضيف فيه منتج</p>}
          </div>
        )}
      </div>
      {form && <SectionForm section={form === 'new' ? null : form} products={data.products} before={dirty ? store : null} onClose={() => setForm(null)} onDone={(name) => { setForm(null); load(name); }} />}
    </div>
  );
}
