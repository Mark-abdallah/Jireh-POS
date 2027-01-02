import { Loader } from '../Logo';
import { RequestCard, decideRequest } from '../GuestRequests';
import { useEffect, useRef, useState } from 'react';
import InvoiceView from '../InvoiceView';
import { PackModal } from '../Packing';
import { AddonPicker, addonsOf, addonsPrice, picked as pickedAddons, short } from '../Addons';
import { CustomerPicker } from '../Credit';
import { Modal, Field, PayProof, call, can, fmt, useUi, matches, same } from '../ui';
import { lang } from '../i18n';
import WasteForm from './Waste';
import EventsForm from './Events';
import { milksOf } from '../milk';
import { levelsOf, startLevel, sweetsOf } from '../sweet';

// هالك من الأوردر: مين الموظف، كام واحد، ويتعمل تاني ولا يتشال من الحساب
function WasteItemModal({ item, onDone, onClose }) {
  const { run } = useUi();
  const [employees, setEmployees] = useState(null);
  const [f, setF] = useState({ kind: 'خطأ', employeeId: '', qty: '1', remake: true, note: '' });
  useEffect(() => { run(async () => setEmployees((await call('wasteLists')).employees)); }, []);
  if (!employees) return null;
  const none = !employees.length; // لسه مفيش موظفين متسجلين: يتسجل هالك طبيعي
  const submit = (e) => { e.preventDefault(); run(async () => onDone(await call('wasteItem', { itemId: item.id, kind: none ? 'طبيعي' : f.kind, qty: Number(f.qty), employeeId: Number(f.employeeId) || undefined, remake: f.remake, note: f.note }))); };
  return (
    <Modal title={`هالك — ${item.name}`} onClose={onClose}>
      <form onSubmit={submit}>
        {none ? <p className="warn-line">مفيش موظفين متسجلين، فالهالك هيتسجل «هالك طبيعي» من غير ما يتحمّل على حد. لتسجيل الموظفين: شؤون العاملين ← الموظفين والهيكل.</p> : <label className="field"><span>الموظف اللي حصل منه الهالك (إجباري)</span>
          <select required value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>
            <option value="">— اختار —</option>
            {employees.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>}
        <Field label={`العدد (من ${item.qty})`} type="number" min="1" max={item.qty} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />
        <div className="chips">
          <button type="button" className={f.remake ? 'on' : ''} onClick={() => setF({ ...f, remake: true })}>يتعمل تاني للعميل</button>
          <button type="button" className={!f.remake ? 'on' : ''} onClick={() => setF({ ...f, remake: false })}>يتشال من الحساب</button>
        </div>
        <Field label="السبب (إجباري)" required value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <button className="primary big">تسجيل الهالك</button>
      </form>
    </Modal>
  );
}



function OptionsModal({ product: card, menu, onAdd, onClose }) {
  // منتج بأحجام: كل حجم ليه سعره ومكوناته
  const [size, setSize] = useState(card.sizes?.[0].id ?? card.id);
  const product = card.sizes?.find((s) => s.id === size) || card;
  const priceOf = (milk, sweet, p = product) => p.prices[`${milk || 0}-${sweet || 0}`] ?? p.shown ?? p.price;
  const [milk, setMilk] = useState(null);
  const milks = milksOf(product, menu);
  const milkId = milks.some((m) => m.id === milk) ? milk : null;
  const [sweetener, setSweetener] = useState(null);
  const sweets = product.sweet ? sweetsOf(product, menu) : [];
  const sweetenerId = sweets.some((s) => s.id === sweetener) ? sweetener : null;
  const [pickedLevel, setLevel] = useState(undefined);
  // القهوة التركي ليها درجاتها، وكل نظام ليه أنواع التحلية المتاحة فيه
  const levels = levelsOf(product, menu);
  const picked = levels.some((l) => l.id === pickedLevel) ? pickedLevel : undefined;
  // مشروب وصفته من غير تحلية بيبدأ سادة، والباقي مظبوط
  const level = product.sweet ? picked ?? startLevel(product, levels)?.id ?? null : null;
  const plus = addonsOf(product, menu);
  const [more, setMore] = useState({});
  const none = levels.find((l) => l.id === level)?.none;
  const sweet = none || (product.sweet?.added && !level) ? null : sweetenerId; // السادة ملهاش نوع ولا فرق سعر
  const [note, setNote] = useState('');
  // اللبن أو التحلية اللي اختارهم بيتبدلوا في المكونات
  const parts = [...new Set([...(product.parts || []), ...(product.sweet?.added && level && !none ? [product.sweet.id] : [])].filter((id) => !(none && id === product.sweet?.id)).map((id) => (milkId && id === (product.milk?.id ?? menu.milkBase) ? milkId : sweet && id === product.sweet?.id ? sweet : id)))].map((id) => menu.parts[id]).filter(Boolean);
  const chips = (label, list, value, set) => (
    <div>
      <h3>{label}</h3>
      <div className="chips">
        {list.map((x) => <button key={x.id ?? 0} className={value === x.id ? 'on' : ''} onClick={() => set(x.id)}>{x.name}<br /><small>{fmt(label === 'اللبن' ? priceOf(x.id, sweet) : priceOf(milkId, x.id))} ج</small></button>)}
      </div>
    </div>
  );
  return (
    <Modal title={card.name} onClose={onClose}>
      {card.sizes && (
        <div>
          <h3>الحجم</h3>
          <div className="chips sizes">{card.sizes.map((s) => <button key={s.id} className={s.id === size ? 'on' : ''} aria-pressed={s.id === size} onClick={() => setSize(s.id)}>{lang === 'en' && s.sizeEn ? <span data-keep="1">{s.sizeEn}</span> : s.size}<br /><small>{fmt(priceOf(s.hasMilk ? milkId : null, s.sweet ? sweet : null, s))} ج</small></button>)}</div>
        </div>
      )}
      <div className="parts-box"><h3>المكونات</h3><p>{parts.length ? parts.map((x) => (lang === 'en' && x.nameEn) || x.name).join(lang === 'en' ? ', ' : '، ') : 'لسه مفيش مكونات مكتوبة في وصفته'}</p></div>
      {product.hasMilk && chips('اللبن', milks, milkId, setMilk)}
      {product.sweet && !!levels.length && (
        <div>
          <h3>درجة التحلية</h3>
          <div className="chips">{levels.map((l) => <button key={l.id} className={level === l.id ? 'on' : ''} aria-pressed={level === l.id} onClick={() => setLevel(l.id)}>{lang === 'en' && l.nameEn ? <span data-keep="1">{l.nameEn}</span> : l.name}</button>)}</div>
        </div>
      )}
      {product.sweet && !none && sweets.length > 0 && chips('نوع التحلية', [{ id: null, name: product.sweet.name }, ...sweets], sweetenerId, setSweetener)}
      {!!plus.length && <div><h3>إضافات</h3><AddonPicker list={plus} value={more} onChange={setMore} name={(a) => (lang === 'en' && a.nameEn ? <span data-keep="1">{a.nameEn}</span> : short(a.name))} /></div>}
      <Field label="ملاحظة للمطبخ" value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="primary big" autoFocus onClick={() => onAdd(product.id, { milkId, sweetenerId: sweet, sweetLevel: level, note: note.trim() || null, addons: pickedAddons(more) })}>{`اطلب — ${fmt(priceOf(milkId, sweet) + addonsPrice(plus, more))} ج`}</button>
    </Modal>
  );
}

// نفس حساب السيرفر للخدمة والضريبة
const chargesOf = (rates, type, net) => {
  const service = net > 0 && rates.service && (type === 'صالة' || rates.serviceTakeaway) ? Math.round(net * rates.service) / 100 : 0;
  const tax = net > 0 && rates.tax ? Math.round((net + (rates.taxOnService ? service : 0)) * rates.tax) / 100 : 0;
  return { service, tax };
};

// إضافات على الأوردر نفسه من غير صنف، زي خدمة الواي فاي. كل دوسة بتضيف واحدة
function ExtrasModal({ order, list, onAdd, onClose }) {
  const count = (id) => order.items.filter((i) => i.product_id === id && !i.for_item).reduce((s, i) => s + i.qty, 0);
  return (
    <Modal title={`إضافات على أوردر #${order.id}`} onClose={onClose}>
      <div className="addons">
        {list.map((a) => (
          <div key={a.id} className={count(a.id) ? 'addon on' : 'addon'}>
            <button type="button" onClick={() => onAdd(a)}><b>{short(a.name)}</b><small>{fmt(a.price)} ج{count(a.id) ? ` · على الأوردر ${count(a.id)}` : ''}</small></button>
          </div>
        ))}
      </div>
      <p className="muted-line">دي بتتحسب لوحدها على الأوردر. إضافة مشروب معين بتتختار وإنت بتضيف المشروب نفسه.</p>
      <button className="primary big" onClick={onClose}>تم</button>
    </Modal>
  );
}

// منتج اسبيشيال: حاجة معمولة مخصوص للأوردر ده (تورتة مثلاً) ومش في المنيو
function SpecialModal({ order, onAdd, onClose }) {
  const [f, setF] = useState({ name: '', price: '', cost: '', qty: '1', note: '' });
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const earn = (Number(f.price) - Number(f.cost)) * (Number(f.qty) || 0);
  return (
    <Modal title={`منتج اسبيشيال على أوردر #${order.id}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onAdd({ ...f, qty: Number(f.qty) }); }}>
        <Field label="اسم المنتج" required autoFocus value={f.name} onChange={set('name')} placeholder="مثلاً: تورتة شوكولاتة 12 فرد" />
        <Field label="سعر البيع للعميل" type="number" min="0.01" step="any" required value={f.price} onChange={set('price')} />
        <Field label="سعر التوريد (اتكلف علينا كام)" type="number" min="0" step="any" required value={f.cost} onChange={set('cost')} />
        <Field label="الكمية" type="number" min="1" max="999" step="1" required value={f.qty} onChange={set('qty')} />
        <Field label="ملاحظة" value={f.note} onChange={set('note')} />
        {f.price !== '' && f.cost !== '' && <p className={earn < 0 ? 'warn-line' : 'muted-line'}>{earn < 0 ? 'خسارة' : 'المكسب'} {fmt(Math.abs(earn))} ج</p>}
        <p className="muted-line">بيظهر للعميل على الفاتورة باسمه وسعره وجنبه «اسبيشيال»، ومش بيظهر في منيو الموبايل. سعر التوريد للتقارير بس.</p>
        <button className="primary big">ضيفه على الحساب</button>
      </form>
    </Modal>
  );
}

// الخصم بيتسجل على الأوردر نفسه، فالورقة المطبوعة والدفع نفس الرقم
function DiscountModal({ order, onSave, onClose }) {
  const [mode, setMode] = useState(order.discount > 0 && !order.discount_pct ? 'ج' : '%');
  const [value, setValue] = useState(order.discount > 0 ? String(order.discount_pct || order.discount) : '');
  const [reason, setReason] = useState(order.discount_reason || '');
  const off = mode === '%' ? Math.round(order.subtotal * Math.min(100, Number(value) || 0)) / 100 : Number(value) || 0;
  const submit = (e) => { e.preventDefault(); onSave({ ...(mode === '%' ? { discountPct: value } : { discount: value }), reason }); };
  return (
    <Modal title={`خصم على أوردر #${order.id}`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="row">
          <Field label={mode === '%' ? 'خصم (% من الفاتورة)' : 'خصم (ج)'} type="number" min="0" max={mode === '%' ? 100 : order.subtotal} step="any" required autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
          <div className="chips">{['%', 'ج'].map((m) => <button type="button" key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m}</button>)}</div>
        </div>
        <Field label="سبب الخصم (لازم)" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثلاً: عميل دايم، اعتذار عن تأخير" />
        <p className="muted-line">الأصناف {fmt(order.subtotal)} ج − خصم {fmt(off)} ج = {fmt(order.subtotal - off)} ج{order.event_fee > 0 ? '. الخصم على الأصناف بس، من غير رسوم الحجز' : ''}</p>
        <div className="row">
          <button className="primary big">حفظ الخصم</button>
          {order.discount > 0 && <button type="button" className="danger" onClick={() => onSave({})}>شيل الخصم</button>}
        </div>
      </form>
    </Modal>
  );
}
// الحساب اتغير بعد ما اتطبع للعميل
const stale = (order) => order.billed && order.billed_total !== null && order.billed_total !== order.due;

const CREDIT = 'آجل';
function PayModal({ order, methods, rates, canDiscount, hospOpen, onDiscount, onPack, onPay, onRequestHosp, onEvent, onClose }) {
  const { run, user } = useUi();
  const [amounts, setAmounts] = useState({}); // مبلغ كل طريقة، ومعاهم الآجل
  const [customer, setCustomer] = useState(null); // العميل اللي الآجل هيتكتب عليه
  const [choosing, setChoosing] = useState(false);
  const [proofs, setProofs] = useState({});
  const [asked, setAsked] = useState({}); // الكود اتفتح لأنهي طريقة
  // ضيافة العاملين: رصيد كل موظف على قد أيام شغله
  const [staff, setStaff] = useState(null);
  const [events, setEvents] = useState(null); // الحجوزات اللي ممكن تتضاف على الفاتورة
  const bill = (eventId) => run(async () => { await onEvent(eventId); setEvents(null); setAmounts({}); });
  // لو اتختار موظف: رصيده يغطي من الحساب، والباقي بيتدفع عادي
  const [picked, setPicked] = useState(null);
  const covered = picked ? Math.min(order.subtotal, picked.remaining) : 0;
  const off = picked ? 0 : order.discount || 0;
  const net = Math.round((order.subtotal - covered - off) * 100) / 100;
  const event = order.event?.main ? order.event : null;
  const fee = event?.fee || 0;
  const { service, tax } = chargesOf(rates, order.type, Math.round((net + (rates.eventTaxed ? fee : 0)) * 100) / 100);
  const gross = Math.round((net + fee + service + tax) * 100) / 100;
  // الديبوزيت اتدفع وقت الحجز، فبيتحصّل الباقي بس
  const deposit = event?.deposit || 0;
  const total = Math.round((gross - deposit) * 100) / 100;
  const credit = customer ? Number(amounts[CREDIT]) || 0 : 0;
  const paid = methods.reduce((s, m) => s + (Number(amounts[m]) || 0), 0) + credit;
  const rest = Math.round((total - paid) * 100) / 100;
  // الكاش لو زاد عن المطلوب بيتسجل المطلوب بس والباقي بيرجع للعميل
  const change = rest < 0 && -rest <= (Number(amounts['كاش']) || 0) ? -rest : 0;
  const payments = methods.map((m) => ({ method: m, amount: (Number(amounts[m]) || 0) - (m === 'كاش' ? change : 0), photo: proofs[m] || undefined }));
  const data = { payments, ...(credit > 0 ? { customerId: customer.id, credit } : {}) };
  // الآجل بياخد اللي لسه مدفوعش، أو الحساب كله لو مفيش حاجة اتكتبت
  const pick = (c) => { const left = Math.round((total - (paid - credit)) * 100) / 100; setCustomer(c); setChoosing(false); setAmounts(left > 0 ? { ...amounts, [CREDIT]: String(left) } : { [CREDIT]: String(total) }); };
  return (
    <Modal title={`تسجيل دفع أوردر #${order.id}`} onClose={onClose}>
      {picked && <div className="total">ضيافة {picked.name}: {fmt(covered)} ج من الحساب <button onClick={() => { setPicked(null); setAmounts({}); }}>إلغاء</button></div>}
      {(service > 0 || tax > 0) && <div className="muted-line">حساب الأوردر {fmt(net)}{service > 0 && ` + خدمة ${fmt(service)}`}{tax > 0 && ` + ضريبة ${fmt(tax)}`}</div>}
      {event && (
        <div className="event-fee">
          <div className="line"><span>رسوم حجز ومناسبات — {event.kind} ({event.customer})</span><b>{fmt(event.base)} ج</b></div>
          {event.gap > 0 && <div className="line"><span>فرق المينيمم تشارج ({event.guests} فرد)</span><b>{fmt(event.gap)} ج</b></div>}
          {deposit > 0 && <><div className="line"><span>إجمالي الحساب</span><b>{fmt(gross)} ج</b></div><div className="line"><span>مدفوع ديبوزيت وقت الحجز</span><b>−{fmt(deposit)} ج</b></div></>}
          {event.note && <p className="muted-line">الاتفاق: {event.note}</p>}
          <button onClick={() => bill(null)}>شيل رسوم الحجز</button>
        </div>
      )}
      <div className="total">المطلوب: {fmt(total)} ج</div>
      {rates.noRate?.map((name) => <p key={name} className="warn-line">{`${name} مفتوحة من غير نسبة، فمش محسوبة على العميل. النسبة تتكتب من الإعدادات ← الضريبة والخدمة.`}</p>)}
      {stale(order) && !picked && <p className="warn-line">الحساب اتغيّر بعد الطباعة: المطبوع {fmt(order.billed_total)} ج. اطبع الحساب للعميل تاني قبل الدفع.</p>}
      {!picked && off > 0 && <div className="line"><span>الخصم{order.discount_pct ? ` ${order.discount_pct}%` : ''} — {order.discount_reason}</span><b>{fmt(off)} ج</b></div>}
      {canDiscount && !picked && order.items.length > 0 && <button onClick={() => { setAmounts({}); onDiscount(); }}>{off > 0 ? 'تعديل الخصم' : 'الخصم'}</button>}
      {order.type === 'صالة' && order.items.length > 0 && !order.items.some((i) => i.pack_id) && <div className="notice pack-ask"><span>اسأل العميل: تحب نغلف لحضرتك الباقي؟</span><button onClick={onPack}>تغليف</button></div>}
      {methods.map((m) => (
        <div className="pay-row" key={m}>
          <button onClick={() => { setAmounts({ [m]: String(total) }); if (total > 0) setAsked({ [m]: Date.now() }); }}>{m} (الكل)</button>
          <input type="number" min="0" value={amounts[m] ?? ''} onChange={(e) => setAmounts({ ...amounts, [m]: e.target.value })} onBlur={(e) => { if (Number(e.target.value) > 0 && !asked[m]) setAsked({ ...asked, [m]: Date.now() }); }} />
          {m !== 'كاش' && Number(amounts[m]) > 0 && <PayProof method={m} auto={asked[m] || false} value={proofs[m]} onChange={(v) => setProofs({ ...proofs, [m]: v })} />}
        </div>
      ))}
      {can(user, 'credit') && total > 0 && !choosing && (
        <div className="pay-row">
          <button onClick={() => setChoosing(true)}>{customer ? `آجل على ${customer.name}` : 'آجل على عميل'}</button>
          {customer && <input type="number" min="0" aria-label="مبلغ الآجل" value={amounts[CREDIT] ?? ''} onChange={(e) => setAmounts({ ...amounts, [CREDIT]: e.target.value })} />}
        </div>
      )}
      {choosing && <CustomerPicker onPick={pick} onClose={() => setChoosing(false)} />}
      {credit > 0 && <p className="muted-line">{customer.balance > 0 ? `عليه ${fmt(customer.balance)} ج من قبل كده، وهيبقى عليه ${fmt(customer.balance + credit)} ج. ` : ''}التحصيل من «حسابات العملاء (الآجل)» أو من شاشة الدرج.</p>}
      <div className="total">{change ? `الباقي للعميل: ${fmt(change)} ج` : `المتبقي: ${fmt(rest)} ج`}</div>
      <div className="row">
        <button className="primary" disabled={rest !== 0 && !change} onClick={() => onPay(picked ? { staffId: picked.id, ...data } : data)}>{credit > 0 && credit >= total ? 'تسجيل آجل' : 'تم الدفع'}</button>
        {canDiscount ? <button onClick={() => onPay({ hospitality: true })}>ضيافة</button> : hospOpen && <button onClick={onRequestHosp}>طلب ضيافة (بموافقة المدير)</button>}
        <button onClick={() => run(async () => setStaff(await call('staffAllowances')))}>ضيافة عاملين</button>
        {order.items.length > 0 && <button onClick={onPack}>تغليف</button>}
        {!event && !user.closed?.includes('events') && <button onClick={() => run(async () => setEvents(await call('billableEvents')))}>الحجوزات والمناسبات</button>}
      </div>
      {events && (
        <div className="card">
          <h3>ضيف رسوم حجز على الفاتورة</h3>
          {events.map((e) => (
            <div className="pay-row" key={e.id}>
              <button disabled={!!e.orderId} onClick={() => bill(e.id)}>{e.kind} — {e.customer}</button>
              <span>{fmt(e.fee)} ج{e.deposit > 0 ? ` (ديبوزيت ${fmt(e.deposit)})` : ''} <small>({e.starts}، ترابيزات {e.tables.join('، ')}، {e.guests} فرد{e.orderId ? ` — متضافة على أوردر #${e.orderId}` : ''})</small></span>
            </div>
          ))}
          {!events.length && <p>مفيش حجوزات مستنية حساب — سجّل الحجز الأول من «الحجوزات والمناسبات»</p>}
        </div>
      )}
      {staff && (
        <div className="card">
          <h3>ضيافة أثناء أيام العمل — مين؟</h3>
          {staff.map((s) => (
            <div className="pay-row" key={s.id}>
              <button disabled={!(s.remaining > 0)} onClick={() => { setPicked(s); setStaff(null); setAmounts({}); }}>{s.name}</button>
              <span className={s.remaining < order.subtotal ? 'warn' : ''}>رصيده {fmt(s.remaining)} ج{s.remaining < order.subtotal ? ` — والباقي ${fmt(order.subtotal - s.remaining)} ج يتدفع` : ''} <small>({s.days} يوم شغل × {fmt(s.monthly / 30)} − اتصرف {fmt(s.used)})</small></span>
            </div>
          ))}
          {!staff.length && <p>مفيش موظفين ليهم ضيافة — شؤون العاملين تحددها من ملف الموظف</p>}
        </div>
      )}
    </Modal>
  );
}

// الأوردر المفتوح في العمود الجانبي وهو مفيش أوردر مختار: يبان فيه إيه وعليه كام من غير ما يتفتح
function OpenOrder({ o, onOpen }) {
  const items = o.items.filter((i) => !i.for_item && !i.pack_id);
  const waiting = o.items.some((i) => !i.sent);
  return (
    <button type="button" className="open-order" onClick={onOpen}>
      <b>{o.table_no ? `ترابيزة ${o.table_no}` : `تيك أواي #${o.id}`}</b><b>{fmt(o.due ?? o.subtotal)} ج</b>
      <span>{items.length ? items.map((i) => `${i.qty} × ${i.name}`).join('، ') : 'لسه مفيش طلبات'}</span>
      <small>{[o.waiter, o.billed ? '🧾 مستني الدفع' : '', o.guest ? '📱 طلب العميل' : '', items.length && waiting ? 'في أصناف لسه متبعتتش للمطبخ' : ''].filter(Boolean).join(' · ')}</small>
    </button>
  );
}

export default function Pos() {
  const { run, toast, prompt, user, conn } = useUi();
  const [menu, setMenu] = useState(null);
  const [open, setOpen] = useState([]);
  const [order, setOrder] = useState(null);
  const [category, setCategory] = useState(null);
  const [search, setSearch] = useState('');
  const [picking, setPicking] = useState(null);
  const [paying, setPaying] = useState(false);
  const [history, setHistory] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [held, setHeld] = useState(null);
  const [waiters, setWaiters] = useState([]);
  const [tableCount, setTableCount] = useState(20);
  const guestItems = useRef(null);
  const [requests, setRequests] = useState([]); // طلبات من باقة الموبايل مستنية الموافقة
  const lastRequest = useRef(0);
  const canGuests = can(user, 'guest_orders');
  const loadRequests = async () => {
    if (!canGuests) return;
    const rows = await call('guestRequests');
    const last = rows.at(-1)?.id || 0;
    if (last > lastRequest.current) { lastRequest.current = last; window.dispatchEvent(new Event('alerts-now')); }
    setRequests(same(rows));
  };
  const [choosing, setChoosing] = useState(null); // { tableNo } أو { orderId }
  const [seating, setSeating] = useState(null); // { waiter } قلب التيك أواي لترابيزة
  const [wasting, setWasting] = useState(null); // صنف من الأوردر
  const [discounting, setDiscounting] = useState(false);
  const [wasteForm, setWasteForm] = useState(false);
  const [special, setSpecial] = useState(false);
  const [extras, setExtras] = useState(false);
  const [packing, setPacking] = useState(null); // رقم الأوردر
  const [eventsForm, setEventsForm] = useState(false);
  const [booked, setBooked] = useState([]); // حجوزات النهارده على الترابيزات

  const reload = async () => { await loadRequests(); setOpen(await call('openOrders')); setBooked(await call('eventsToday')); };
  useEffect(() => {
    run(async () => {
      setMenu(await call('menu'));
      setWaiters(await call('waiters'));
      setTableCount(Number((await call('settings')).tableCount) || 20);
      await reload();
    });
  }, []);
  // أوردرات التابلت تظهر عند الكاشير من غير ما يعمل حاجة
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const rows = await call('openOrders');
        setBooked(same(await call('eventsToday')));
        await loadRequests();
        // تنبيه الكاشير لما العميل يطلب من موبايله
        const count = rows.filter((o) => o.guest).reduce((s, o) => s + o.items.length, 0);
        if (guestItems.current !== null && count > guestItems.current && (!['main', 'tablet'].includes(conn?.mode) || !can(user, 'pay'))) toast('📱 طلب جديد من العميل');
        guestItems.current = count;
        setOpen(same(rows));
        setOrder((current) => current && same(rows.find((o) => o.id === current.id) ?? null)(current));
      } catch { /* هيحاول تاني بعد شوية */ }
    }, conn?.mode === 'remote' ? 12000 : 3000);
    return () => clearInterval(timer);
  }, []);
  if (!menu) return <Loader />;

  const active = menu.products.filter((p) => p.active);
  const categories = [...new Set(active.map((p) => p.category))];
  const current = category ?? categories[0];
  const shown = active.filter((p) => (search ? matches(`${p.name} ${p.name_en || ''} ${(p.sizes || []).map((s) => `${s.name} ${s.size}`).join(' ')}`, search) : p.category === current));

  const act = (fn) => run(async () => { await fn(); await reload(); });
  const bookingOf = (tableNo) => booked.find((e) => e.tables.includes(tableNo));
  const start = (type, tableNo, waiter) => act(async () => { const b = bookingOf(tableNo); setOrder(await call('newOrder', { type, tableNo, waiter, eventId: b?.now ? b.id : undefined })); setChoosing(null); });
  const openTable = async (tableNo) => {
    const b = bookingOf(tableNo);
    // الترابيزة المحجوزة بتتفتح لصاحب الحجز بس
    const free = Array.from({ length: tableCount }, (_, i) => i + 1).filter((t) => !openByTable[t] && !bookingOf(t));
    if (b?.now && !openByTable[tableNo] && !(await prompt(`ترابيزة ${tableNo} محجوزة لـ ${b.customer} (${b.kind}) من ${b.from} لـ ${b.to}. لو عميل تاني، ${free.length ? `المتاح: ${free.join('، ')}` : 'مفيش ترابيزات فاضية'}. تأكيد = تفتحها لصاحب الحجز`, false))) return;
    pickTable(tableNo);
  };
  const pickTable = (tableNo) => (openByTable[tableNo] || !waiters.length || user.role === 'waiter' ? start('صالة', tableNo) : setChoosing({ tableNo }));
  const chooseWaiter = (name) => (choosing.tableNo
    ? start('صالة', choosing.tableNo, name)
    : act(async () => { setOrder(await call('setWaiter', { orderId: choosing.orderId, waiter: name })); setChoosing(null); }));
  const add = (productId, options) => act(async () => {
    setOrder(await call('addItem', { orderId: order.id, productId, ...options }));
    setPicking(null);
  });
  const pick = (p) => (menu.showParts || p.hasMilk || p.sweet || p.sizes || p.addons?.length ? setPicking(p) : add(p.id, {}));
  // الإضافات اللي ليها سعر بتتباع لوحدها على الأوردر
  const loose = (menu.addons || []).filter((a) => a.price > 0);

  const changeQty = async (item, qty) => {
    let reason;
    if (item.sent && qty < item.qty && !item.pack_id) {
      reason = await prompt('سبب الإلغاء');
      if (!reason) return;
    }
    act(async () => {
      const result = await call('setQty', { itemId: item.id, qty, reason });
      setOrder(result.order);
      if (result.voided) await call('print', { kind: 'void', orderId: order.id, items: result.ticket?.length ? result.ticket : [result.voided] });
    });
  };

  const sendKitchen = () => act(async () => {
    const { order: updated, items, printError } = await call('sendKitchen', { orderId: order.id });
    setOrder(updated);
    await call('print', { kind: 'kitchen', orderId: order.id, items });
    toast(printError ? 'اتسجل بس التيكت متطبعش — بلّغ الكاشير' : 'اتبعت للمطبخ', printError);
  });

  // الضيافة من الكاشير: طلب بيستنى موافقة المدير أو صاحب الكافيه والأوردر بيفضل معلق
  const requestHosp = async () => {
    const reason = await prompt(`سبب الضيافة على أوردر #${order.id}`);
    if (!reason) return;
    act(async () => { await call('requestHospitality', { orderId: order.id, reason }); setPaying(false); setOrder(null); toast(takeaway(order) ? 'الطلب راح للمدير — المبلغ معلق على الكاشير لحد القرار' : 'الطلب راح للمدير — الترابيزة فضيت والمبلغ معلق على الكاشير لحد القرار'); });
  };
  const decideHosp = async (approve) => {
    const note = approve ? '' : await prompt('سبب الرفض');
    if (!approve && !note) return;
    act(async () => { const r = await call('decideHospitality', { orderId: order.id, approve, note }); setOrder(approve ? null : r); toast(approve ? 'اتعملت ضيافة' : 'اترفضت'); });
  };
  const decideHeld = async (o, approve) => {
    const note = approve ? '' : await prompt('سبب الرفض');
    if (!approve && !note) return;
    act(async () => { await call('decideHospitality', { orderId: o.id, approve, note }); setHeld(await call('hospitalityRequests')); toast(approve ? 'اتعملت ضيافة' : 'اترفضت — رجع أوردر مفتوح للكاشير'); });
  };
  const pay = (data) => act(async () => {
    // الأصناف اللي لسه متبعتتش (تيك أواي) تتطبع للمطبخ مع الدفع
    const unsent = order.items.filter((i) => !i.sent);
    const paid = await call('pay', { orderId: order.id, ...data });
    setPaying(false);
    setOrder(null);
    if (unsent.length) await call('print', { kind: 'kitchen', orderId: paid.id, items: unsent });
    toast(paid.credit > 0 ? `اتسجل ${fmt(paid.credit)} ج آجل على ${paid.customer} — أوردر #${paid.id}` : `اتسجل دفع أوردر #${paid.id}`);
  });

  const decideGuest = (r, ok) => act(async () => {
    const out = await decideRequest(r, ok, { prompt, toast });
    if (!out) return;
    setRequests((rows) => rows.filter((x) => x.id !== r.id));
    if (guestItems.current !== null && ok) guestItems.current += r.items.reduce((s, i) => s + 1 + (i.addons?.length || 0), 0);
  });

  const takeaway = (o) => o.type === 'تيك أواي';
  // تيك أواي قعد: الأوردر كله بيبقى صالة، والمطبخ بياخد تيكت لو كان بدأ فيه
  const toTable = (tableNo) => act(async () => {
    const r = await call('toTable', { orderId: order.id, tableNo, waiter: seating.waiter });
    setSeating(null);
    setOrder(r.order);
    toast(`الأوردر بقى على ترابيزة ${tableNo}`);
    if (r.items.length) await call('print', { kind: 'kitchen', orderId: r.order.id, items: r.items });
  });
  const cancel = async (id, away) => {
    const reason = await prompt(away ? `سبب إلغاء أوردر التيك أواي #${id}` : `سبب إلغاء الأوردر #${id}`);
    if (!reason) return;
    act(async () => {
      const full = await call('order', { id });
      await call('cancelOrder', { orderId: id, reason });
      const sent = full.items.filter((i) => i.sent);
      if (full.status === 'open' && sent.length) await call('print', { kind: 'void', orderId: id, items: sent });
      if (order?.id === id) setOrder(null);
      if (history) setHistory(await call('recentOrders'));
    });
  };

  // الإضافة عددها على قد عدد صنفها
  const stepOf = (i) => (i.for_item ? order.items.find((x) => x.id === i.for_item)?.qty || 1 : 1);
  const isManager = can(user, 'manage');
  const canCancel = can(user, 'cancel');
  const canDiscount = can(user, 'discount');
  const canWaste = can(user, 'waste_add');
  // اللي ملوش تحصيل (زي الويتر) بياخد الطلبات بس
  const isWaiter = !can(user, 'pay');
  const openByTable = Object.fromEntries(open.filter((o) => o.table_no).map((o) => [o.table_no, o]));

  return (
    <div className="pos">
      <section className="board">
        {requests.map((r) => <RequestCard key={r.id} r={r} onDecide={decideGuest} />)}
        {!order ? (
          <>
            <div className="row">
              <button className="primary big" onClick={() => start('تيك أواي')}>+ تيك أواي</button>
              {!isWaiter && <button onClick={() => run(async () => setHistory(await call('recentOrders')))}>الأوردرات السابقة</button>}
              {canDiscount && <button onClick={() => run(async () => setHeld(await call('hospitalityRequests')))}>ضيافة معلقة</button>}
              {canWaste && <button onClick={() => setWasteForm(true)}>هالك</button>}
              {can(user, 'events') && <button onClick={() => setEventsForm(true)}>الحجوزات والمناسبات</button>}
            </div>
            <h3>الصالة</h3>
            <div className="tables">
              {Array.from({ length: tableCount }, (_, i) => i + 1).map((t) => (
                <button key={t} className={openByTable[t] ? 'busy' : bookingOf(t)?.now ? 'booked' : ''} onClick={() => openTable(t)}>
                  <b>{t}</b><small>{openByTable[t] ? `${fmt(openByTable[t].due ?? openByTable[t].subtotal)} ج` : bookingOf(t)?.now ? 'محجوزة' : 'فاضية'}</small>
                  {bookingOf(t) && <small>📅 {bookingOf(t).from}–{bookingOf(t).to} {bookingOf(t).customer}</small>}
                  {openByTable[t]?.waiter && <small>{openByTable[t].waiter}</small>}
                  {!!openByTable[t]?.billed && <small>🧾 مستني الدفع</small>}
                  {!!openByTable[t]?.guest && <small>📱 طلب العميل</small>}
                </button>
              ))}
            </div>
            <h3>تيك أواي مفتوح</h3>
            <div className="chips">
              {open.filter((o) => !o.table_no).map((o) => <button key={o.id} onClick={() => setOrder(o)}>#{o.id} — {fmt(o.due ?? o.subtotal)} ج</button>)}
            </div>
          </>
        ) : (
          <>
            <div className="row">
              <button data-esc="1" onClick={() => { setOrder(null); setSearch(''); }}>→ الترابيزات</button>
              <input placeholder="بحث عن صنف" value={search} onChange={(e) => setSearch(e.target.value)} />
              {!!loose.length && <button onClick={() => setExtras(true)}>+ إضافات</button>}
              {can(user, 'special') && <button onClick={() => setSpecial(true)}>+ منتج اسبيشيال</button>}
            </div>
            {menu.rise?.since && <p className="muted-line">أحدث تسعير بتاريخ {menu.rise.since}</p>}
            <div className="chips">
              {categories.map((c) => <button key={c} className={c === current && !search ? 'on' : ''} onClick={() => { setCategory(c); setSearch(''); }}>{c}</button>)}
            </div>
            <div className="products">
              {shown.map((p) => (
                <button key={p.id} disabled={!p.price} onClick={() => pick(p)}>
                  <b>{p.name}</b>{p.name_en && <small dir="ltr" data-keep="1">{p.name_en}</small>}{search && <small className="tag">{p.category}</small>}<small>{p.price ? `${p.sizes ? 'من ' : ''}${fmt(p.shown ?? p.price)} ج` : 'من غير سعر'}</small>
                </button>
              ))}
            </div>
            {(menu.rates.service > 0 || menu.rates.tax > 0) && <p className="muted-line">الأسعار غير شاملة الضريبة والخدمة</p>}
            {!active.length && <p>المنيو فاضي — المدير يستورده من الإعدادات.</p>}
          </>
        )}
      </section>

      <aside className={order ? 'ticket' : 'ticket idle'}>
        {!order ? (
          <>
            <p>اختار ترابيزة أو تيك أواي</p>
            {open.length > 0 && <h2>{`الأوردرات المفتوحة (${open.length})`}</h2>}
            <div className="open-list">{open.map((o) => <OpenOrder key={o.id} o={o} onOpen={() => setOrder(o)} />)}</div>
          </>
        ) : (
          <>
            <div className="ticket-head">
            <h2>#{order.id} — {order.table_no ? `ترابيزة ${order.table_no}` : 'تيك أواي'}</h2>
            {!!order.guest && <div className="notice">طلب من العميل</div>}
            {takeaway(order) && !isWaiter && <button onClick={() => setSeating({ waiter: order.waiter || '' })}>قلبه ترابيزة</button>}
            {waiters.length > 0 && !isWaiter && <button onClick={() => setChoosing({ orderId: order.id })}>الويتر: {order.waiter || 'اختار'}</button>}
            </div>
            <ul>
              {order.items.map((i) => { const step = stepOf(i); return (
                <li key={i.id} className={`${i.sent ? 'sent' : ''}${i.for_item ? ' plus' : ''}`}>
                  <div>{i.for_item ? <>+ {short(i.name)}</> : i.pack_id ? i.name : <b>{i.name}</b>}<small>{[i.options, i.note, i.packed > 0 ? `اتغلف ${i.packed}` : '', i.sent ? 'في المطبخ' : ''].filter(Boolean).join(' · ')}</small></div>
                  <div className="qty">
                    <button onClick={() => changeQty(i, i.qty - step)}>−</button>
                    <span>{i.qty}</span>
                    <button disabled={!!i.sent || (!!i.for_item && i.qty >= step * 5)} onClick={() => changeQty(i, i.qty + step)}>+</button>
                    {canWaste && !!i.sent && !i.pack_id && !i.for_item && <button className="danger" title="هالك" onClick={() => setWasting(i)}>هالك</button>}
                  </div>
                  <span>{i.for_item && !i.price ? 'مجانا' : fmt(i.price * i.qty)}</span>
                </li>
              ); })}
            </ul>
            {order.auto_pack?.length > 0 && <div className="muted-line">تغليف تلقائي: {order.auto_pack.map((p) => `${p.name} × ${fmt(p.qty)}`).join('، ')}</div>}
            {(order.service > 0 || order.tax > 0) && <div className="muted-line">خدمة {fmt(order.service)} · ضريبة {fmt(order.tax)}</div>}
            {order.hosp_status === 'pending' && (
              <div className="warn-line">ضيافة معلقة ({order.hosp_reason}) — طلبها {order.hosp_by}
                {canDiscount && <> <button className="primary" onClick={() => decideHosp(true)}>موافقة</button> <button className="danger" onClick={() => decideHosp(false)}>رفض</button></>}
              </div>
            )}
            {order.hosp_status === 'rejected' && <div className="warn-line">{order.hosp_reason}</div>}
            {order.event && <div className="muted-line">📅 {order.event.kind} — {order.event.customer}{order.event_fee > 0 ? `: رسوم ${fmt(order.event_fee)} ج` : ''}</div>}
            {order.discount > 0 && <div className="line"><span>الخصم{order.discount_pct ? ` ${order.discount_pct}%` : ''} — {order.discount_reason}</span><b>−{fmt(order.discount)} ج</b></div>}
            {order.deposit > 0 && <div className="line"><span>مدفوع ديبوزيت</span><b>−{fmt(order.deposit)} ج</b></div>}
            <div className="total">{order.deposit > 0 ? 'الباقي' : 'الإجمالي'}: {fmt(order.due ?? order.subtotal)} ج</div>
            {stale(order) && <p className="warn-line">الحساب اتغيّر بعد الطباعة (المطبوع {fmt(order.billed_total)} ج) — اطبعه تاني</p>}
            <div className="ticket-tools">
              {canDiscount && order.items.length > 0 && <button onClick={() => setDiscounting(true)}>{order.discount > 0 ? 'تعديل الخصم' : 'الخصم'}</button>}
              {!isWaiter && order.items.length > 0 && <button onClick={() => setPacking(order.id)}>تغليف</button>}
              {!isWaiter && order.items.some((i) => i.sent) && (
                <button onClick={() => run(() => call('print', { kind: 'kitchen', orderId: order.id, items: order.items.filter((i) => i.sent) }))}>إعادة طباعة تيكت المطبخ</button>
              )}
              {canCancel && (order.items.length > 0 || !takeaway(order)) && <button className="danger" onClick={() => cancel(order.id, takeaway(order))}>{takeaway(order) ? 'إلغاء أوردر التيك أواي' : 'إلغاء الأوردر'}</button>}
            </div>
            {!order.items.length && <button className="danger big" onClick={() => act(async () => { await call('closeEmptyOrder', { orderId: order.id }); setOrder(null); toast(takeaway(order) ? 'أوردر التيك أواي اتلغى' : 'الترابيزة اتقفلت'); })}>{takeaway(order) ? 'إلغاء أوردر التيك أواي (من غير طلب)' : 'إغلاق الترابيزة (من غير طلب)'}</button>}
            <div className="ticket-main">
              <button disabled={!order.items.some((i) => !i.sent)} onClick={sendKitchen}>إرسال للمطبخ</button>
              {!isWaiter && <button className="big" disabled={!order.items.length && !order.event_fee} onClick={() => act(async () => { await call('print', { kind: 'customer', orderId: order.id }); setOrder(await call('order', { id: order.id })); })}>طباعة الحساب للعميل</button>}
              {!isWaiter && <button className="primary big" onClick={() => act(async () => { setOrder(await call('order', { id: order.id })); setPaying(true); })}>تسجيل الدفع</button>}
            </div>
          </>
        )}
      </aside>

      {choosing && (
        <Modal title={choosing.tableNo ? `ترابيزة ${choosing.tableNo} — مين الويتر؟` : 'مين الويتر؟'} onClose={() => setChoosing(null)}>
          <div className="chips">{waiters.map((w) => <button className="big" key={w} onClick={() => chooseWaiter(w)}>{w}</button>)}</div>
        </Modal>
      )}
      {seating && order && (
        <Modal title={`أوردر #${order.id} يقعد على ترابيزة`} onClose={() => setSeating(null)}>
          {waiters.length > 0 && <><h3>الويتر</h3><div className="chips">{waiters.map((w) => <button key={w} className={seating.waiter === w ? 'on' : ''} onClick={() => setSeating({ waiter: w })}>{w}</button>)}</div></>}
          <h3>الترابيزة</h3>
          <div className="tables seat">
            {Array.from({ length: tableCount }, (_, i) => i + 1).map((t) => { const taken = openByTable[t] ? 'عليها أوردر' : bookingOf(t)?.now ? 'محجوزة' : ''; return (
              <button key={t} className={taken ? 'busy' : ''} disabled={!!taken || (waiters.length > 0 && !seating.waiter)} onClick={() => toTable(t)}><b>{t}</b><small>{taken || 'فاضية'}</small></button>
            ); })}
          </div>
          <p className="muted-line">الأوردر بيتحسب صالة: كوباية وطبق داخليين من غير تغليف التيك أواي، والخدمة لو متفعلة للصالة.</p>
        </Modal>
      )}
      {picking && <OptionsModal product={picking} menu={menu} onClose={() => setPicking(null)} onAdd={add} />}
      {extras && order && <ExtrasModal order={order} list={loose} onClose={() => setExtras(false)} onAdd={(a) => act(async () => setOrder(await call('addItem', { orderId: order.id, productId: a.id })))} />}
      {wasting && <WasteItemModal item={wasting} onClose={() => setWasting(null)} onDone={async (r) => {
        setOrder(r.order); setWasting(null); reload();
        if (r.items.length) await call('print', { kind: 'remake', orderId: r.order.id, items: r.items });
        toast(r.charge ? `اتسجل هالك — التحميل على الموظف ${fmt(r.charge)} ج (المرة ${r.nth})` : 'اتسجل هالك');
      }} />}
      {wasteForm && <Modal title="هالك" wide onClose={() => setWasteForm(false)}><WasteForm /></Modal>}
      {eventsForm && <Modal title="الحجوزات والمناسبات" wide onClose={() => { setEventsForm(false); run(reload); }}><EventsForm /></Modal>}
      {paying && <PayModal order={order} methods={menu.methods} rates={order.rates || menu.rates} canDiscount={canDiscount} hospOpen={!user.closed?.includes('discount')} onDiscount={() => setDiscounting(true)} onPack={() => setPacking(order.id)} onClose={() => setPaying(false)} onPay={pay} onRequestHosp={requestHosp} onEvent={async (eventId) => { setOrder(await call('setOrderEvent', { orderId: order.id, eventId })); await reload(); }} />}
      {special && order && <SpecialModal order={order} onClose={() => setSpecial(false)} onAdd={(f) => act(async () => { setOrder(await call('addSpecial', { orderId: order.id, ...f })); setSpecial(false); toast('اتضاف على الحساب'); })} />}
      {discounting && <DiscountModal order={order} onClose={() => setDiscounting(false)} onSave={(data) => act(async () => { setOrder(await call('setOrderDiscount', { orderId: order.id, ...data })); setDiscounting(false); })} />}
      {packing && <PackModal orderId={packing} onClose={() => setPacking(null)} onDone={(r) => { setPacking(null); if (order?.id === r.order.id) setOrder(r.order); run(reload); }} />}
      {invoice && <InvoiceView id={invoice} onClose={() => setInvoice(null)} />}
      {held && (
        <Modal title="ضيافة معلقة" wide onClose={() => setHeld(null)}>
          <table>
            <thead><tr><th>#</th><th>الترابيزة</th><th>المبلغ</th><th>السبب</th><th>طلبها</th><th /></tr></thead>
            <tbody>
              {held.map((o) => (
                <tr key={o.id}><td>{o.id}</td><td>{o.table_no || 'تيك أواي'}</td><td>{fmt(o.due)}</td><td>{o.hosp_reason}</td><td>{o.hosp_by}</td>
                  <td><button onClick={() => setInvoice(o.id)}>الفاتورة</button> <button className="primary" onClick={() => decideHeld(o, true)}>موافقة</button> <button className="danger" onClick={() => decideHeld(o, false)}>رفض</button></td></tr>
              ))}
            </tbody>
          </table>
          {!held.length && <p>مفيش طلبات معلقة</p>}
        </Modal>
      )}
      {history && (
        <Modal title="الأوردرات السابقة" wide onClose={() => setHistory(null)}>
          <table>
            <thead><tr><th>#</th><th>الوقت</th><th>النوع</th><th>الإجمالي</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {history.map((o) => (
                <tr key={o.id} className="click" onClick={() => setInvoice(o.id)}>
                  <td>{o.id}</td><td>{o.paid_at || o.created_at}</td><td>{o.type}</td><td>{fmt(o.total)}</td>
                  <td>{o.status === 'paid' ? (o.credit > 0 ? `آجل على ${o.customer}` : 'مدفوع') : o.status === 'hosp' ? 'ضيافة معلقة' : 'ملغي'}</td>
                  <td>
                    {o.status === 'paid' && <button onClick={(e) => { e.stopPropagation(); run(() => call('print', { kind: 'customer', orderId: o.id })); }}>إعادة طباعة</button>}
                    {o.status === 'paid' && <button onClick={(e) => { e.stopPropagation(); setPacking(o.id); }}>تغليف</button>}
                    {o.status === 'paid' && isManager && canCancel && <button className="danger" onClick={(e) => { e.stopPropagation(); cancel(o.id, takeaway(o)); }}>إلغاء</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Modal>
      )}
    </div>
  );
}
