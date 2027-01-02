// فاتورة مشتريات بأكتر من صنف: كل خامة بوحدتها زي ما متكودة، ومراجعة الإجمالي، والدفع كاش أو إلكتروني أو آجل أو جزء وجزء
import { Loader } from '../Logo';
import { Fragment, useEffect, useState } from 'react';
import { DueDate, Field, ProofPhoto, ProofView, call, can, fmt, useUi, PayProof } from '../ui';

const LINE = { ingredientId: '', item: '', unit: '', qty: '', total: '' };
const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

export default function Purchases() {
  const { run, toast, prompt, user } = useUi();
  const reviewer = can(user, 'expenses');
  const [discount, setDiscount] = useState('');
  const [photo, setPhoto] = useState('');
  const [data, setData] = useState(null);
  const [supplierId, setSupplierId] = useState('');
  const [storeName, setStoreName] = useState('');
  const [lines, setLines] = useState([{ ...LINE }]);
  const [step, setStep] = useState('items'); // items → review
  const [paper, setPaper] = useState('');
  const [amounts, setAmounts] = useState({});
  const [proofs, setProofs] = useState({}); // صورة كل تحويل
  const [asked, setAsked] = useState({});
  const [dueOn, setDueOn] = useState('');
  const [fromDrawer, setFromDrawer] = useState(true);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(null);
  const load = () => run(async () => setData(await call('purchaseLists')));
  useEffect(() => {
    load();
    // جاي من «طلبات الموردين»: الأصناف والكميات بتتملي، والسعر من الفاتورة
    const draft = sessionStorage.getItem('purchaseDraft');
    if (!draft) return;
    sessionStorage.removeItem('purchaseDraft');
    const d = JSON.parse(draft);
    setSupplierId(d.supplierId ? String(d.supplierId) : '');
    setLines(d.items.map((i) => ({ ...LINE, ingredientId: String(i.id), qty: String(i.qty) })));
  }, []);
  if (!data) return <Loader />;

  const ingredient = (line) => data.ingredients.find((i) => i.id === Number(line.ingredientId));
  const setLine = (i, key, value) => setLines(lines.map((l, j) => (j === i ? { ...l, [key]: value } : l)));
  const gross = round(lines.reduce((s, l) => s + (Number(l.total) || 0), 0));
  const total = round(gross - (Number(discount) || 0));
  const paid = round(data.methods.reduce((s, m) => s + (Number(amounts[m]) || 0), 0));
  const credit = round(total - paid);
  const general = !supplierId;
  // سعر الوحدة مقارنة بآخر سعر شراء
  const check = (line) => {
    const ing = ingredient(line);
    if (!ing || !(Number(line.qty) > 0) || !(Number(line.total) > 0)) return null;
    const price = Number(line.total) / Number(line.qty);
    const odd = ing.unit_cost > 0 && Math.abs(price - ing.unit_cost) > ing.unit_cost * (data.tolerance / 100);
    const pct = ing.unit_cost > 0 ? Math.round(((price - ing.unit_cost) / ing.unit_cost) * 1000) / 10 : 0;
    return { price, odd, last: ing.unit_cost, pct, changed: ing.unit_cost > 0 && Math.abs(pct) >= 0.5 };
  };
  const odd = lines.map(check).filter((c) => c?.odd).length;

  const reset = () => {
    setSupplierId(''); setStoreName(''); setLines([{ ...LINE }]); setStep('items'); setPaper(''); setAmounts({}); setProofs({}); setAsked({}); setDueOn(''); setNote(''); setFromDrawer(true); setDiscount(''); setPhoto('');
  };
  const toReview = () => {
    const filled = lines.filter((l) => l.ingredientId || l.item || l.total);
    if (!filled.length) return toast('ضيف صنف واحد على الأقل', true);
    for (const l of filled) {
      if (!l.ingredientId && !l.item.trim()) return toast('اختار الخامة أو اكتب اسم الصنف', true);
      if (l.ingredientId && !(Number(l.qty) > 0)) return toast(`اكتب كمية ${ingredient(l).name}`, true);
      if (!(Number(l.total) > 0)) return toast('اكتب سعر كل صنف', true);
    }
    setLines(filled);
    setAmounts(general ? { 'كاش': String(round(filled.reduce((s, l) => s + Number(l.total), 0) - (Number(discount) || 0))) } : {});
    return setStep('review');
  };
  const save = () => run(async () => {
    const payload = {
      supplierId: Number(supplierId) || null, storeName, note, invoiceTotal: paper, dueOn, fromDrawer, discount: Number(discount) || 0, photo,
      payments: amounts, proofs,
      lines: lines.map((l) => ({ ingredientId: Number(l.ingredientId) || null, item: l.item, unit: l.unit, qty: l.qty, total: l.total })),
    };
    const done = await call('addPurchase', payload);
    toast(`اتسجلت فاتورة #${done.id}${done.credit ? ` — آجل ${fmt(done.credit)} ج` : ''}`);
    if (done.unusual.length) toast(`سعر غير معتاد: ${done.unusual.join('، ')} — المحاسب هيراجعه`, true);
    else if (done.changed && !reviewer) toast('في أسعار اتغيرت — المحاسب هيراجعها مع المورد', true);
    reset();
    load();
  });
  // المحاسب أو صاحب الكافيه بيراجع السعر بعد الرجوع للمورد
  const decide = async (l, approve) => {
    const note = await prompt(approve ? `اعتماد ${l.item} بسعر الوحدة الجديد؟ اكتب ملاحظة (مثلاً: اتكلمنا مع المورد)` : `إبقاء سعر ${l.item} القديم؟ اكتب السبب`);
    if (note === null || note === undefined || note === false) return;
    run(async () => { await call('reviewPriceLine', { lineId: l.id, approve, note }); toast(approve ? 'اتضاف السعر الجديد لتسعيرنا' : 'فضل السعر القديم'); load(); });
  };
  const voidOne = async (p) => {
    const reason = await prompt(`سبب إلغاء فاتورة #${p.id} (${fmt(p.total)} ج)`);
    if (reason) run(async () => { await call('voidPurchase', { id: p.id, reason }); toast('الفاتورة اتلغت والمخزن رجع'); load(); });
  };

  return (
    <div className="page">
      <div className="card">
        <h2>فاتورة مشتريات جديدة {step === 'review' && <small>— مراجعة ودفع</small>}</h2>
        {step === 'items' ? (
          <>
            <div className="grid">
              <label className="field"><span>المورد</span>
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">{data.general} — مشتريات سريعة كاش</option>
                  {data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              {general && <Field label="اسم الكافيه (اختياري)" value={storeName} onChange={(e) => setStoreName(e.target.value)} />}
            </div>
            <table className="data">
              <thead><tr><th>الصنف</th><th>الكمية</th><th>الوحدة</th><th>السعر الإجمالي</th><th>سعر الوحدة</th><th>عن آخر توريد</th><th /></tr></thead>
              <tbody>
                {lines.map((l, i) => {
                  const ing = ingredient(l);
                  const c = check(l);
                  return (
                    <tr key={i}>
                      <td>
                        <select value={l.ingredientId || (l.item !== '' || l.other ? 'other' : '')} onChange={(e) => setLines(lines.map((x, j) => (j === i
                          ? (e.target.value === 'other' ? { ...LINE, other: true } : { ...LINE, ingredientId: e.target.value, qty: x.qty, total: x.total })
                          : x)))}>
                          <option value="">— اختار الخامة —</option>
                          {data.ingredients.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                          <option value="other">صنف تاني (مش خامة في الوصفات)</option>
                        </select>
                        {!l.ingredientId && (l.other || l.item !== '') && <input placeholder="اسم الصنف" value={l.item} onChange={(e) => setLine(i, 'item', e.target.value)} />}
                      </td>
                      <td><input type="number" min="0" step="any" value={l.qty} onChange={(e) => setLine(i, 'qty', e.target.value)} /></td>
                      {/* وحدة الخامة ثابتة زي ما متكودة علشان الوصفات متتغيرش */}
                      <td>{ing ? <b>{ing.unit}</b> : <input placeholder="الوحدة" value={l.unit} onChange={(e) => setLine(i, 'unit', e.target.value)} />}</td>
                      <td><input type="number" min="0" step="any" value={l.total} onChange={(e) => setLine(i, 'total', e.target.value)} /></td>
                      <td className={c?.odd ? 'warn' : ''}>{c ? <>{fmt(c.price)} ج/{ing.unit}{c.odd && <small><br />آخر سعر {fmt(c.last)} — راجع الكمية</small>}</> : '—'}</td>
                      <td className={c?.changed ? (c.pct > 0 ? 'warn' : 'good') : ''}>{c?.changed ? `${c.pct > 0 ? '▲ زاد' : '▼ قل'} ${Math.abs(c.pct)}%` : c ? 'زي ما هو' : '—'}</td>
                      <td>{lines.length > 1 && <button className="danger" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="row">
              <button onClick={() => setLines([...lines, { ...LINE }])}>+ صنف</button>
              <b>مجموع الأصناف: {fmt(gross)} ج</b>
              {odd > 0 && <span className="warn">⚠️ {odd} صنف سعره غريب</span>}
            </div>
            <button className="primary big" onClick={toReview}>مراجعة الفاتورة والدفع ←</button>
          </>
        ) : (
          <>
            <p><b>{general ? `${data.general}${storeName ? ` — ${storeName}` : ''}` : data.suppliers.find((s) => s.id === Number(supplierId))?.name}</b> — {lines.length} صنف</p>
            <table>
              <tbody>
                {lines.map((l, i) => <tr key={i}><td>{ingredient(l)?.name || l.item}</td><td>{l.qty} {ingredient(l)?.unit || l.unit}</td><td>{fmt(l.total)} ج</td></tr>)}
              </tbody>
            </table>
            <div className="total">مجموع الأصناف: {fmt(gross)} ج</div>
            <Field label="خصم المورد على إجمالي الفاتورة (لو فيه)" type="number" min="0" step="any" value={discount} onChange={(e) => { setDiscount(e.target.value); setAmounts({}); }} />
            {Number(discount) > 0 && <div className="total">بعد الخصم: {fmt(total)} ج</div>}
            <Field label="الإجمالي المكتوب على الفاتورة بعد الخصم (للمراجعة)" type="number" min="0" step="any" value={paper} onChange={(e) => setPaper(e.target.value)} />
            {paper !== '' && round(paper) !== total && <p className="warn">الإجمالي مش زي مجموع الأصناف — الفرق {fmt(round(paper) - total)} ج. ارجع راجع الأسعار.</p>}
            {paper !== '' && round(paper) === total && <p>✔ الإجمالي مظبوط</p>}

            <h3>الدفع</h3>
            {data.methods.map((m) => (
              <div className="pay-row" key={m}>
                <button onClick={() => { setAmounts({ [m]: String(total) }); setAsked({ [m]: Date.now() }); }}>{m} (الكل)</button>
                <input type="number" min="0" step="any" value={amounts[m] ?? ''} onChange={(e) => setAmounts({ ...amounts, [m]: e.target.value })} onBlur={(e) => { if (Number(e.target.value) > 0 && !asked[m]) setAsked({ ...asked, [m]: Date.now() }); }} />
                {Number(amounts[m]) > 0 && <PayProof method={m} auto={asked[m] || false} value={proofs[m]} onChange={(v) => setProofs({ ...proofs, [m]: v })} />}
              </div>
            ))}
            <div className={`total${credit < 0 ? ' warn' : ''}`}>
              {credit < 0 ? `المدفوع أكبر من الفاتورة بـ ${fmt(-credit)} ج` : credit > 0 ? `آجل للمورد: ${fmt(credit)} ج` : 'متدفعة كلها'}
            </div>
            {credit > 0 && (general
              ? <p className="warn">المورد العام كاش بس — ارجع اختار المورد من القائمة علشان الآجل</p>
              : <DueDate value={dueOn} onChange={setDueOn} />)}
            {data.canPickDrawer && Number(amounts['كاش']) > 0 && (
              <label className="check"><input type="checkbox" checked={fromDrawer} onChange={(e) => setFromDrawer(e.target.checked)} /> الكاش خرج من درج الكاشير</label>
            )}
            <Field label="ملاحظة" value={note} onChange={(e) => setNote(e.target.value)} />
            <ProofPhoto value={photo} onChange={setPhoto} label="صورة الفاتورة" required={data.requirePhotos} />
            <div className="row">
              <button data-esc="1" onClick={() => setStep('items')}>→ رجوع للأصناف</button>
              <button className="primary big" disabled={credit < 0 || round(paper) !== total || paper === '' || (data.requirePhotos && !photo)} onClick={save}>حفظ الفاتورة</button>
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h2>الفواتير</h2>
        <table className="data">
          <thead><tr><th>#</th><th>الوقت</th><th>المورد</th><th>الإجمالي</th><th>المدفوع</th><th>الآجل</th><th>سجّلها</th><th /></tr></thead>
          <tbody>
            {data.invoices.map((p) => (
              <Fragment key={p.id}>
                <tr className={`click${p.voided ? ' off' : ''}`} onClick={() => setOpen(open === p.id ? null : p.id)}>
                  <td>{p.id}</td><td>{p.at.slice(0, 16)}</td><td>{p.supplier_name}</td><td><b>{fmt(p.total)}</b></td>
                  <td>{p.payments.map((x) => `${x.method} ${fmt(x.amount)}`).join(' + ') || '—'}</td>
                  <td>{p.credit ? <span className="warn">{fmt(p.credit)} — {p.due_on}</span> : '—'}</td><td>{p.by}</td>
                  <td>{p.voided ? 'ملغية' : !p.locked && <button className="danger" onClick={(e) => { e.stopPropagation(); voidOne(p); }}>إلغاء</button>}</td>
                </tr>
                {open === p.id && (
                  <tr><td colSpan={8}>
                    {p.discount > 0 && <div>خصم المورد: {fmt(p.discount)} ج (الإجمالي بعد الخصم {fmt(p.total)} ج)</div>}
                    {p.lines.map((l, i) => (
                      <div key={i} className={l.unusual ? 'warn' : ''}>• {l.item}: {l.qty ?? ''} {l.unit || ''} — {fmt(l.total)} ج{l.unusual ? ' (سعر غير معتاد)' : ''}
                        {!!l.changed && (
                          <span className={l.review === 'pending' ? 'warn' : ''}> — سعر الوحدة {l.prev_cost.toFixed(3)} ← {l.unit_price.toFixed(3)} ({l.unit_price > l.prev_cost ? '▲' : '▼'}{Math.abs(Math.round(((l.unit_price - l.prev_cost) / l.prev_cost) * 1000) / 10)}%)
                            {l.review === 'pending' && (reviewer
                              ? <> <button className="primary" onClick={(e) => { e.stopPropagation(); decide(l, true); }}>اعتمد السعر الجديد</button> <button onClick={(e) => { e.stopPropagation(); decide(l, false); }}>سيب القديم</button></>
                              : ' — مستني مراجعة المحاسب')}
                            {l.review === 'approved' && ` — اتعتمد ${l.reviewed_by || ''}${l.review_note ? `: ${l.review_note}` : ''}`}
                            {l.review === 'rejected' && ` — اتسيب السعر القديم ${l.reviewed_by || ''}${l.review_note ? `: ${l.review_note}` : ''}`}
                          </span>
                        )}
                      </div>
                    ))}
                    <ProofView file={p.photo} label="صورة الفاتورة" />
                    {p.note && <small>{p.note}</small>}
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        {!data.invoices.length && <p>لسه مفيش فواتير</p>}
      </div>
    </div>
  );
}
