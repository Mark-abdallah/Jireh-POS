// منيو الزبون على موبايله بعد ما يصوّر كود الترابيزة
import { Loader, Brand, useBrand } from '../Logo';
import { useEffect, useState } from 'react';
import { Modal, fmt } from '../ui';
import { ask } from './api';

export default function Guest({ table, tableKey }) {
  const brand = useBrand(ask);
  const [menu, setMenu] = useState(null);
  const [category, setCategory] = useState(null);
  const [cart, setCart] = useState([]);
  const [picking, setPicking] = useState(null);
  const [checkout, setCheckout] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => ask('guestMenu', { table, key: tableKey }).then(setMenu).catch((e) => setMessage(e.message));
  useEffect(() => { load(); }, []);
  if (!menu) return message ? <div className="public"><p>{message}</p></div> : <Loader full />;

  const categories = [...new Set(menu.products.map((p) => p.category))];
  const current = category ?? categories[0];
  const priceOf = (p, milkId, sweetenerId) => p.prices[`${milkId || 0}-${sweetenerId || 0}`] ?? p.price;
  const total = cart.reduce((s, l) => s + l.price * l.qty, 0);
  const milks = [{ id: null, name: 'كامل الدسم' }, ...menu.milks.filter((m) => m.name !== 'لبن كامل الدسم')];
  const sweeteners = [{ id: null, name: 'سكر بني' }, ...menu.sweeteners.filter((s) => s.name !== 'سكر بني')];
  const set = (key, value) => setPicking({ ...picking, [key]: value });

  const add = () => {
    const { product, milkId, sweetenerId, note, qty } = picking;
    const names = [milks.find((m) => milkId && m.id === milkId)?.name, sweeteners.find((s) => sweetenerId && s.id === sweetenerId)?.name].filter(Boolean).join('، ');
    setCart([...cart, { productId: product.id, name: product.name, options: names, milkId, sweetenerId, note, qty, price: priceOf(product, milkId, sweetenerId) }]);
    setPicking(null);
    setMessage('');
  };

  const send = async () => {
    setBusy(true);
    try {
      await ask('guestOrder', { table, key: tableKey, items: cart, });
      setCart([]);
      setCheckout(false);
      setMessage('طلبك وصل ✔ وبيتحضّر دلوقتي');
      await load();
    } catch (e) {
      setMessage(e.message);
      setCheckout(false);
    }
    setBusy(false);
  };

  return (
    <div className="public">
      <header><h1><Brand brand={brand} /></h1><b>ترابيزة {table}</b></header>
      {message && <div className="notice">{message}</div>}
      <div className="chips">{categories.map((c) => <button key={c} className={c === current ? 'on' : ''} onClick={() => setCategory(c)}>{c}</button>)}</div>
      <div className="menu-list">
        {menu.products.filter((p) => p.category === current).map((p) => (
          <button key={p.id} onClick={() => setPicking({ product: p, milkId: null, sweetenerId: null, note: '', qty: 1 })}>
            <b>{p.name}</b><span>{fmt(p.price)} ج</span>
          </button>
        ))}
      </div>

      {menu.mine.length > 0 && (
        <div className="card">
          <h2>اللي طلبته</h2>
          {menu.mine.map((l, i) => <div className="line" key={i}><span>{l.qty} × {l.name} <small>{l.options}</small></span><b>{fmt(l.price * l.qty)} ج</b></div>)}
          <div className="line total"><span>الإجمالي</span><span>{fmt(menu.mine.reduce((s, l) => s + l.price * l.qty, 0))} ج</span></div>
        </div>
      )}

      {cart.length > 0 && <button className="primary big cart-bar" onClick={() => setCheckout(true)}>راجع طلبك — {fmt(total)} ج</button>}

      {picking && (
        <Modal title={picking.product.name} onClose={() => setPicking(null)}>
          {picking.product.hasMilk && (
            <>
              <h3>اللبن</h3>
              <div className="chips">
                {milks.map((m) => <button key={m.id ?? 0} className={picking.milkId === m.id ? 'on' : ''} onClick={() => set('milkId', m.id)}>{m.name}<br /><small>{fmt(priceOf(picking.product, m.id, picking.sweetenerId))} ج</small></button>)}
              </div>
            </>
          )}
          {picking.product.hasSugar && (
            <>
              <h3>التحلية</h3>
              <div className="chips">{sweeteners.map((s) => <button key={s.id ?? 0} className={picking.sweetenerId === s.id ? 'on' : ''} onClick={() => set('sweetenerId', s.id)}>{s.name}<br /><small>{fmt(priceOf(picking.product, picking.milkId, s.id))} ج</small></button>)}</div>
            </>
          )}
          <label className="field"><span>ملاحظة</span><input maxLength={100} value={picking.note} onChange={(e) => set('note', e.target.value)} /></label>
          <div className="row">
            <button onClick={() => set('qty', Math.max(1, picking.qty - 1))}>−</button><b>{picking.qty}</b><button onClick={() => set('qty', Math.min(10, picking.qty + 1))}>+</button>
          </div>
          <button className="primary big" onClick={add}>أضف — {fmt(priceOf(picking.product, picking.milkId, picking.sweetenerId) * picking.qty)} ج</button>
        </Modal>
      )}

      {checkout && (
        <Modal title="طلبك" onClose={() => setCheckout(false)}>
          {cart.map((l, i) => (
            <div className="line" key={i}>
              <span>{l.qty} × {l.name} <small>{l.options} {l.note}</small><br /><small>{fmt(l.price)} ج للواحد</small></span>
              <b>{fmt(l.price * l.qty)} ج</b>
              <button className="danger" onClick={() => { const next = cart.filter((_, j) => j !== i); setCart(next); if (!next.length) setCheckout(false); }}>✕</button>
            </div>
          ))}
          <div className="line total"><span>الإجمالي</span><span>{fmt(total)} ج</span></div>
          <button className="primary big" disabled={busy} onClick={send}>تأكيد الطلب وإرساله</button>
        </Modal>
      )}
    </div>
  );
}
