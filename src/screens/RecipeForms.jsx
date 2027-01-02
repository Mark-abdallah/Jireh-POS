// فورم الوصفات: نزّلها، املاها، ابعتها. واللي معاه صلاحية الوصفات بيراجع ويوافق
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { Modal, call, fmt, fmtQty, useUi } from '../ui';

const STATUS = { pending: 'مستني موافقة', approved: 'نزلت في المنيو', rejected: 'اترفضت' };
const Items = ({ items }) => <ul>{items.map((i, n) => <li key={n}>{`${i.name}: ${fmtQty(i.qty)} ${i.unit}`}</li>)}</ul>;

function Waiting({ f, categories, reload }) {
  const { run, toast, prompt } = useUi();
  const [price, setPrice] = useState(f.price ?? '');
  const [category, setCategory] = useState(f.category);
  const [busy, setBusy] = useState(false);
  const decide = (ok) => run(async () => {
    const reason = ok ? '' : await prompt(`سبب رفض ${f.name} (بيظهر للي بعتها)`);
    if (!ok && !reason) return;
    setBusy(true);
    try { await call('decideRecipeForm', { id: f.id, ok, price, category, reason }); toast(ok ? `${f.name} نزلت في قسم ${category}` : 'اترفضت'); window.dispatchEvent(new Event('alerts-now')); } finally { setBusy(false); reload(); }
  });
  return (
    <div className="card">
      <h3>{f.name}</h3>
      <p className="muted-line"><span dir="ltr" data-keep="1">{f.nameEn}</span> — {`بعتها ${f.by} يوم ${f.at.slice(0, 16)}`}</p>
      <Items items={f.items} />
      <label className="field"><span>القسم</span>
        <select value={category} onChange={(e) => setCategory(e.target.value)}>{[...new Set([f.category, ...categories])].map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <label className="field"><span>سعر البيع</span><input type="number" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
      <div className="row"><button className="primary" disabled={busy || price === ''} onClick={() => decide(true)}>موافقة</button><button className="danger" disabled={busy} onClick={() => decide(false)}>رفض</button></div>
    </div>
  );
}

export default function RecipeForms() {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [categories, setCategories] = useState([]);
  const [file, setFile] = useState(null); // { recipes, check }
  const [busy, setBusy] = useState(false);
  const load = () => run(async () => { const d = await call('recipeForms'); if (d.waiting) setCategories((await call('recipeForm')).categories); setData(d); });
  useEffect(() => { load(); }, []);
  if (!data) return <Loader />;
  const pick = () => run(async () => {
    const recipes = await call('readRecipeForm');
    if (recipes) setFile({ recipes, check: await call('checkRecipeForm', { recipes }) });
  });
  const send = () => run(async () => {
    setBusy(true);
    try { const r = await call('sendRecipeForm', { recipes: file.recipes }); setFile(null); toast(`اتبعتت ${r.sent} وصفة ومستنية الموافقة`); load(); } finally { setBusy(false); }
  });
  const c = file?.check;
  return (
    <div className="page">
      <div className="card">
        <h2>فورم وصفة جديدة</h2>
        <ol>
          <li>نزّل الفورم. فيها قايمة بآخر الخامات المتاحة في البرنامج.</li>
          <li>اكتب اسم الوصفة والقسم، واختار الخامات واكتب كمياتها، واحفظ الملف.</li>
          <li>ابعتها من هنا. بتنزل في المنيو بعد الموافقة عليها.</li>
        </ol>
        <div className="row">
          <button className="primary" onClick={() => run(async () => { const f = await call('downloadRecipeForm'); if (f) toast(`اتحفظ: ${f}`); })}>نزّل الفورم</button>
          <button onClick={pick}>ابعت الفورم</button>
        </div>
      </div>
      {data.waiting?.length > 0 && <><h2>{`مستنية موافقتك (${data.waiting.length})`}</h2><div className="grid">{data.waiting.map((f) => <Waiting key={f.id} f={f} categories={categories} reload={load} />)}</div></>}
      {data.mine.length > 0 && (
        <div className="card">
          <h2>اللي بعتّه</h2>
          <table>
            <thead><tr><th>الوصفة</th><th>القسم</th><th>اتبعتت</th><th>الحالة</th></tr></thead>
            <tbody>{data.mine.map((f) => <tr key={f.id}><td>{f.name}</td><td>{f.category}</td><td>{f.at.slice(0, 16)}</td><td><span className={`status ${f.status}`}>{STATUS[f.status]}</span>{f.reason && <small> {`${f.decidedBy}: ${f.reason}`}</small>}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {c && (
        <Modal title="راجع الفورم قبل ما تبعتها" wide onClose={() => setFile(null)}>
          <div className="recipe-check">
            {c.problems.length > 0 && (
              <>
                <h3 className="warn">صلّح دول في الملف وابعته تاني</h3>
                <table>
                  <thead><tr><th>السطر</th><th>المنتج</th><th>المشكلة</th></tr></thead>
                  <tbody>{c.problems.map((p, i) => <tr key={i}><td>{p.row}</td><td>{p.name}</td><td>{p.why}</td></tr>)}</tbody>
                </table>
              </>
            )}
            {c.added.map((a) => <div key={a.name}><h3>{a.name}</h3><p className="muted-line">{a.category}{a.price !== null && ` — ${fmt(a.price)} ج`}</p><Items items={a.items} /></div>)}
          </div>
          <div className="row"><button className="primary" disabled={busy || c.problems.length > 0 || !c.added.length} onClick={send}>ابعت للموافقة</button><button onClick={() => setFile(null)}>رجوع</button></div>
        </Modal>
      )}
    </div>
  );
}
