import { useEffect, useState } from 'react';
import { Modal, ProofView, call, fmt, useUi } from './ui';

// فاتورة بيع مفتوحة من أي قائمة (الدرج، التقارير، الأوردرات السابقة)
export default function InvoiceView({ id, onClose }) {
  const { run } = useUi();
  const [o, setO] = useState(null);
  useEffect(() => { run(async () => setO(await call('order', { id }))); }, [id]);
  if (!o) return null;
  const net = Math.round((o.subtotal - (o.discount || 0) - (o.hospitality || 0) + (o.event_fee || 0)) * 100) / 100;
  return (
    <Modal title={`فاتورة #${o.id}${o.table_no ? ` — ترابيزة ${o.table_no}` : ' — تيك أواي'}`} onClose={onClose}>
      <p className="muted-line">{o.paid_at || o.created_at} · {o.status === 'paid' ? (o.credit > 0 ? 'آجل' : 'مدفوع') : o.status === 'hosp' ? 'ضيافة معلقة' : o.status === 'cancelled' ? 'ملغي' : 'مفتوح'}{o.paid_by ? ` · الكاشير ${o.paid_by}` : ''}{o.waiter ? ` · الويتر ${o.waiter}` : ''}</p>
      <table>
        <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead>
        <tbody>{o.items.map((i) => <tr key={i.id} className={i.for_item ? 'plus-row' : undefined}><td>{i.for_item ? '+ ' : ''}{i.name}<small>{i.options ? ` — ${i.options}` : ''}{i.note ? ` — ${i.note}` : ''}</small></td><td>{i.qty}</td><td>{fmt(i.price)}</td><td>{fmt(i.price * i.qty)}</td></tr>)}</tbody>
      </table>
      <div className="line"><span>المجموع</span><b>{fmt(o.subtotal)} ج</b></div>
      {o.discount > 0 && <div className="line"><span>الخصم{o.discount_pct ? ` ${o.discount_pct}%` : ''}{o.discount_reason ? ` — ${o.discount_reason}` : ''}</span><b>{fmt(o.discount)} ج</b></div>}
      {o.hospitality > 0 && <div className="line"><span>ضيافة</span><b>{fmt(o.hospitality)} ج</b></div>}
      {o.event_fee > 0 && <div className="line"><span>رسوم حجز ومناسبات{o.event ? ` — ${o.event.kind} (${o.event.customer})` : ''}</span><b>{fmt(o.event_fee)} ج</b></div>}
      {(o.service > 0 || o.tax > 0) && <div className="line"><span>الحساب بعد الخصم</span><b>{fmt(net)} ج</b></div>}
      {o.service > 0 && <div className="line"><span>خدمة</span><b>{fmt(o.service)} ج</b></div>}
      {o.tax > 0 && <div className="line"><span>ضريبة</span><b>{fmt(o.tax)} ج</b></div>}
      {o.deposit > 0 && <><div className="line"><span>إجمالي الحساب</span><b>{fmt(o.gross_due)} ج</b></div><div className="line"><span>مدفوع ديبوزيت</span><b>−{fmt(o.deposit)} ج</b></div></>}
      <div className="total">{o.deposit > 0 ? 'الباقي بعد الديبوزيت' : 'الإجمالي'}: {fmt(o.due)} ج</div>
      {o.payments.map((p, i) => <div className="line" key={i}><span>{p.method}</span><b>{fmt(p.amount)} ج <ProofView file={p.photo} label="صورة الدفع" /></b></div>)}
      {o.credit > 0 && <div className="line"><span>آجل على {o.customer}</span><b>{fmt(o.credit)} ج</b></div>}
      {o.hosp_reason && <p className="warn-line">ضيافة: {o.hosp_reason} {o.hosp_by ? `(${o.hosp_by})` : ''}</p>}
      {(o.service > 0 || o.tax > 0) && <p className="muted-line">الأسعار غير شاملة الضريبة والخدمة</p>}
      {o.status === 'paid' && <button onClick={() => run(() => call('print', { kind: 'customer', orderId: o.id }))}>إعادة طباعة</button>}
    </Modal>
  );
}
