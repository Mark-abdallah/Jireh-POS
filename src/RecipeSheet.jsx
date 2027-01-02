// تصدير الوصفات لإكسيل، واستيرادها بعد مراجعة اللي هيتغير
import { useState } from 'react';
import { Modal, call, fmt, useUi } from './ui';

export default function RecipeSheet({ onDone }) {
  const { run, toast } = useUi();
  const [file, setFile] = useState(null); // { recipes, check }
  const [busy, setBusy] = useState(false);
  const work = (fn) => run(async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } });
  // الزرار مبيتقفلش واختيار الملف مفتوح: متصفحات قديمة مبتبلّغش لو الاختيار اتلغى
  const pick = () => run(async () => {
    const recipes = await call('readRecipes');
    if (recipes) work(async () => setFile({ recipes, check: await call('checkRecipes', { recipes }) }));
  });
  const save = () => work(async () => {
    const r = await call('importRecipes', { recipes: file.recipes });
    setFile(null);
    toast(`اتحفظ: ${r.added} وصفة جديدة، و${r.changed} وصفة اتعدلت`);
    onDone();
  });
  const c = file?.check;
  const count = c ? c.added.length + c.changed.length : 0;
  return (
    <>
      <button type="button" disabled={busy} onClick={() => work(async () => { const f = await call('exportRecipes', { form: true }); if (f) toast(`اتحفظ: ${f}`); })}>فورم وصفة جديدة</button>
      <button type="button" disabled={busy} onClick={() => work(async () => { const f = await call('exportRecipes'); if (f) toast(`اتحفظ: ${f}`); })}>تصدير إكسيل</button>
      <button type="button" disabled={busy} onClick={pick}>استيراد إكسيل</button>
      {c && (
        <Modal title="استيراد الوصفات — راجع قبل الحفظ" wide onClose={() => setFile(null)}>
          <div className="recipe-check">
            <p><b>{`${c.added.length} وصفة جديدة، ${c.changed.length} هتتعدل، ${c.same} زي ما هي`}</b></p>
            {c.problems.length > 0 && (
              <>
                <h3 className="warn">فيها مشكلة ومش هتتسجل</h3>
                <table>
                  <thead><tr><th>السطر</th><th>المنتج</th><th>المشكلة</th></tr></thead>
                  <tbody>{c.problems.map((p, i) => <tr key={i}><td>{p.row}</td><td>{p.name}</td><td>{p.why}</td></tr>)}</tbody>
                </table>
              </>
            )}
            {c.added.length > 0 && (
              <>
                <h3>وصفات جديدة</h3>
                <table>
                  <thead><tr><th>المنتج</th><th>القسم</th><th>السعر</th><th>المكونات</th></tr></thead>
                  <tbody>{c.added.map((a) => <tr key={a.name}><td>{a.name}</td><td>{a.category}</td><td>{fmt(a.price)}</td><td>{a.count}</td></tr>)}</tbody>
                </table>
              </>
            )}
            {c.changed.length > 0 && (
              <>
                <h3>وصفات هتتعدل</h3>
                <table>
                  <thead><tr><th>المنتج</th><th>خامات تتضاف</th><th>خامات تتشال</th><th>كميات تتغير</th></tr></thead>
                  <tbody>{c.changed.map((x) => <tr key={x.id}><td>{x.name}</td><td>{x.plus || '—'}</td><td className={x.minus ? 'warn' : ''}>{x.minus || '—'}</td><td>{x.qty || '—'}</td></tr>)}</tbody>
                </table>
              </>
            )}
          </div>
          <div className="row"><button type="button" className="primary" disabled={busy || !count} onClick={save}>{count ? `احفظ ${count} وصفة` : 'مفيش حاجة تتحفظ'}</button><button type="button" onClick={() => setFile(null)}>رجوع</button></div>
        </Modal>
      )}
    </>
  );
}
