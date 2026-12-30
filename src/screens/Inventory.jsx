import { Loader } from '../Logo';
import { useEffect, useRef, useState } from 'react';
import UnitChange from '../UnitChange';
import { Field, Modal, call, fmt, fmtQty, today, useUi, matches } from '../ui';

const price = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 10000) / 10000}`);

// جرد الخامات: اكتب الرصيد الفعلي اللي اتعد، والبرنامج بيحسب الفرق وقيمته
// إنتر بينقل للخانة اللي بعدها، والفرق الكبير لازم يتعد تاني قبل الاعتماد
export function Count() {
  const { run, toast, prompt } = useUi();
  const [data, setData] = useState(null);
  const [actual, setActual] = useState({});
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(20);
  const [confirmed, setConfirmed] = useState({});
  const [recount, setRecount] = useState(null); // { [id]: '' }
  const inputs = useRef([]);
  const load = () => run(async () => {
    setData(await call('stockCountData')); setActual({}); setConfirmed({});
    setLimit(Number((await call('settings')).countReviewPct ?? 20) || 20);
  });
  useEffect(() => { load(); }, []);
  if (!data) return <Loader />;
  const has = (r) => actual[r.id] !== undefined && actual[r.id] !== '';
  const counted = data.rows.filter(has);
  const diff = (r) => Number(actual[r.id]) - r.stock;
  const worth = counted.reduce((s, r) => s + diff(r) * r.unit_cost, 0);
  // فرق كبير: أكتر من النسبة المتحددة من رصيد البرنامج (أو رصيد البرنامج صفر والفعلي مش صفر)
  const big = (r) => has(r) && Math.abs(diff(r)) > 1e-9 && (r.stock > 0 ? Math.abs(diff(r)) / r.stock * 100 > limit : true);
  const toCheck = counted.filter((r) => big(r) && confirmed[r.id] !== actual[r.id]);
  const rows = data.rows.filter((r) => matches(r.name, search));
  const setValue = (id, v) => setActual((a) => ({ ...a, [id]: v }));
  const next = (e, i) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const el = inputs.current[i + 1];
    if (el) { el.focus(); el.select(); } else e.target.blur();
  };
  const commit = async () => {
    if (!(await prompt(`اعتماد جرد ${counted.length} خامة؟ الرصيد هيتغير للفعلي، وفرق القيمة ${fmt(worth)} ج`, false))) return;
    run(async () => { const r = await call('applyCount', { rows: counted.map((c) => ({ id: c.id, actual: actual[c.id] })) }); toast(`اتسجل الجرد — فرق القيمة ${fmt(r.value)} ج${r.charges?.length ? ` — العجز ${fmt(r.shortage)} ج اتخصم من: ${r.charges.map((c) => `${c.name} ${fmt(c.amount)}`).join('، ')}` : ''}`); load(); });
  };
  const apply = () => (toCheck.length ? setRecount(Object.fromEntries(toCheck.map((r) => [r.id, '']))) : commit());
  // العدّ التاني: لو طلع زي الأول يتأكد، ولو اختلف ياخد الرقم الجديد ويتراجع تاني لو لسه فرقه كبير
  const saveRecount = () => {
    const nextActual = { ...actual };
    const nextConfirmed = { ...confirmed };
    let changed = 0;
    for (const [id, v] of Object.entries(recount)) {
      if (v === '') return toast('اكتب العدّ التاني لكل الخامات', true);
      if (Number(v) === Number(actual[id])) nextConfirmed[id] = actual[id];
      else { nextActual[id] = v; nextConfirmed[id] = v; changed += 1; }
    }
    setActual(nextActual); setConfirmed(nextConfirmed); setRecount(null);
    toast(changed ? `${changed} خامة اتعدلت بالعدّ التاني — راجع الفرق واعتمد` : 'العدّ التاني زي الأول — تقدر تعتمد');
  };
  const sheet = (withActual) => ({
    title: 'ورقة الجرد', range: new Date().toLocaleString('ar-EG-u-nu-latn'),
    kpis: withActual && counted.length ? [['خامات اتعدت', counted.length], ['فرق القيمة', Math.round(worth * 100) / 100]] : [],
    tables: [{ title: 'الخامات', headers: ['الخامة', 'الوحدة', 'رصيد البرنامج', 'الرصيد الفعلي', 'الفرق', 'قيمة الفرق'], nums: [2, 3, 4, 5],
      rows: data.rows.map((r) => (withActual && has(r) ? [r.name, r.unit || '', r.stock, Number(actual[r.id]), Math.round(diff(r) * 1000) / 1000, Math.round(diff(r) * r.unit_cost * 100) / 100] : [r.name, r.unit || '', r.stock, '', '', ''])) }],
  });
  const importFile = () => run(async () => {
    const r = await call('importCount');
    if (!r) return;
    setActual({ ...actual, ...r.actual }); setConfirmed({});
    toast(`اتحمّل ${Object.keys(r.actual).length} خامة من الملف — راجع واعتمد${r.unknown.length ? ` — مش معروف: ${r.unknown.slice(0, 5).join('، ')}` : ''}`, !!r.unknown.length);
  });
  return (
    <div className="page">
      <div className="card">
        <div className="row">
          <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
          <b>اتعد: {counted.length} · فرق القيمة: <span className={worth < 0 ? 'warn' : ''}>{fmt(worth)} ج</span></b>
          <button onClick={() => run(async () => { const f = await call('exportCount', { actual }); if (f) toast(`اتحفظ: ${f}`); })}>تصدير إكسيل</button>
          <button onClick={importFile}>استيراد إكسيل</button>
          <button onClick={() => run(() => call('printReport', { paper: 'a4', doc: sheet(false) }))}>طباعة ورقة العدّ</button>
          <button disabled={!counted.length} onClick={() => run(() => call('printReport', { paper: 'a4', doc: sheet(true) }))}>طباعة نتيجة الجرد</button>
          <button className="primary" disabled={!counted.length} onClick={apply}>اعتماد الجرد</button>
        </div>
        <p className="muted-line">اكتب الرقم ودوس إنتر يروح للخانة اللي بعدها. أي فرق أكبر من {limit}% بيتعلّم بالأحمر ولازم يتعد تاني قبل الاعتماد (النسبة من الإعدادات ← الهالك).</p>
        <table>
          <thead><tr><th>الخامة</th><th>الوحدة</th><th>رصيد البرنامج</th><th>الرصيد الفعلي</th><th>الفرق</th><th>قيمة الفرق</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className={big(r) ? (confirmed[r.id] === actual[r.id] ? 'checked' : 'recount') : ''}>
                <td>{r.name}{big(r) && <small className="warn"> {confirmed[r.id] === actual[r.id] ? '✔ اتعد تاني' : '⚠ فرق كبير'}</small>}</td><td>{r.unit}</td><td>{fmtQty(r.stock)}</td>
                <td><input ref={(el) => { inputs.current[i] = el; }} type="number" min="0" step="any" value={actual[r.id] ?? ''} onKeyDown={(e) => next(e, i)} onChange={(e) => setValue(r.id, e.target.value)} /></td>
                <td className={has(r) && diff(r) < 0 ? 'warn' : ''}>{has(r) ? fmtQty(diff(r)) : ''}</td>
                <td className={has(r) && diff(r) < 0 ? 'warn' : ''}>{has(r) ? `${fmt(diff(r) * r.unit_cost)} ج` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {recount && (
        <Modal title="عدّ تاني للفروق الكبيرة" onClose={() => setRecount(null)}>
          <p>الخامات دي فرقها كبير. عدّها تاني واكتب الرقم من غير ما تبص على الأول:</p>
          {data.rows.filter((r) => r.id in recount).map((r) => (
            <label className="field" key={r.id}><span>{r.name} ({r.unit}) — رصيد البرنامج {fmtQty(r.stock)}</span>
              <input type="number" min="0" step="any" autoFocus={r.id === toCheck[0]?.id} value={recount[r.id]} onChange={(e) => setRecount({ ...recount, [r.id]: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const all = [...e.target.closest('.modal').querySelectorAll('input')]; const at = all.indexOf(e.target); if (all[at + 1]) all[at + 1].focus(); else saveRecount(); } }} />
            </label>
          ))}
          <button className="primary big" onClick={saveRecount}>تأكيد العدّ التاني</button>
        </Modal>
      )}
      {!!data.history.length && (
        <div className="card">
          <h2>آخر جردات</h2>
          <table>
            <thead><tr><th>الوقت</th><th>بواسطة</th><th>خامات</th><th>فرق القيمة</th></tr></thead>
            <tbody>{data.history.map((h, i) => <tr key={i}><td>{h.at}</td><td>{h.by}</td><td>{h.items}</td><td className={h.value < 0 ? 'warn' : ''}>{fmt(h.value)} ج</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// أسعار الخامات: الحالي والسابق وآخر شراء، وتغيير السعر بسبب
export function Prices() {
  const { run, toast } = useUi();
  const [rows, setRows] = useState(null);
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState(null);
  const [history, setHistory] = useState(null);
  const [unitOf, setUnitOf] = useState(null);
  const load = () => run(async () => setRows(await call('ingredientPrices')));
  useEffect(() => { load(); }, []);
  if (!rows) return <Loader />;
  return (
    <div className="page">
      <div className="card">
        <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
        <table>
          <thead><tr><th>الخامة</th><th>السعر الحالي</th><th>السعر السابق</th><th>آخر شراء</th><th>سعر آخر شراء</th><th>سعر الشراء اللي قبله</th><th /></tr></thead>
          <tbody>
            {rows.filter((r) => matches(r.name, search)).map((r) => (
              <tr key={r.id}>
                <td>{r.name} <small>({r.unit})</small></td>
                <td><b>{price(r.unit_cost)}</b></td>
                <td>{price(r.prevPrice)}{r.changedAt && <small> ({r.changedAt.slice(0, 10)})</small>}</td>
                <td>{r.lastPurchaseAt ? r.lastPurchaseAt.slice(0, 10) : '—'}</td>
                <td>{price(r.lastPurchasePrice)}</td>
                <td>{price(r.prevPurchasePrice)}</td>
                <td><button onClick={() => setEdit({ id: r.id, name: r.name, unit: r.unit, price: String(r.unit_cost), note: '' })}>تغيير السعر</button> <button onClick={() => setUnitOf(r.id)}>تغيير الوحدة</button> <button onClick={async () => setHistory({ name: r.name, rows: await call('priceHistory', { id: r.id }) })}>السجل</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <small>السعر لكل وحدة الخامة (جرام أو مل أو قطعة). أي تغيير بيتسجل بتاريخه وبمين غيّره.</small>
      </div>
      {edit && (
        <Modal title={`سعر ${edit.name}`} onClose={() => setEdit(null)}>
          <label className="field"><span>السعر الجديد لكل {edit.unit}</span><input type="number" min="0" step="any" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} /></label>
          <label className="field"><span>السبب (اختياري)</span><input value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></label>
          <button className="primary" onClick={() => run(async () => { await call('setIngredientPrice', { id: edit.id, price: edit.price, note: edit.note }); setEdit(null); toast('اتغير'); load(); })}>حفظ</button>
        </Modal>
      )}
      {unitOf && <UnitChange id={unitOf} onClose={() => setUnitOf(null)} onDone={() => { setUnitOf(null); load(); }} />}
      {history && (
        <Modal title={`سجل سعر ${history.name}`} wide onClose={() => setHistory(null)}>
          <table>
            <thead><tr><th>الوقت</th><th>من</th><th>إلى</th><th>المصدر</th><th>بواسطة</th><th>ملاحظة</th></tr></thead>
            <tbody>{history.rows.map((h, i) => <tr key={i}><td>{h.at}</td><td>{price(h.prev_price)}</td><td>{price(h.price)}</td><td>{{ purchase: 'فاتورة مشتريات', expense: 'مصروف مشتريات', manual: 'يدوي', supplier: 'فاتورة مورد' }[h.source] || h.source}</td><td>{h.by}</td><td>{h.note}</td></tr>)}</tbody>
          </table>
          {!history.rows.length && <p>مفيش تغييرات متسجلة</p>}
        </Modal>
      )}
    </div>
  );
}

const monthStart = () => `${today().slice(0, 7)}-01`;

// هالك الأخطاء: مين أهلك إيه، والتحميل على الموظف، وخصمه من المرتب
export function WasteErrors() {
  const { run, toast, prompt } = useUi();
  const [range, setRange] = useState({ from: monthStart(), to: today() });
  const [d, setD] = useState(null);
  const load = () => run(async () => setD(await call('wasteReport', { ...range, kind: 'خطأ' })));
  useEffect(() => { load(); }, [range.from, range.to]);
  if (!d) return <Loader />;
  return (
    <div className="page">
      <div className="card">
        <div className="row">
          <label className="date"><span>من</span><input type="date" value={range.from} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
          <label className="date"><span>لـ</span><input type="date" value={range.to} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
          <b>إجمالي قيمة الهالك: {fmt(d.total)} ج · التحميل: {fmt(d.charge)} ج</b>
        </div>
        <p className="muted-line">{d.rules.on ? `التحميل شغال على ${d.rules.basis === 'cost' ? 'سعر التكلفة' : 'سعر البيع'}: ${d.rules.first}% / ${d.rules.second}% / ${d.rules.third}% — بيتغير من الإعدادات ← الهالك` : 'التحميل على الموظفين واقف — شغّله من الإعدادات ← الهالك'}</p>
        <h3>على كل موظف</h3>
        <table>
          <thead><tr><th>الموظف</th><th>عدد المرات</th><th>قيمة الهالك</th><th>التحميل</th><th>اتخصم</th></tr></thead>
          <tbody>{d.byEmployee.map((e) => <tr key={e.name}><td>{e.name}</td><td>{e.count}</td><td>{fmt(e.cost)}</td><td>{fmt(e.charge)}</td><td>{fmt(e.deducted)}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="card">
        <h3>التفاصيل</h3>
        <table>
          <thead><tr><th>الوقت</th><th>الموظف</th><th>الصنف</th><th>الكمية</th><th>التكلفة</th><th>سعر البيع</th><th>المرة</th><th>التحميل</th><th>ملاحظة</th><th /></tr></thead>
          <tbody>
            {d.rows.map((w) => (
              <tr key={w.id}>
                <td>{w.at.slice(0, 16)}</td><td>{w.employee_name}</td><td>{w.item}</td><td>{fmtQty(w.qty)} {w.unit}</td><td>{fmt(w.cost)}</td><td>{w.sale ? fmt(w.sale) : '—'}</td><td>{w.nth}</td>
                <td>{w.charge ? `${fmt(w.charge)} (${w.pct}%)` : '—'}{w.adjustment_id ? ' ✔ اتخصم' : ''}</td><td><small>{w.note}</small></td>
                <td>
                  {w.employee_id && !w.adjustment_id && <button className="primary" onClick={async () => {
                    const v = await prompt(`اخصم كام من مرتب ${w.employee_name}؟ (قيمة الهالك ${fmt(d.rules.basis === 'price' && w.sale > 0 ? w.sale : w.cost)} ج — تقدر تخصم جزء منها)`);
                    if (v) run(async () => { await call('deductWaste', { id: w.id, amount: v }); toast('اتسجل خصم على مرتب الموظف'); load(); });
                  }}>اخصم من المرتب</button>}
                  <button className="danger" onClick={async () => { if (await prompt(`إلغاء هالك ${w.item}؟ الكمية هترجع للمخزن`, false)) run(async () => { await call('voidWaste', { id: w.id }); load(); }); }}>إلغاء</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!d.rows.length && <p>مفيش هالك في الفترة دي</p>}
      </div>
    </div>
  );
}

// هالك الصلاحية: تواريخ الانتهاء، وبعد ما تنتهي بتتحول هالك وتنزل من المخزن
export function WasteExpiry() {
  const { run, toast, prompt } = useUi();
  const [d, setD] = useState(null);
  const [form, setForm] = useState({ ingredientId: '', qty: '', expiresOn: '', note: '' });
  const [history, setHistory] = useState(null);
  const load = () => run(async () => { setD(await call('expiryLots')); setHistory(await call('wasteReport', { from: '2000-01-01', to: '2999-12-31', kind: 'صلاحية' })); });
  useEffect(() => { load(); }, []);
  if (!d) return <Loader />;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <div className="page">
      <div className="grid">
        <div className="card">
          <h2>تاريخ انتهاء جديد</h2>
          <label className="field"><span>الخامة</span>
            <select value={form.ingredientId} onChange={set('ingredientId')}><option value="">— اختار —</option>{d.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}</select>
          </label>
          <Field label="الكمية" type="number" min="0" step="any" value={form.qty} onChange={set('qty')} />
          <Field label="تاريخ الانتهاء" type="date" value={form.expiresOn} onChange={set('expiresOn')} />
          <Field label="ملاحظة" value={form.note} onChange={set('note')} />
          <button className="primary" onClick={() => run(async () => { await call('addLot', { ...form, ingredientId: Number(form.ingredientId) }); setForm({ ingredientId: '', qty: '', expiresOn: '', note: '' }); load(); })}>إضافة</button>
        </div>
        <div className="card">
          <h2>الدفعات وتواريخها</h2>
          <p className="muted-line">بيتنبّه قبل الانتهاء بـ {d.alertDays} يوم. لما تنتهي دوس «اتهلك» وتنزل من المخزن وتتسجل هالك.</p>
          <table>
            <thead><tr><th>الخامة</th><th>الكمية</th><th>تنتهي</th><th>باقي</th><th /></tr></thead>
            <tbody>
              {d.lots.map((l) => (
                <tr key={l.id} className={l.days < 0 ? 'neg' : l.days <= d.alertDays ? 'warn' : ''}>
                  <td>{l.name}</td><td>{fmtQty(l.qty)} {l.unit}</td><td>{l.expires_on}</td><td>{l.days < 0 ? `انتهت من ${-l.days} يوم` : `${l.days} يوم`}</td>
                  <td>
                    <button className="danger" onClick={async () => { if (await prompt(`تسجيل ${l.name} × ${fmtQty(l.qty)} هالك صلاحية؟ هينزل من المخزن`, false)) run(async () => { await call('expireLot', { id: l.id }); toast('اتسجل هالك'); load(); }); }}>اتهلك</button>
                    <button onClick={() => run(async () => { await call('removeLot', { id: l.id }); load(); })}>شيل</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!d.lots.length && <p>مفيش دفعات متسجلة</p>}
        </div>
      </div>
      {history && (
        <div className="card">
          <h3>هالك الصلاحية اللي اتسجل ({fmt(history.total)} ج)</h3>
          <table>
            <thead><tr><th>الوقت</th><th>الصنف</th><th>الكمية</th><th>القيمة</th><th>ملاحظة</th></tr></thead>
            <tbody>{history.rows.map((w) => <tr key={w.id}><td>{w.at.slice(0, 16)}</td><td>{w.item}</td><td>{fmtQty(w.qty)} {w.unit}</td><td>{fmt(w.cost)}</td><td><small>{w.note}</small></td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
