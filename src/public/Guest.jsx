// منيو الزبون على موبايله بعد ما يصوّر كود الترابيزة
import { useEffect, useState } from 'react';
import { Modal, fmt, matches } from '../ui';
import { lang } from '../i18n';
import { opened } from '../hello';
import { ask } from './api';
import Review from './Review';
import { AddonPicker, addonsOf, addonsPrice, picked, short } from '../Addons';
import { levelsOf, sweetsOf } from '../sweet';

// كل نص عربي وتحته الإنجليزي علشان الزبون
// الزبون اختار إنجليزي: الإنجليزي لوحده من غير تكرار
const EN = lang === 'en';
const Bi = ({ ar, en }) => (EN && en ? <span data-keep="1">{en}</span> : <>{ar}{en && <small className="en" dir="ltr" data-keep="1">{en}</small>}</>);

// رسالة مكتوبة «عربي / English»: اللي مختار إنجليزي يشوف الإنجليزي بس
const Say = ({ text }) => (EN && text.includes(' / ') ? <span data-keep="1">{text.split(' / ').pop()}</span> : <>{text}</>);

// زرار نداء الويتر: بيفضل "جاي في الطريق" لحد ما حد من الفريق يرد
function CallWaiter({ table, tableKey }) {
  const [state, setState] = useState('idle'); // idle | waiting | coming
  const [error, setError] = useState('');
  useEffect(() => {
    if (state !== 'waiting') return undefined;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try { if (!(await ask('waiterStatus', { table, key: tableKey })).waiting) setState('coming'); } catch { /* هيجرب تاني */ }
    }, 8000);
    return () => clearInterval(timer);
  }, [state]);
  const press = async () => {
    setError('');
    try { await ask('callWaiter', { table, key: tableKey }); setState('waiting'); } catch (e) { setError(e.message); }
  };
  return (
    <>
      <button onClick={press}>🙋 <Bi ar="اطلب الويتر" en="Call the waiter" /></button>
      {error && <div className="notice">{error}</div>}
      {!error && state === 'waiting' && <div className="notice" role="status"><Say text="نادينا الويتر ✔ / We called the waiter" /></div>}
      {!error && state === 'coming' && <div className="notice" role="status"><Say text="الويتر جاي لك دلوقتي / The waiter is on the way" /></div>}
    </>
  );
}

export default function Guest({ table, tableKey }) {
  const [menu, setMenu] = useState(null);
  const [category, setCategory] = useState(null);
  const [cart, setCart] = useState([]);
  const [picking, setPicking] = useState(null);
  const [checkout, setCheckout] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [waiting, setWaiting] = useState([]); // طلبات مستنية موافقة الكاشير
  // كود التيك أواي (رقم صفر) واحد لكل الزباين، فالموبايل نفسه بيفتكر طلباته
  const away = table === 0;
  const mine = () => { try { return JSON.parse(sessionStorage.getItem('away-waiting') || '[]'); } catch { return []; } };
  const keep = (ids) => { try { sessionStorage.setItem('away-waiting', JSON.stringify(ids)); } catch { /* من غير حفظ */ } setWaiting(ids); };

  // إذن تقييم الأوردر: بيفضل على الموبايل حتى بعد ما الحساب يتدفع
  const [ticket, setTicket] = useState(() => { try { return JSON.parse(sessionStorage.getItem('review') || 'null'); } catch { return null; } });
  const [rating, setRating] = useState(false);
  const saveTicket = (next) => { try { if (next) sessionStorage.setItem('review', JSON.stringify(next)); else sessionStorage.removeItem('review'); } catch { /* من غير حفظ */ } setTicket(next); };
  const askBill = async () => {
    scrollTo(0, 0); // الرد بيظهر في أول الصفحة
    try {
      const r = await ask('askBill', { table, key: tableKey });
      setMessage('طلبنا لك الحساب ✔ جاي في الطريق / Your bill is on the way');
      const rated = sessionStorage.getItem('rated');
      if (r.review && rated !== String(r.review.order)) { saveTicket(r.review); setRating(true); }
    } catch (e) { setMessage(e.message); }
  };

  const load = () => ask('guestMenu', { table, key: tableKey, lang, v: 2 }).then((m) => { setMenu(m); if (away) setWaiting((now) => (now.length ? now : mine())); else setWaiting(m.waiting || []); }).catch((e) => setMessage(e.message));
  useEffect(() => { load(); }, []);
  // اللوجو بيكمل رسمه الأول وبعدين المنيو يفتح
  useEffect(() => { if (menu || message) opened(); }, [!!menu || !!message]);
  // الترابيزة محجوزة: الصفحة بتجرب لوحدها، ولو الفريق فتحها لصاحب الحجز المنيو بيظهر
  const held = menu?.held;
  useEffect(() => {
    if (!held) return undefined;
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [!!held]);
  // الرد على الطلب بيظهر لوحده
  const first = waiting[0];
  useEffect(() => {
    if (!first) return undefined;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const r = await ask('guestStatus', { table, key: tableKey, id: first });
        if (r.status === 'pending') return;
        if (away) {
          setMessage(r.status === 'approved' ? `الكاشير وافق على طلبك ✔ أوردر رقم ${r.order} / Accepted, order no. ${r.order}`
            : r.status === 'expired' ? 'محدش رد على طلبك — اسأل الكاشير / No reply yet, please ask the cashier'
            : `الكاشير موافقش على الطلب${r.reason ? `: ${r.reason}` : ''} — اسأل الكاشير / Not accepted, please ask the cashier`);
          if (r.review) saveTicket(r.review);
          keep(mine().filter((id) => id !== first));
          return;
        }
        setMessage(r.status === 'approved' ? 'الكاشير وافق على طلبك ✔ وبيتحضّر دلوقتي / Accepted, being prepared'
          : r.status === 'expired' ? 'محدش رد على طلبك — نادي الويتر / No reply yet, please call our staff'
          : `الكاشير موافقش على الطلب${r.reason ? `: ${r.reason}` : ''} — نادي الويتر / Not accepted, please call our staff`);
        await load();
      } catch { /* هيجرب تاني */ }
    }, 8000);
    return () => clearInterval(timer);
  }, [first]);
  if (held) {
    return (
      <div className="public">
        <header><h1>Jireh</h1><b>ترابيزة / Table {table}</b></header>
        <div className="card held">
          <h2>آسفين، الترابيزة دي محجوزة</h2>
          <p>ترابيزة {table} محجوزة لحد الساعة {held.until}.</p>
          {!EN && <p className="en" dir="ltr" data-keep="1">Sorry, table {table} is reserved until {held.until}.</p>}
          {held.free.length > 0 ? (
            <>
              <h3>الترابيزات المتاحة / Available tables</h3>
              <div className="free-tables">{held.free.map((t) => <b key={t}>{t}</b>)}</div>
              <p>اتفضل اقعد على أي ترابيزة منهم، وصوّر الكود اللي عليها علشان تطلب.</p>
              {!EN && <p className="en" dir="ltr" data-keep="1">Please take any of these and scan its code to order.</p>}
            </>
          ) : <p>مفيش ترابيزات فاضية دلوقتي، اسأل الويتر وهيساعدك. / No free tables right now, please ask our staff.</p>}
          <p className="muted-line">الحجز باسمك؟ قول للويتر يفتح الترابيزة، والمنيو هيظهر هنا لوحده. / Your booking? Ask our staff to open the table.</p>
        </div>
      </div>
    );
  }
  if (!menu) return message ? <div className="public"><p>{message}</p><button className="primary" onClick={() => location.reload()}>جرب تاني / Try again</button></div> : null;

  const categories = [...new Set(menu.products.map((p) => p.category))];
  const current = category ?? categories[0];
  const priceOf = (p, milkId, sweetenerId) => p.prices[`${milkId || 0}-${sweetenerId || 0}`] ?? p.price;
  const lineTotal = (l) => (l.price + addonsPrice(menu.addons || [], l.more)) * l.qty;
  const total = cart.reduce((s, l) => s + lineTotal(l), 0);
  const milks = [{ id: null, name: menu.baseMilk?.name || 'كامل الدسم', nameEn: menu.baseMilk ? menu.baseMilk.nameEn : 'Full-fat' }, ...menu.milks];
  // الأول تحلية الوصفة نفسها. نسخة الكافيه القديمة بتبعت hasSugar بس
  const sweetOf = (p) => p.sweet || (p.hasSugar ? { name: 'سكر بني', nameEn: 'Brown sugar' } : null);
  const sweetsFor = (p) => { const base = sweetOf(p); return base ? [{ ...base, id: null }, ...sweetsOf({ sweet: base }, menu)] : []; };
  // درجات التحلية (سادة، مظبوط…). نسخة الكافيه القديمة مبتبعتهاش
  const levelsFor = (p) => (p.sweet ? levelsOf(p, menu) : []);
  const plain = (id) => !![...(menu.levels || []), ...(menu.turkish || [])].find((l) => l.id === id)?.none;
  // منتج بأحجام: بيفتح على أول حجم، وكل حجم منتج بسعره ومكوناته
  const baseOf = (p) => levelsFor(p).find((l) => (p.sweet?.added ? l.none : l.base))?.id ?? null; // مشروب وصفته من غير تحلية بيبدأ سادة
  const start = (p) => ({ card: p, product: p.sizes?.[0] || p, milkId: null, sweetenerId: null, sweetLevel: baseOf(p.sizes?.[0] || p), note: '', qty: 1, more: {} });
  const clean = ({ product: p, milkId, sweetenerId, sweetLevel }) => ({ milkId: p.hasMilk ? milkId : null, sweetenerId: sweetsFor(p).length ? sweetenerId : null, sweetLevel: levelsFor(p).length ? sweetLevel : null });
  const chooseLevel = (id) => setPicking({ ...picking, sweetLevel: id, sweetenerId: plain(id) ? null : picking.sweetenerId });
  // مكونات الصنف، وبعد اختيار اللبن أو التحلية المكوّن بيتبدل باللي اختاره
  const partsOf = (p, milkId, sweetenerId, sweetLevel) => [...new Set([...(p.parts || []), ...(p.sweet?.added && sweetLevel && !plain(sweetLevel) ? [p.sweet.id] : [])].filter((id) => !(id === p.sweet?.id && plain(sweetLevel))).map((id) => (milkId && id === menu.milkBase ? milkId : sweetenerId && id === p.sweet?.id ? sweetenerId : id)))].map((id) => menu.parts[id]).filter(Boolean);
  const line = (list, en) => list.map((x) => (en && x.nameEn) || x.name).join(en ? ', ' : '، ');
  const q = search.trim().toLowerCase();
  const shown = q ? menu.products.filter((p) => matches(`${p.name} ${p.nameEn || ''} ${p.category} ${menu.categoryEn[p.category] || ''} ${(p.sizes || []).map((s) => `${s.name} ${s.size} ${s.sizeEn}`).join(' ')}`, q)) : menu.products.filter((p) => p.category === current);
  const set = (key, value) => setPicking({ ...picking, [key]: value });

  const add = () => {
    const { card, product, note, qty, more } = picking;
    const { milkId, sweetenerId, sweetLevel } = clean(picking);
    const names = [product.size, milks.find((m) => milkId && m.id === milkId)?.name, levelsFor(product).find((l) => l.id === sweetLevel && !(l.none && product.sweet?.added))?.name, sweetsFor(product).find((s) => sweetenerId && s.id === sweetenerId)?.name].filter(Boolean).join('، ');
    setCart([...cart, { productId: product.id, name: card.name, options: names, milkId, sweetenerId, sweetLevel, note, qty, price: priceOf(product, milkId, sweetenerId), more, addons: picked(more) }]);
    setPicking(null);
    setMessage('');
  };

  const send = async () => {
    setBusy(true);
    try {
      const sent = await ask('guestOrder', { table, key: tableKey, items: cart, lang });
      setCart([]);
      setCheckout(false);
      if (away && sent.waiting) keep([...mine(), sent.waiting]);
      setMessage(sent.waiting ? '' : 'طلبك وصل ✔ وبيتحضّر دلوقتي / Order received, being prepared');
      scrollTo(0, 0); // الرد بيظهر في أول الصفحة
      await load();
    } catch (e) {
      setMessage(e.message);
      setCheckout(false);
      load();
    }
    setBusy(false);
  };

  return (
    <div className="public">
      <header><h1>Jireh</h1>{away ? <b>تيك أواي / Takeaway</b> : <b>ترابيزة / Table {table}</b>}</header>
      {/* كل اللي العميل محتاجه في أول الصفحة، وثابت فوق وهو بيلف في المنيو */}
      <div className="guest-top">
        {cart.length > 0 && <button className="primary big cart-top" onClick={() => setCheckout(true)}><span>🛒 <Bi ar="راجع طلبك وأكده" en="Review & confirm" /></span><bdi>{fmt(total)} ج</bdi></button>}
        {menu.bill && !away && menu.mine.length > 0 && <button className="bill-top" onClick={askBill}>🧾 <Bi ar="اطلب الحساب" en="Ask for the bill" /></button>}
        {!away && <CallWaiter table={table} tableKey={tableKey} />}
        {ticket && !rating && <button className="wide" onClick={() => setRating(true)}>⭐ <Bi ar="قيّم تجربتك" en="Rate your visit" /></button>}
      </div>
      {message && <div className="notice" role="status"><Say text={message} /></div>}
      {!!first && away && <div className="notice" role="status">⏳ <Say text={`طلبك رقم ${first} مستني موافقة الكاشير — سيب الصفحة مفتوحة / Order request no. ${first} is waiting for the cashier. Keep this page open`} /></div>}
      {!!first && !away && <div className="notice" role="status">⏳ <Say text="طلبك مستني موافقة الكاشير — سيب الصفحة مفتوحة / Waiting for the cashier to accept your order. Keep this page open" /></div>}
      {menu.mine.length > 0 && (
        <details className="card mine">
          <summary>اللي طلبته / Your order <bdi>{fmt(menu.mine.reduce((s, l) => s + l.price * l.qty, 0))} ج</bdi></summary>
          {menu.mine.map((l, i) => <div className={l.extra ? 'line plus-row' : 'line'} key={i}><span>{l.extra ? '+ ' : ''}{l.qty} × {l.extra ? short(l.name) : l.name} <small>{l.options}</small></span><b>{fmt(l.price * l.qty)} ج</b></div>)}
        </details>
      )}
      <input className="guest-search" type="search" placeholder="ابحث / Search" value={search} onChange={(e) => setSearch(e.target.value)} />
      {!q && <div className="chips">{categories.map((c) => <button key={c} className={c === current ? 'on' : ''} onClick={() => setCategory(c)}><Bi ar={c} en={menu.categoryEn[c]} /></button>)}</div>}
      {menu.notice && <p className="notice-line">الأسعار غير شاملة الضريبة والخدمة / Prices exclude tax &amp; service</p>}
      <div className="menu-list">
        {!shown.length && <p>مفيش نتيجة / No results</p>}
        {shown.map((p) => (
          <button key={p.id} onClick={() => setPicking(start(p))}>
            <b><Bi ar={p.name} en={p.nameEn} /></b>{q && <small className="en">{p.category}{!EN && menu.categoryEn[p.category] ? ` / ${menu.categoryEn[p.category]}` : ''}</small>}<span>{p.sizes && (EN ? 'from ' : 'من ')}{fmt(p.price)} ج / EGP</span>
            {!!(p.sizes?.[0] || p).parts?.length && <small className="parts" data-keep={EN ? '1' : undefined}>{line(partsOf(p.sizes?.[0] || p), EN)}</small>}
          </button>
        ))}
      </div>

      {rating && ticket && <Review table={table} tableKey={tableKey} ticket={ticket} Bi={Bi} onClose={() => setRating(false)} onDone={() => { try { sessionStorage.setItem('rated', String(ticket.order)); } catch { /* من غير حفظ */ } setRating(false); saveTicket(null); scrollTo(0, 0); setMessage('شكراً على تقييمك ❤ / Thank you for your feedback'); }} />}


      {picking && (
        <Modal title={!EN && picking.card.nameEn ? `${picking.card.name} / ${picking.card.nameEn}` : picking.card.name} onClose={() => setPicking(null)}>
          {picking.card.sizes && (
            <>
              <h3>الحجم / Size</h3>
              <div className="chips sizes">{picking.card.sizes.map((s) => <button key={s.id} className={s.id === picking.product.id ? 'on' : ''} aria-pressed={s.id === picking.product.id} onClick={() => set('product', s)}><Bi ar={s.size} en={s.sizeEn} /><small>{fmt(s.price)} ج</small></button>)}</div>
            </>
          )}
          {!!picking.product.parts?.length && (() => {
            const list = partsOf(picking.product, picking.milkId, picking.sweetenerId, picking.sweetLevel);
            return <div className="parts-box"><h3>المكونات / Ingredients</h3>{!EN && <p>{line(list)}</p>}<p className={EN ? '' : 'en'} dir="ltr" data-keep="1">{line(list, true)}</p></div>;
          })()}
          {picking.product.hasMilk && (
            <>
              <h3>اللبن / Milk</h3>
              <div className="chips">
                {milks.map((m) => <button key={m.id ?? 0} className={picking.milkId === m.id ? 'on' : ''} onClick={() => set('milkId', m.id)}><Bi ar={m.name} en={m.nameEn} /><small>{fmt(priceOf(picking.product, m.id, picking.sweetenerId))} ج</small></button>)}
              </div>
            </>
          )}
          {!!levelsFor(picking.product).length && (
            <>
              <h3>درجة التحلية / Sweetness</h3>
              <div className="chips">{levelsFor(picking.product).map((l) => <button key={l.id} className={picking.sweetLevel === l.id ? 'on' : ''} onClick={() => chooseLevel(l.id)}><Bi ar={l.name} en={l.nameEn} /></button>)}</div>
            </>
          )}
          {!plain(picking.sweetLevel) && sweetsFor(picking.product).length > 1 && (
            <>
              <h3>نوع التحلية / Sweetener</h3>
              <div className="chips">{sweetsFor(picking.product).map((s) => <button key={s.id ?? 0} className={picking.sweetenerId === s.id ? 'on' : ''} onClick={() => set('sweetenerId', s.id)}><Bi ar={s.name} en={s.nameEn} /><small>{fmt(priceOf(picking.product, picking.milkId, s.id))} ج</small></button>)}</div>
            </>
          )}
          {!!addonsOf(picking.product, menu).length && (
            <>
              <h3>إضافات / Extras</h3>
              <AddonPicker className="guest" list={addonsOf(picking.product, menu)} value={picking.more} onChange={(more) => set('more', more)} name={(a) => <Bi ar={short(a.name)} en={a.nameEn} />} free="مجانا / Free" />
            </>
          )}
          <label className="field"><span>ملاحظة / Note</span><input maxLength={100} value={picking.note} onChange={(e) => set('note', e.target.value)} /></label>
          <div className="row">
            <button onClick={() => set('qty', Math.max(1, picking.qty - 1))}>−</button><b>{picking.qty}</b><button onClick={() => set('qty', Math.min(10, picking.qty + 1))}>+</button>
          </div>
          <button className="primary big" onClick={add}>أضف / Add — {fmt((priceOf(picking.product, clean(picking).milkId, clean(picking).sweetenerId) + addonsPrice(menu.addons || [], picking.more)) * picking.qty)} ج</button>
        </Modal>
      )}

      {checkout && (
        <Modal title="طلبك / Your order" onClose={() => setCheckout(false)}>
          <div className="line total"><span>الإجمالي / Total</span><span>{fmt(total)} ج</span></div>
          <button className="primary big confirm-top" disabled={busy} onClick={send}>تأكيد الطلب وإرساله / Confirm & send</button>
          {cart.map((l, i) => (
            <div className="line" key={i}>
              <span>{l.qty} × {l.name} <small>{l.options} {l.note}</small>{l.addons.map((a) => { const x = menu.addons.find((m) => m.id === a.id); return x && <small className="plus-row" key={a.id}><br />+ {a.n > 1 ? `${a.n} × ` : ''}<Bi ar={short(x.name)} en={x.nameEn} /></small>; })}<br /><small>{fmt(lineTotal(l) / l.qty)} ج للواحد / each</small></span>
              <b>{fmt(lineTotal(l))} ج</b>
              <button className="danger" onClick={() => { const next = cart.filter((_, j) => j !== i); setCart(next); if (!next.length) setCheckout(false); }}>✕</button>
            </div>
          ))}
        </Modal>
      )}
    </div>
  );
}
