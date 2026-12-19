import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { Modal, call, fmt, useUi } from '../ui';

const price = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 10000) / 10000}`);

// جرد الخامات: اكتب الرصيد الفعلي اللي اتعد، والبرنامج بيحسب الفرق وقيمته
export function Count() {
  const { run, toast, prompt } = useUi();
  const [data, setData] = useState(null);
  const [actual, setActual] = useState({});
  const [search, setSearch] = useState('');
  const load = () => run(async () => { setData(await call('stockCountData')); setActual({}); });
  useEffect(() => { load(); }, []);
  if (!data) return <Loader />;
  const counted = data.rows.filter((r) => actual[r.id] !== undefined && actual[r.id] !== '');
  const diff = (r) => Number(actual[r.id]) - r.stock;
  const worth = counted.reduce((s, r) => s + diff(r) * r.unit_cost, 0);
  const rows = data.rows.filter((r) => r.name.includes(search));
  const apply = async () => {
    if (!(await prompt(`اعتماد جرد ${counted.length} خامة؟ الرصيد هيتغير للفعلي، وفرق القيمة ${fmt(worth)} ج`, false))) return;
    run(async () => { const r = await call('applyCount', { rows: counted.map((c) => ({ id: c.id, actual: actual[c.id] })) }); toast(`اتسجل الجرد — فرق القيمة ${fmt(r.value)} ج`); load(); });
  };
  return (
    <div className="page">
      <div className="card">
        <div className="row">
          <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
          <b>اتعد: {counted.length} · فرق القيمة: <span className={worth < 0 ? 'warn' : ''}>{fmt(worth)} ج</span></b>
          <button className="primary" disabled={!counted.length} onClick={apply}>اعتماد الجرد</button>
        </div>
        <table>
          <thead><tr><th>الخامة</th><th>الوحدة</th><th>رصيد البرنامج</th><th>الرصيد الفعلي</th><th>الفرق</th><th>قيمة الفرق</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const has = actual[r.id] !== undefined && actual[r.id] !== '';
              return (
                <tr key={r.id}>
                  <td>{r.name}</td><td>{r.unit}</td><td>{fmt(r.stock)}</td>
                  <td><input type="number" min="0" step="any" value={actual[r.id] ?? ''} onChange={(e) => setActual({ ...actual, [r.id]: e.target.value })} /></td>
                  <td className={has && diff(r) < 0 ? 'warn' : ''}>{has ? fmt(diff(r)) : ''}</td>
                  <td className={has && diff(r) < 0 ? 'warn' : ''}>{has ? `${fmt(diff(r) * r.unit_cost)} ج` : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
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
            {rows.filter((r) => r.name.includes(search)).map((r) => (
              <tr key={r.id}>
                <td>{r.name} <small>({r.unit})</small></td>
                <td><b>{price(r.unit_cost)}</b></td>
                <td>{price(r.prevPrice)}{r.changedAt && <small> ({r.changedAt.slice(0, 10)})</small>}</td>
                <td>{r.lastPurchaseAt ? r.lastPurchaseAt.slice(0, 10) : '—'}</td>
                <td>{price(r.lastPurchasePrice)}</td>
                <td>{price(r.prevPurchasePrice)}</td>
                <td><button onClick={() => setEdit({ id: r.id, name: r.name, unit: r.unit, price: String(r.unit_cost), note: '' })}>تغيير السعر</button> <button onClick={async () => setHistory({ name: r.name, rows: await call('priceHistory', { id: r.id }) })}>السجل</button></td>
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
