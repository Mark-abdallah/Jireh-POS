// درج الكاشير: العهدة والمصروفات وجرد الفئات والتقفيل
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import InvoiceView from '../InvoiceView';
import { SupplierSelect, Field, ProofPhoto, ProofView, call, can, fmt, useUi } from '../ui';
import { CollectModal } from '../Credit';
import Transfer from '../Transfer';

const NOTES = [200, 100, 50, 20, 10, 5, 1, 0.5];

const EMPTY = { isPurchase: false, category: '', ingredientId: '', qty: '', amount: '', supplier: '', note: '', employeeId: '', photo: '' };
const SALARY = 'مرتبات';
const STATUS = { pending: 'مستني موافقة', approved: 'اتوافق عليه', rejected: 'اترفض', paid: 'اتصرف' };

export default function Drawer() {
  const { run, toast, prompt, user } = useUi();
  const [collect, setCollect] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const [opening, setOpening] = useState('');
  const [expense, setExpense] = useState(EMPTY);
  const [count, setCount] = useState({});
  const [electronic, setElectronic] = useState('');
  const [note, setNote] = useState('');
  const [closedId, setClosedId] = useState(null);
  const [salaries, setSalaries] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [owner, setOwner] = useState({ kind: 'مسحوبات شخصية', amount: '', details: '', note: '' });
  const load = () => run(async () => { setDrawer(await call('drawer')); setSalaries(await call('drawerSalaries')); });
  useEffect(() => { load(); }, []);
  if (!drawer) return <Loader />;

  const counted = NOTES.reduce((s, d) => s + d * (Number(count[d]) || 0), 0);
  const diff = Math.round((counted - drawer.expectedCash) * 100) / 100;
  const set = (key) => (e) => setExpense({ ...expense, [key]: e.target.value });
  const row = (label, value, strong) => <tr key={label}><td>{label}</td><td>{strong ? <b>{fmt(value)} ج</b> : `${fmt(value)} ج`}</td></tr>;
  const print = (id) => run(() => call('print', { kind: 'daily', id }));

  const slip = (id) => run(() => call('print', { kind: 'daySlip', id }));

  const worker = salaries?.employees.find((w) => w.id === Number(expense.employeeId));
  const addExpense = (e) => {
    e.preventDefault();
    if (expense.category === SALARY) {
      return run(async () => {
        const r = await call('drawerSalary', { employeeId: expense.employeeId, amount: expense.amount, note: expense.note });
        setExpense(EMPTY);
        toast(r.paid ? 'اتصرفت من الدرج' : `المبلغ أكتر من المتاح (${fmt(r.available)} ج) — الطلب راح للمحاسب وصاحب البيزنس للموافقة`, !r.paid);
        load();
      });
    }
    return run(async () => {
      await call('addDrawerExpense', { ...expense, ingredientId: Number(expense.ingredientId) || null });
      setExpense({ ...EMPTY, isPurchase: expense.isPurchase });
      toast('اتسجل');
      load();
    });
  };

  const blame = diff < 0 && drawer.chargesCashier ? (drawer.chargeTo ? `العجز ${fmt(-diff)} ج هينزل خصم على مرتب ${drawer.chargeTo}` : `العجز ${fmt(-diff)} ج مش هينزل على حد، لأن حسابك مش مربوط بموظف`) : '';

  const close = async () => {
    if (!NOTES.some((d) => count[d] !== undefined && count[d] !== '')) return toast('اجرد الدرج الأول (اكتب العدد، ولو فاضي اكتب 0)', true);
    if (!(await prompt(blame ? `تقفيل اليوم؟ ${blame}. مش هينفع يتعدل بعد كده` : `تقفيل اليوم؟ الفرق ${fmt(diff)} ج — مش هينفع يتعدل بعد كده`, false))) return undefined;
    return run(async () => {
      const closed = await call('closeShift', { count, actualCash: counted, actualElectronic: electronic || 0, note });
      setClosedId(closed.id);
      setCount({}); setElectronic(''); setNote('');
      toast('اليوم اتقفل');
      load();
      // آخر اليوم: الإيصال الحراري بيطلع لوحده، وA4 من الزرار
      await call('print', { kind: 'daySlip', id: closed.id });
    });
  };

  return (
    <div className="page">
      {closedId && <div className="row"><button className="primary" onClick={() => print(closedId)}>طباعة تقرير آخر تقفيل (A4)</button><button onClick={() => slip(closedId)}>إيصال ملخص اليوم</button></div>}
      <div className="grid">
        <div className="card">
          <h2>خزينة يوم {drawer.business_date}</h2>
          <table><tbody>
            {row('العهدة', drawer.opening_cash)}
            {row('مبيعات كاش', drawer.cashSales)}
            {drawer.depositCash !== 0 && row('ديبوزيت حجوزات كاش', drawer.depositCash)}
            {drawer.collectedCash > 0 && row('تحصيل آجل كاش', drawer.collectedCash)}
            {row('مصروفاتي ومشترياتي من الدرج', drawer.expenses.reduce((s, e) => s + e.amount, 0))}
            {drawer.otherSpent > 0 && row('مسحوبات من الدرج (غيرك)', drawer.otherSpent)}
            {drawer.ownerCash > 0 && row('مسحوبات صاحب الكافيه (كاش)', drawer.ownerCash)}
            {drawer.transferOut > 0 && row('اتحول من الدرج لخزنة تانية', drawer.transferOut)}
            {drawer.transferIn > 0 && row('اتحول للدرج من خزنة تانية', drawer.transferIn)}
            {row('المفروض في الدرج', drawer.expectedCash, true)}
            {row('المفروض إلكتروني', drawer.expectedElectronic)}
            {drawer.creditTotal > 0 && row('آجل النهارده على العملاء (مش في الدرج)', drawer.creditTotal)}
          </tbody></table>
          <div className="row">
            <input type="number" min="0" placeholder="العهدة (فكة أول اليوم)" value={opening} onChange={(e) => setOpening(e.target.value)} />
            <button onClick={() => run(async () => { await call('openingCash', { amount: opening }); setOpening(''); load(); })}>حفظ العهدة</button>
          </div>
          <button onClick={() => print(drawer.id)}>طباعة تقرير اليوم لحد دلوقتي (A4)</button>
          <button onClick={() => slip(drawer.id)}>إيصال ملخص اليوم (ريسيت)</button>
        </div>

        <div className="card">
          <h2>مصروف من الدرج</h2>
          <p><small>المشتريات (خامات أو أي حاجة من مورد) بتتسجل من شاشة "فواتير المشتريات" — بأكتر من صنف ومراجعة الإجمالي.</small></p>
          <form onSubmit={addExpense}>
            {expense.isPurchase ? (
              <>
                <label className="field"><span>الخامة (بتزوّد المخزون)</span>
                  <select value={expense.ingredientId} onChange={set('ingredientId')}>
                    <option value="">— حاجة تانية —</option>
                    {drawer.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                </label>
                {expense.ingredientId
                  ? <Field label={`الكمية (${drawer.ingredients.find((i) => i.id === Number(expense.ingredientId))?.unit})`} type="number" min="0" step="any" value={expense.qty} onChange={set('qty')} />
                  : <Field label="اسم المشتريات" value={expense.category} onChange={set('category')} />}
                <SupplierSelect value={expense.supplier} onChange={set('supplier')} list={drawer.suppliers} />
              </>
            ) : (
              <label className="field"><span>البند</span>
                <select value={expense.category} onChange={set('category')}>
                  <option value="">— اختار —</option>
                  <option value={SALARY}>سلف العاملين (مرتبات)</option>
                  {drawer.types.map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
            )}
            {!expense.isPurchase && expense.category === SALARY && (
              <>
                <label className="field"><span>الموظف</span>
                  <select value={expense.employeeId} onChange={set('employeeId')}>
                    <option value="">— اختار —</option>
                    {salaries?.employees.map((w) => <option key={w.id} value={w.id}>{w.name} — المتاح {fmt(w.available)} ج</option>)}
                  </select>
                </label>
                {worker && (
                  <p className={Number(expense.amount) > worker.available ? 'warn-line' : 'muted-line'}>
                    {Number(expense.amount) > worker.available
                      ? `أكتر من المتاح (${fmt(worker.available)} ج) — هيروح طلب موافقة للمحاسب أو صاحب البيزنس`
                      : `المتاح لـ ${worker.name} دلوقتي ${fmt(worker.available)} ج، والمبلغ بيتخصم من مرتبه آخر الشهر`}
                  </p>
                )}
              </>
            )}
            <Field label="المبلغ" type="number" min="0" step="any" value={expense.amount} onChange={set('amount')} />
            <Field label="ملاحظة" value={expense.note} onChange={set('note')} />
            {!(expense.category === SALARY && !expense.isPurchase) && <ProofPhoto value={expense.photo} onChange={(photo) => setExpense({ ...expense, photo })} label="صورة الفاتورة / الإيصال" required />}
            <button className="primary">تسجيل</button>
          </form>
          {!!salaries?.requests.length && (
            <>
              <h3>طلبات صرف المرتبات</h3>
              <table>
                <tbody>
                  {salaries.requests.map((r) => (
                    <tr key={r.id}><td>{r.name}</td><td>{fmt(r.amount)} ج</td>
                      <td><span className={`status ${r.status}`}>{STATUS[r.status]}</span>{r.decided_by && <small> {r.decided_by}{r.decision_note ? `: ${r.decision_note}` : ''}</small>}</td>
                      <td>{r.status === 'approved' && <button className="primary" onClick={async () => { if (await prompt(`صرف ${fmt(r.amount)} ج لـ ${r.name} من الدرج؟`, false)) run(async () => { await call('payPayout', { id: r.id }); toast('اتصرفت'); load(); }); }}>اصرف</button>}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <table>
            <tbody>
              {drawer.expenses.map((e) => (
                <tr key={e.id}><td>{e.at.slice(11, 16)}</td><td>{e.category}{e.category === 'سلف' && e.supplier ? ` ${e.supplier}` : ''} <small>{e.note}</small></td><td>{fmt(e.amount)}</td>
                  <td><ProofView file={e.photo} label="صورة" /><button className="danger" onClick={async () => { if (await prompt(`إلغاء ${e.category} ${fmt(e.amount)} ج؟`, false)) run(async () => { await call('voidDrawerExpense', { id: e.id }); load(); }); }}>إلغاء</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>اللي دخل النهارده</h2>
          <table>
            <thead><tr><th>الوقت</th><th>الأوردر</th><th>الدفع</th><th>المبلغ</th><th>سجّله</th></tr></thead>
            <tbody>
              {drawer.receipts.map((r, i) => (
                <tr key={i} className="click" onClick={() => setInvoice(r.id)}><td>{r.at.slice(11, 16)}</td><td>#{r.id} {r.table_no ? `ترابيزة ${r.table_no}` : 'تيك أواي'}</td><td>{r.method}</td><td>{fmt(r.amount)}</td><td>{r.by}</td></tr>
              ))}
            </tbody>
          </table>
          {!drawer.receipts.length && !drawer.deposits.length && !drawer.collections?.length && <p>لسه مفيش</p>}
          {drawer.deposits.length > 0 && (
            <>
              <h3>ديبوزيت الحجوزات</h3>
              <table><tbody>{drawer.deposits.map((d) => <tr key={d.id}><td>{d.at.slice(11, 16)}</td><td>حجز #{d.event_id} {d.customer}</td><td>{d.method}</td><td>{fmt(d.amount)}</td><td>{d.by}</td></tr>)}</tbody></table>
            </>
          )}
          {drawer.collections?.length > 0 && (
            <>
              <h3>تحصيل آجل من العملاء</h3>
              <table><tbody>{drawer.collections.map((c) => <tr key={c.id}><td>{c.at.slice(11, 16)}</td><td>{c.customer}</td><td>{c.method}</td><td>{fmt(c.amount)}</td><td>{c.by}</td></tr>)}</tbody></table>
            </>
          )}
          {drawer.payments.map((p) => <div className="line" key={p.method}><span>إجمالي {p.method}</span><b>{fmt(p.amount)} ج</b></div>)}
        </div>

        {drawer.owing?.length > 0 && (
          <div className="card">
            <h2>عملاء عليهم حساب (آجل)</h2>
            <p><small>حاسبهم قبل التقفيل. اللي مدفعش حسابه بيفضل عليه لتاني يوم، والتقفيل بيمشي عادي.</small></p>
            <table><tbody>
              {drawer.owing.map((c) => <tr key={c.id}><td>{c.name}{c.phone && <small> {c.phone}</small>}</td><td><b>{fmt(c.balance)} ج</b></td><td>{can(user, 'credit') && <button className="primary" onClick={() => setCollect(c)}>تحصيل</button>}</td></tr>)}
            </tbody></table>
            <div className="total">الإجمالي: {fmt(drawer.owing.reduce((s, c) => s + c.balance, 0))} ج</div>
          </div>
        )}

        <Transfer drawer={drawer} reload={load} />

        <div className="card">
          <h2>خاص بصاحب الكافيه</h2>
          <p><small>مسحوبات شخصية (كاش بيخرج من الدرج) أو ضيافات لصاحب الكافيه — بتتسجل بالتفاصيل علشان تتراجع.</small></p>
          <form onSubmit={(e) => { e.preventDefault(); run(async () => { await call('addOwnerEntry', owner); setOwner({ ...owner, amount: '', details: '', note: '' }); toast('اتسجل'); load(); }); }}>
            <label className="field"><span>النوع</span>
              <select value={owner.kind} onChange={(e) => setOwner({ ...owner, kind: e.target.value })}><option>مسحوبات شخصية</option><option>ضيافة</option></select>
            </label>
            <Field label="المبلغ / القيمة" type="number" min="0" step="any" value={owner.amount} onChange={(e) => setOwner({ ...owner, amount: e.target.value })} />
            <Field label="التفاصيل (إيه اللي اتسحب / اتقدم ولمين)" value={owner.details} onChange={(e) => setOwner({ ...owner, details: e.target.value })} />
            <Field label="ملاحظات" value={owner.note} onChange={(e) => setOwner({ ...owner, note: e.target.value })} />
            <button className="primary">تسجيل</button>
          </form>
          <table><tbody>
            {drawer.owner.map((r) => (
              <tr key={r.id}><td>{r.at.slice(11, 16)}</td><td><b>{r.kind}</b> {r.details} <small>{r.note}</small></td><td>{fmt(r.amount)}</td>
                <td><button className="danger" onClick={async () => { if (await prompt(`إلغاء ${r.kind} ${fmt(r.amount)} ج؟`, false)) run(async () => { await call('voidOwnerEntry', { id: r.id }); load(); }); }}>إلغاء</button></td></tr>
            ))}
          </tbody></table>
        </div>

        <div className="card">
          <h2>جرد الدرج والتقفيل</h2>
          <table>
            <thead><tr><th>الفئة</th><th>العدد</th><th>الإجمالي</th></tr></thead>
            <tbody>
              {NOTES.map((d) => (
                <tr key={d}><td>{d} ج</td><td><input type="number" min="0" value={count[d] ?? ''} onChange={(e) => setCount({ ...count, [d]: e.target.value })} /></td><td>{fmt(d * (Number(count[d]) || 0))}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="total">المعدود: {fmt(counted)} ج</div>
          {Object.values(count).some((v) => v !== '') && <div className={`total${diff ? ' warn' : ''}`}>{diff === 0 ? 'مظبوط' : diff > 0 ? `زيادة ${fmt(diff)} ج` : `عجز ${fmt(-diff)} ج`}</div>}
          {blame && Object.values(count).some((v) => v !== '') && <p className="warn-line">{blame}</p>}
          <Field label="الإلكتروني الفعلي (كل الطرق غير الكاش)" type="number" min="0" step="any" value={electronic} onChange={(e) => setElectronic(e.target.value)} />
          <Field label="ملاحظات" value={note} onChange={(e) => setNote(e.target.value)} />
          {drawer.heldTotal > 0 && (
            <div className="warn-line">ضيافة معلقة على الكاشير بمبلغ {fmt(drawer.heldTotal)} ج (مستنية قرار المحاسب أو صاحب الكافيه): {drawer.held.map((h) => `#${h.id}${h.table_no ? ` ترابيزة ${h.table_no}` : ''} ${fmt(h.due)}`).join('، ')}. لو اترفضت المبلغ ده بيبقى عليك.</div>
          )}
          {drawer.openOrders > 0 && <p className="warn">{`في ${drawer.openOrders} أوردر مفتوح — لازم يتدفعوا الأول (الترابيزات الفاضية بتتقفل لوحدها)`}</p>}
          <button className="primary big" disabled={drawer.openOrders > 0} onClick={close}>تقفيل اليوم وطباعة</button>
        </div>
      </div>
      {collect && <CollectModal customer={collect} onClose={() => setCollect(null)} onDone={() => { setCollect(null); load(); }} />}
      {invoice && <InvoiceView id={invoice} onClose={() => setInvoice(null)} />}
    </div>
  );
}
