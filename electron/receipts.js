// قوالب الإيصالات (HTML) — العربي بيطلع مظبوط لأن الطباعة من خلال ويندوز
const fs = require('node:fs');
const path = require('node:path');
const LOGO = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, 'logo.png')).toString('base64')}`;
const logo = (settings) => `<div class="c"><img src="${LOGO}" alt="${esc(settings.cafeName || 'Jireh')}" style="width:75%"></div>`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => (Number(v) || 0).toFixed(2);

function page(body, settings, dir = 'rtl') {
  const width = settings.width === '58' ? 48 : 72; // عرض الطباعة الفعلي بالملي
  // في نص الرول، ولو الطابعة قالت إن ورقها أعرض الكلام بيفضل على الشمال فوق الرول نفسه
  return `<!doctype html><html lang="${dir === 'rtl' ? 'ar' : 'en'}" dir="${dir}"><meta charset="utf-8"><style>
@page{margin:0}
body{width:${width}mm;margin:0 auto 0 max(0px,min(${width < 60 ? 5 : 4}mm,calc((100% - ${width}mm) / 2)));padding:2mm 0 6mm;font-family:Tahoma,Arial,sans-serif;font-size:${width < 60 ? 11 : 13}px;color:#000}
h1{font-size:1.6em;text-align:center;margin:0 0 4px}
.ing{font-size:${width < 60 ? 10 : 12}px;font-weight:normal;padding-inline-start:4mm}.plus{font-size:1.25em;font-weight:bold;padding-inline-start:4mm}.c{text-align:center}.big{font-size:1.5em;font-weight:bold}
table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}td.v{text-align:end;white-space:nowrap}
hr{border:0;border-top:1px dashed #000;margin:5px 0}
</style><body>${body}</body></html>`;
}

const place = (o) => (o.type === 'صالة' ? `صالة — ترابيزة ${o.table_no}` : 'تيك أواي');

function kitchen(order, items, settings, title = 'المطبخ') {
  // أدوات التغليف بخط عادي، والأصناف بولد
  // الإضافة تحت صنفها
  const rows = items.map((i) => `<tr><td class="${i.for_item ? 'plus' : i.pack_id > 0 && title === 'المطبخ' ? '' : 'big'}">${i.for_item ? '+ ' : ''}${i.qty ? `${esc(i.qty)} × ` : ''}${esc(i.name)}${i.options ? `<br><small>${esc(i.options)}</small>` : ''}${i.note ? `<br><small>** ${esc(i.note)}</small>` : ''}${(i.ingredients || []).map((g) => `<div class="ing">• ${esc(g.name)}: ${esc(g.qty)} ${esc(g.unit)}</div>`).join('')}</td></tr>`).join('');
  return page(`<h1>${esc(title)}</h1><div class="c big">${esc(place(order))}</div>
${order.waiter ? `<div class="c">الويتر: ${esc(order.waiter)}</div>` : ''}<div class="c">أوردر #${esc(order.id)} — ${esc(new Date().toLocaleTimeString('ar-EG'))}</div>
${order.guest ? `<div class="c">طلب العميل</div>` : ''}<hr><table>${rows}</table>`, settings);
}

const BILL = {
  ar: { waiter: 'الويتر', bill: 'فاتورة أوردر', subtotal: 'الإجمالي', discount: 'الخصم', hospitality: 'ضيافة', event: 'رسوم حجز ومناسبات', service: 'خدمة', tax: 'ضريبة', gross: 'إجمالي الحساب', deposit: 'مدفوع ديبوزيت', credit: 'آجل على', due: 'المطلوب', egp: 'ج', free: 'مجانا', notice: 'الأسعار غير شاملة الضريبة والخدمة', thanks: 'شكراً لزيارتكم' },
  en: { waiter: 'Waiter', bill: 'Bill for order', subtotal: 'Subtotal', discount: 'Discount', hospitality: 'Complimentary', event: 'Booking & event fees', service: 'Service', tax: 'Tax', gross: 'Bill total', deposit: 'Deposit paid', credit: 'On account:', due: 'Amount due', egp: 'EGP', free: 'Free', notice: 'Prices exclude tax and service', thanks: 'Thank you for visiting' },
};
// names: قاموس الأسماء الإنجليزي — لو اتبعت الفاتورة بتطلع إنجليزي، واللي ملوش اسم إنجليزي بيفضل زي ما هو
function customer(order, settings, names = null) {
  const w = names ? BILL.en : BILL.ar;
  const t = (text) => (names ? String(text ?? '').split('، ').map((x) => names[x] || x).join(', ') : text);
  const where = !names ? place(order) : order.type === 'صالة' ? `Dine-in — Table ${order.table_no}` : 'Takeaway';
  const rows = order.items.filter((i) => !i.pack_id).map((i) => `<tr><td${i.for_item ? ' style="padding-inline-start:4mm"' : ''}>${i.for_item ? '+ ' : ''}${esc(i.qty)} × ${esc(names?.[i.name] || (names && i.special ? i.name.replace('(اسبيشيال)', '(Special)') : i.name))}${i.options ? `<br><small>${esc(t(i.options))}</small>` : ''}</td><td class="v">${i.for_item && !i.price ? w.free : n(i.price * i.qty)}</td></tr>`).join('');
  const line = (label, value, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="v">${value}</td></tr>`;
  return page(`${logo(settings)}<div class="c">${esc(where)}</div>
${order.waiter ? `<div class="c">${w.waiter}: ${esc(order.waiter)}</div>` : ''}<div class="c">${w.bill} #${esc(order.id)} — ${esc(order.paid_at || order.created_at)}</div><hr><table>${rows}</table><hr><table>
${line(w.subtotal, n(order.subtotal))}
${order.discount ? line(`${w.discount}${order.discount_pct ? ` ${esc(order.discount_pct)}%` : ''}`, n(order.discount)) : ''}
${order.hospitality ? line(w.hospitality, n(order.hospitality)) : ''}
${order.event_fee ? line(`${w.event}${order.event ? `<br><small>${esc(t(order.event.kind))} — ${esc(order.event.customer)}</small>` : ''}`, n(order.event_fee)) : ''}
${order.service ? line(`${w.service} ${esc(settings.serviceRate)}%`, n(order.service)) : ''}
${order.tax ? line(`${w.tax} ${esc(settings.taxRate)}%`, n(order.tax)) : ''}
${order.deposit ? line(w.gross, n(order.gross_due)) + line(w.deposit, `−${n(order.deposit)}`) : ''}
${line(`<b>${w.due}</b>`, `<b>${n(order.due ?? (order.status === 'paid' ? order.total : order.subtotal))} ${w.egp}</b>`, 'big')}
${order.status === 'paid' && order.credit ? line(`${w.credit} ${esc(order.customer)}`, n(order.credit)) : ''}
</table>${(settings.serviceOn === '1' && Number(settings.serviceRate) > 0) || (settings.taxOn === '1' && Number(settings.taxRate) > 0) ? `<div class="c"><small>${w.notice}</small></div>` : ''}<hr><div class="c">${esc((names ? settings.footerEn : settings.footer) || w.thanks)}</div>`, settings, names ? 'ltr' : 'rtl');
}

const BOOKING = {
  ar: { title: 'ريسيت حجز', cancelled: 'إلغاء حجز', no: 'رقم الحجز', customer: 'صاحب الحجز', phone: 'الموبايل', day: 'اليوم', from: 'من', to: 'لـ', tables: 'الترابيزات', guests: 'الأفراد', price: 'قيمة الحجز', min: 'أقل طلبات للفرد', decor: 'الديكور', note: 'الاتفاق',
    deposit: 'الديبوزيت المدفوع', rest: 'الباقي', back: 'المبلغ المردود', kept: 'اتخصم من الديبوزيت', reason: 'سبب الإلغاء', policy: 'سياسة الإلغاء', by: 'سجّله', sign: 'توقيع العميل', egp: 'ج', days: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] },
  en: { title: 'Booking receipt', cancelled: 'Booking cancelled', no: 'Booking no.', customer: 'Booked by', phone: 'Mobile', day: 'Day', from: 'From', to: 'to', tables: 'Tables', guests: 'Guests', price: 'Booking value', min: 'Minimum order per guest', decor: 'Decor', note: 'Agreement',
    deposit: 'Deposit paid', rest: 'Remaining', back: 'Amount refunded', kept: 'Kept from the deposit', reason: 'Cancellation reason', policy: 'Cancellation policy', by: 'Recorded by', sign: 'Customer signature', egp: 'EGP', days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] },
};
// ريسيت لصاحب الحجز: الميعاد والقيمة والديبوزيت والباقي وجملة السياسة. ولو الحجز اتلغى بيطلع باللي اترد
function booking(e, settings, names = null) {
  const w = names ? BOOKING.en : BOOKING.ar;
  const name = (v) => esc(names?.[v] || v);
  const line = (label, value) => `<tr><td>${label}</td><td class="v" style="white-space:normal">${value}</td></tr>`;
  const cash = (v) => `${n(v)} ${w.egp}`;
  const [day, from] = e.starts_at.split(' ');
  const off = e.status === 'cancelled';
  const paid = off ? e.deposits.filter((d) => d.amount > 0).reduce((s, d) => s + d.amount, 0) : e.deposit;
  return page(`${logo(settings)}<h1>${off ? w.cancelled : w.title}</h1><div class="c">${name(e.kind)}</div><hr><table>
${line(w.no, `#${e.id}`)}${line(w.customer, esc(e.customer))}${e.phone ? line(w.phone, esc(e.phone)) : ''}
${line(w.day, `${w.days[new Date(`${day}T12:00:00`).getDay()]} ${day}`)}${line(w.from, `${from} ${w.to} ${e.ends_at.slice(11)}`)}
${line(w.tables, e.tables.join(names ? ', ' : '، '))}${line(w.guests, e.guests)}${e.decor ? line(w.decor, esc(e.decor)) : ''}
</table><hr><table>${line(w.price, cash(e.fee))}${e.min_person ? line(w.min, cash(e.min_person)) : ''}
${paid ? line(`<b>${w.deposit}</b>${off ? '' : `<br><small>${e.deposits.map((d) => `${name(d.method)} ${n(d.amount)} — ${esc(d.at.slice(0, 16))}`).join('<br>')}</small>`}`, `<b>${cash(paid)}</b>`) : ''}
${off ? line(`<b>${w.back}</b>`, `<b>${cash(paid - e.kept)}</b>`) + (e.kept ? line(w.kept, cash(e.kept)) : '') + line(w.reason, esc(e.cancel_reason)) : line(`<b>${w.rest}</b>`, `<b>${cash(e.rest)}</b>`)}
</table>${!off && e.note ? `<hr><div>${w.note}: ${esc(e.note)}</div>` : ''}${off ? '' : `<hr><div><b>${w.policy}</b><br>${esc(names ? e.policy.en : e.policy.ar)}</div>`}
<hr><div>${w.by}: ${esc(off ? e.cancelled_at : `${e.by} — ${e.at}`)}</div><br><div>${w.sign}: ....................</div>`, settings, names ? 'ltr' : 'rtl');
}

function shift(s, settings) {
  const line = (label, value) => `<tr><td>${label}</td><td class="v">${value}</td></tr>`;
  return page(`${logo(settings)}<h1>تقفيل اليوم</h1><div class="c">${esc(s.business_date)}<br>قفل بواسطة: ${esc(s.closed_by)}<br>${esc(s.closed_at)}</div><hr><table>
${line('العهدة', n(s.opening_cash))}
${s.payments.map((p) => line(`مبيعات ${esc(p.method)}`, n(p.amount))).join('')}
${s.depositCash ? line('ديبوزيت حجوزات كاش', n(s.depositCash)) : ''}
${s.collectedCash ? line('تحصيل آجل كاش', n(s.collectedCash)) : ''}
${line('مصروفات كاش', n(s.cashSpent))}
${s.transferOut ? line('اتحول من الدرج لخزنة تانية', n(s.transferOut)) : ''}
${s.transferIn ? line('اتحول للدرج من خزنة تانية', n(s.transferIn)) : ''}
${line('المفروض كاش', n(s.expected_cash))}${line('الفعلي كاش', n(s.actual_cash))}${line('الفرق', n(s.actual_cash - s.expected_cash))}
${line('المفروض إلكتروني', n(s.expected_electronic))}${line('الفعلي إلكتروني', n(s.actual_electronic))}${line('الفرق', n(s.actual_electronic - s.expected_electronic))}
</table>${s.note ? `<hr><div>${esc(s.note)}</div>` : ''}`, settings);
}

function voucher(title, rows, settings, note) {
  const body = rows.map(([label, value]) => `<tr><td>${label}</td><td class="v">${esc(value)}</td></tr>`).join('');
  return page(`${logo(settings)}<h1>${title}</h1><hr><table>${body}</table>${note ? `<hr><div>${esc(note)}</div>` : ''}<hr><br><div>توقيع المستلم: ....................</div><br><div>توقيع المحاسب: ....................</div>`, settings);
}
const salary = (s, settings) => voucher('إيصال مرتب', [['الموظف', s.name], ['الوظيفة', s.job || '—'], ['عن شهر', s.month], ['الأساسي', n(s.base)], ['الإضافي', n(s.bonus)],
  ['الخصومات', n(s.deductions)], ['السلف', n(s.advance)], ['الصافي', n(s.net)], ['طريقة الدفع', s.method], ['تاريخ الصرف', s.at]], settings, s.note);
const rent = (r, settings) => voucher('إيصال إيجار', [['البيان', r.title], ['المؤجر', r.landlord || '—'], ['عن شهر', r.month], ['المبلغ', n(r.amount)], ['طريقة الدفع', r.method], ['تاريخ الدفع', r.at]], settings, r.note);

// تقرير آخر اليوم على ورق A4
function daily(s, settings) {
  const table = (title, headers, rows) => `<h2>${title}</h2><table><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr>${
    rows.length ? rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}">لا يوجد</td></tr>`}</table>`;
  const t = s.totals;
  const closed = !!s.closed_at;
  const diff = (a, e) => (closed ? n(a - e) : '—');
  return `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>
@page{size:A4;margin:14mm}
body{font-family:Tahoma,Arial,sans-serif;font-size:12px;color:#000;margin:0}
header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #000;padding-bottom:8px}
header img{width:46mm}h1{font-size:20px;margin:0 0 6px}h2{font-size:14px;margin:16px 0 6px}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #888;padding:4px 6px;text-align:start}th{background:#eee}
tr{break-inside:avoid}.cols{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
.sign{display:flex;justify-content:space-between;margin-top:36px}
</style><body>
<header><div><h1>تقرير آخر اليوم</h1><div>التاريخ: ${esc(s.business_date)}</div><div>فتح: ${esc(s.opened_by)} — ${esc(s.opened_at)}</div>
<div>${closed ? `قفل: ${esc(s.closed_by)} — ${esc(s.closed_at)}` : 'اليوم لسه مفتوح'}</div></div><img src="${LOGO}" alt=""></header>
<div class="cols">
<div>${table('المبيعات', ['البند', 'القيمة'], [['عدد الأوردرات', t.orders], ['إجمالي المبيعات', n(t.gross)], ['الخصومات', n(t.discount)], ['الضيافة', n(t.hospitality)], ...(t.events ? [['رسوم حجز ومناسبات', n(t.events)]] : []), ['صافي المبيعات', n(t.net)], ...s.payments.map((p) => [`محصّل ${p.method}`, n(p.amount)]), ...(s.creditTotal ? [['آجل على عملاء', n(s.creditTotal)]] : [])])}</div>
<div>${table('الدرج', ['البند', 'القيمة'], [['العهدة', n(s.opening_cash)], ['مبيعات كاش', n(s.cashSales)], ...(s.depositCash ? [['ديبوزيت حجوزات كاش', n(s.depositCash)]] : []), ...(s.depositElectronic ? [['ديبوزيت حجوزات إلكتروني', n(s.depositElectronic)]] : []), ...(s.collectedCash ? [['تحصيل آجل كاش', n(s.collectedCash)]] : []), ...(s.collectedElectronic ? [['تحصيل آجل إلكتروني', n(s.collectedElectronic)]] : []), ['مصروفات من الدرج', n(s.cashSpent)], ...(s.ownerCash ? [['مسحوبات صاحب الكافيه (كاش)', n(s.ownerCash)]] : []), ...(s.transferOut ? [['اتحول من الدرج لخزنة تانية', n(s.transferOut)]] : []), ...(s.transferIn ? [['اتحول للدرج من خزنة تانية', n(s.transferIn)]] : []), ['المفروض كاش', n(s.expectedCash)], ['الفعلي كاش', closed ? n(s.actual_cash) : '—'], ['عجز / زيادة الكاش', diff(s.actual_cash, s.expected_cash)], ...(s.charged ? [[`خصم العجز على ${s.charged.name}`, n(s.charged.amount)]] : []), ['المفروض إلكتروني', n(s.expectedElectronic)], ['الفعلي إلكتروني', closed ? n(s.actual_electronic) : '—'], ['عجز / زيادة الإلكتروني', diff(s.actual_electronic, s.expected_electronic)]])}</div>
<div>${table('جرد الدرج بالفئات', ['الفئة', 'العدد', 'الإجمالي'], s.count.map(([d, c]) => [d, c, n(d * c)]))}</div>
<div>${table('مصروفات الدرج', ['البند', 'المبلغ', 'بواسطة', 'ملاحظة'], s.expenses.map((e) => [e.category, n(e.amount), e.by, e.note]))}</div>
<div>${table('خاص بصاحب الكافيه', ['النوع', 'القيمة', 'التفاصيل', 'ملاحظة'], (s.owner || []).map((r) => [r.kind, n(r.amount), r.details, r.note]))}</div>
<div>${table('ضيافة معلقة على الكاشير', ['الأوردر', 'المبلغ', 'السبب', 'طلبها'], (s.held || []).map((h) => [`#${h.id}`, n(h.due), h.reason, h.by]))}</div>
<div>${table('أداء الويترز', ['الويتر', 'الأوردرات', 'المبيعات'], s.waiters.map((w) => [w.name, w.orders, n(w.sales)]))}</div>
<div>${table('أداء الكاشير', ['الكاشير', 'الأوردرات', 'المبيعات'], s.cashiers.map((w) => [w.name, w.orders, n(w.sales)]))}</div>
</div>
${table('اللي دخل', ['الوقت', 'الأوردر', 'المكان', 'طريقة الدفع', 'المبلغ', 'سجّله'], s.receipts.map((r) => [r.at.slice(11, 16), r.id, r.table_no ? `ترابيزة ${r.table_no}` : 'تيك أواي', r.method, n(r.amount), r.by]))}
${table('الأصناف المباعة', ['الصنف', 'الكمية', 'المبيعات'], s.products.map((p) => [p.name, p.qty, n(p.sales)]))}
${s.transfers?.length ? table('تحويل من خزنة لخزنة', ['الوقت', 'من', 'إلى', 'المبلغ', 'السبب', 'أخد الفلوس', 'عمل التحويل'], s.transfers.map((r) => [r.at.slice(11, 16), r.method, r.to_method, n(r.amount), r.reason, r.taken_by, r.by])) : ''}
${s.deposits?.length ? table('ديبوزيت الحجوزات', ['الوقت', 'الحجز', 'صاحب الحجز', 'طريقة الدفع', 'المبلغ', 'سجّله'], s.deposits.map((d) => [d.at.slice(11, 16), `#${d.event_id}`, d.customer, d.method, n(d.amount), d.by])) : ''}
${s.credits?.length ? table('آجل النهارده على العملاء', ['الوقت', 'الأوردر', 'العميل', 'المبلغ', 'سجّله'], s.credits.map((c) => [c.at.slice(11, 16), `#${c.id}`, c.customer, n(c.amount), c.by])) : ''}
${s.collections?.length ? table('تحصيل آجل من العملاء', ['الوقت', 'العميل', 'طريقة الدفع', 'المبلغ', 'سجّله'], s.collections.map((c) => [c.at.slice(11, 16), c.customer, c.method, n(c.amount), c.by])) : ''}
${s.note ? `<h2>ملاحظات</h2><div>${esc(s.note)}</div>` : ''}
<div class="sign"><div>توقيع الكاشير: ....................</div><div>توقيع المدير: ....................</div><div>توقيع المحاسب: ....................</div></div>
</body></html>`;
}

// بادجات الكيو آر على A4: اللوجو بألوانه، والاسم أبيض على شريط بلون اللوجو والاسم والكود والكتابة بنفس العرض. بين البادجات خط منقط للقص
const LOGO_COLOR = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, 'logo-color.png')).toString('base64')}`;
function qrSheet(cards, settings) {
  // الترابيزة: سطر واحد والرقم مرة واحدة في النص. الباقي: عربي وتحته إنجليزي
  const name = (c) => (c.number ? `<div class="name table"><b>ترابيزة</b><strong>${esc(c.number)}</strong><b lang="en">Table</b></div>`
    : `<div class="name"><b>${esc(c.title)}</b><small dir="ltr" lang="en">${esc(c.titleEn)}</small></div>`);
  // السطر بياخد عرض الكود بالظبط: الحجم على قد عدد الحروف، وtextLength بيظبط الباقي
  const line = (text, wide, en) => {
    const size = Math.min(40, 450 / (String(text).length * wide));
    return `<svg class="line" viewBox="0 0 450 ${Math.round(size * 1.3)}"${en ? ' lang="en"' : ''}><text x="225" y="${Math.round(size)}" text-anchor="middle" direction="${en ? 'ltr' : 'rtl'}" font-size="${size.toFixed(1)}" textLength="450" lengthAdjust="spacingAndGlyphs">${esc(text)}</text></svg>`;
  };
  const card = (c) => `<div class="card"><div class="logo"></div>${name(c)}<img class="qr" src="${c.img}" alt="">${line(c.hint, 0.47)}${line(c.hintEn, 0.53, true)}</div>`;
  return `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>
@page{size:A4;margin:8mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;padding:.4mm;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#3a2a1f;display:grid;grid-template-columns:1fr 1fr}
.card{text-align:center;padding:3mm 0 0;height:93.2mm;break-inside:avoid;border:.35mm dotted #8d7f75;margin:0 -.35mm -.35mm 0}
.logo{height:16mm;background:url(${LOGO_COLOR}) center/contain no-repeat}
.name{width:45mm;height:10.5mm;margin:2mm auto 3.5mm;background:#a03a20;color:#fff;border-radius:2.5mm;display:flex;flex-direction:column;justify-content:center;align-items:center;line-height:1.15}
.name b{font-size:14.5px;font-weight:700}.name small{font-size:11px;font-weight:700}
.table{flex-direction:row}.table b{font-size:15.5px;flex:1 1 0;text-align:center;line-height:1}
.table strong{flex:none;width:8.6mm;height:8.6mm;border-radius:50%;background:#fff;color:#a03a20;font-size:21px;font-weight:700;line-height:8.2mm;text-align:center}
.qr{display:block;width:45mm;height:45mm;margin:0 auto 2.5mm}
.line{display:block;width:45mm;margin:0 auto;font-weight:700;fill:#3a2a1f;overflow:visible}
</style><body>${cards.map(card).join('')}</body></html>`;
}

// ملخص اليوم بالتفاصيل على ورق الكاشير الحراري
function daySlip(s, settings) {
  const line = (label, value) => `<tr><td>${esc(label)}</td><td class="v">${value}</td></tr>`;
  const part = (title, rows) => (rows.length ? `<hr><b>${title}</b><table>${rows.join('')}</table>` : '');
  const t = s.totals;
  const closed = !!s.closed_at;
  return page(`${logo(settings)}<h1>ملخص اليوم</h1><div class="c">${esc(s.business_date)}<br>${closed ? `قفل: ${esc(s.closed_by)} — ${esc(s.closed_at)}` : 'اليوم لسه مفتوح'}</div>
${part('المبيعات', [line('عدد الأوردرات', t.orders), line('إجمالي المبيعات', n(t.gross)), line('الخصومات', n(t.discount)), line('الضيافة', n(t.hospitality)), ...(t.events ? [line('رسوم حجز ومناسبات', n(t.events))] : []), line('صافي المبيعات', n(t.net))])}
${part('المحصّل', [...s.payments.map((p) => line(p.method, n(p.amount))), ...(s.creditTotal ? [line('آجل على عملاء', n(s.creditTotal))] : [])])}
${part('الدرج', [line('العهدة', n(s.opening_cash)), line('مبيعات كاش', n(s.cashSales)), ...(s.depositCash ? [line('ديبوزيت حجوزات كاش', n(s.depositCash))] : []), ...(s.depositElectronic ? [line('ديبوزيت حجوزات إلكتروني', n(s.depositElectronic))] : []), ...(s.collectedCash ? [line('تحصيل آجل كاش', n(s.collectedCash))] : []), ...(s.collectedElectronic ? [line('تحصيل آجل إلكتروني', n(s.collectedElectronic))] : []), line('مصروفات من الدرج', n(s.cashSpent)), ...(s.ownerCash ? [line('مسحوبات صاحب الكافيه (كاش)', n(s.ownerCash))] : []), ...(s.transferOut ? [line('اتحول من الدرج لخزنة تانية', n(s.transferOut))] : []), ...(s.transferIn ? [line('اتحول للدرج من خزنة تانية', n(s.transferIn))] : []), line('المفروض كاش', n(s.expectedCash)),
    ...(closed ? [line('الفعلي كاش', n(s.actual_cash)), line('عجز / زيادة', n(s.actual_cash - s.expected_cash)), ...(s.charged ? [line(`خصم العجز على ${esc(s.charged.name)}`, n(s.charged.amount))] : []), line('المفروض إلكتروني', n(s.expectedElectronic)), line('الفعلي إلكتروني', n(s.actual_electronic))] : [line('المفروض إلكتروني', n(s.expectedElectronic))])])}
${part('اللي دخل', s.receipts.map((r) => line(`#${r.id} ${r.table_no ? `ترابيزة ${r.table_no}` : 'تيك أواي'} — ${r.method}`, n(r.amount))))}
${part('آجل النهارده على العملاء', (s.credits || []).map((c) => line(`#${c.id} ${c.customer}`, n(c.amount))))}
${part('تحصيل آجل من العملاء', (s.collections || []).map((c) => line(`${c.customer} — ${c.method}`, n(c.amount))))}
${part('ديبوزيت الحجوزات', (s.deposits || []).map((d) => line(`حجز #${d.event_id} ${d.customer} — ${d.method}`, n(d.amount))))}
${part('الأصناف المباعة', s.products.map((p) => line(`${p.qty} × ${p.name}`, n(p.sales))))}
${part('مصروفات الدرج', s.expenses.map((e) => line(e.note ? `${e.category} (${e.note})` : e.category, n(e.amount))))}
${part('تحويل من خزنة لخزنة', (s.transfers || []).map((r) => line(`${r.method} ← ${r.to_method}: ${r.reason} — أخدها ${r.taken_by}، سجلها ${r.by}`, n(r.amount))))}
${part('خاص بصاحب الكافيه', (s.owner || []).map((r) => line(`${r.kind}: ${r.details}`, n(r.amount))))}
${part('ضيافة معلقة', (s.held || []).map((h) => line(`#${h.id} ${h.reason}`, n(h.due))))}
${part('الويترز', s.waiters.map((w) => line(`${w.name} (${w.orders})`, n(w.sales))))}
${part('الكاشير', s.cashiers.map((w) => line(`${w.name} (${w.orders})`, n(w.sales))))}
${s.note ? `<hr><div>${esc(s.note)}</div>` : ''}`, settings);
}

// تقارير الفترة: نفس اللي على الشاشة بس متظبط للورق
// doc = { title, range, dir, kpis: [[label, value]], tables: [{ title, headers, rows, nums, totals, half, bars }] }
const isNeg = (v) => /^-\d/.test(String(v));
// الأرقام (خصوصاً السالب والنسبة) بتتكتب من الشمال لليمين حتى في العربي
const num = (v) => (/^-?[\d.,]+%?$/.test(String(v)) ? `<span dir="ltr">${esc(v)}</span>` : esc(v));

function reportA4(doc, settings, landscape = false) {
  const dir = doc.dir === 'ltr' ? 'ltr' : 'rtl';
  const cell = (v, isNum, tag = 'td') => `<${tag} class="${isNum ? 'num' : ''}${isNeg(v) ? ' neg' : ''}">${num(v)}</${tag}>`;
  const table = (t) => {
    const max = t.bars ? Math.max(1, ...t.bars.map((b) => Math.abs(b))) : 0;
    const bar = (i) => (t.bars ? `<td class="barcell"><div class="bar"><i style="width:${(Math.abs(t.bars[i]) / max) * 100}%"></i></div></td>` : '');
    const numeric = (j) => (t.nums || []).includes(j);
    return `<section><h2>${esc(t.title)}</h2><table>
<thead><tr>${t.headers.map((h, j) => `<th class="${numeric(j) ? 'num' : ''}">${esc(h)}</th>`).join('')}${t.bars ? '<th></th>' : ''}</tr></thead>
<tbody>${t.rows.length ? t.rows.map((r, i) => `<tr>${r.map((c, j) => cell(c, numeric(j))).join('')}${bar(i)}</tr>`).join('') : `<tr><td colspan="${t.headers.length + (t.bars ? 1 : 0)}" class="empty">${dir === 'rtl' ? 'لا يوجد' : 'None'}</td></tr>`}</tbody>
${t.totals ? `<tfoot><tr>${t.totals.map((c, j) => cell(c, numeric(j))).join('')}${t.bars ? '<td></td>' : ''}</tr></tfoot>` : ''}
</table></section>`;
  };
  // الجداول الصغيرة جنب بعض اتنين اتنين
  let body = '';
  for (let i = 0; i < doc.tables.length; i++) {
    const t = doc.tables[i];
    if (t.half && doc.tables[i + 1]?.half) { body += `<div class="pair">${table(t)}${table(doc.tables[i + 1])}</div>`; i++; } else body += table(t);
  }
  const printed = new Date().toLocaleString(dir === 'rtl' ? 'ar-EG-u-nu-latn' : 'en-GB');
  return `<!doctype html><html lang="${dir === 'rtl' ? 'ar' : 'en'}" dir="${dir}"><meta charset="utf-8"><style>
@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:11mm 10mm}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}
body{font-family:Tahoma,Arial,sans-serif;font-size:${landscape ? 10.5 : 11.5}px;color:#1d1612;margin:0}
header{display:flex;justify-content:space-between;align-items:center;border-bottom:2.5px solid #97432a;padding-bottom:7px;margin-bottom:8px}
header img{height:19mm}h1{font-size:19px;margin:0 0 3px;color:#97432a}.meta{color:#555;font-size:11px;line-height:1.5}
.kpis{display:grid;grid-template-columns:repeat(${landscape ? 6 : 4},1fr);gap:5px;margin:6px 0}
.kpi{border:1px solid #d9cbb8;border-radius:5px;padding:5px 8px;background:#fbf7f0;break-inside:avoid}
.kpi small{display:block;color:#6b5443;font-size:9.5px}.kpi b{font-size:14px;white-space:nowrap}
section{break-inside:auto;margin-top:10px}
h2{font-size:12.5px;margin:0 0 4px;color:#3a2a1f;border-inline-start:3px solid #97432a;padding-inline-start:6px;break-after:avoid}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}tfoot{display:table-row-group}
th{background:#efe4d4;font-weight:bold}th,td{border:1px solid #cdbfae;padding:3px 5px;text-align:start;vertical-align:top}
.num{text-align:end;white-space:nowrap;font-variant-numeric:tabular-nums}
tbody tr:nth-child(even) td{background:#faf6ef}tfoot td{font-weight:bold;background:#efe4d4}tr{break-inside:avoid}
.neg{color:#b3261e}.empty{text-align:center;color:#777}
.barcell{width:24%}.bar{background:#efe4d4;height:8px;border-radius:4px}.bar i{display:block;height:100%;background:#97432a;border-radius:4px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:0 12px;align-items:start}
footer{margin-top:12px;color:#777;font-size:9.5px;display:flex;justify-content:space-between;border-top:1px solid #ddd;padding-top:4px}
</style><body>
<header><div><h1>${esc(doc.title)}</h1><div class="meta">${esc(doc.range)}<br>${esc(settings.cafeName || 'Jireh')}</div></div><img src="${LOGO}" alt=""></header>
${doc.kpis?.length ? `<div class="kpis">${doc.kpis.map(([l, v]) => `<div class="kpi"><small>${esc(l)}</small><b class="${isNeg(v) ? 'neg' : ''}">${num(v)}</b></div>`).join('')}</div>` : ''}
${body}
<footer><span>Jireh POS</span><span>${esc(printed)}</span></footer>
</body></html>`;
}

// نفس التقرير على ورق الريسيت: كل سطر في الجدول بيبقى بلوك صغير
function reportSlip(doc, settings) {
  const dir = doc.dir === 'ltr' ? 'ltr' : 'rtl';
  const LIMIT = 150;
  const line = (label, value, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="v">${num(value)}</td></tr>`;
  const block = (headers, r, title) => `<div class="blk"><b>${esc(title ?? r[0])}</b>${headers.slice(1).map((h, j) => (r[j + 1] && r[j + 1] !== '—'
    ? `<div class="kv"><span>${esc(h)}</span><span>${num(r[j + 1])}</span></div>` : '')).join('')}</div>`;
  const table = (t) => {
    const rows = t.rows.slice(0, LIMIT);
    const more = t.rows.length - rows.length;
    const total = dir === 'rtl' ? 'الإجمالي' : 'Total';
    const inner = t.headers.length <= 3
      ? `<table>${rows.map((r) => line(`${esc(r[0])}${r.length === 3 && r[1] !== '—' ? ` <small>${num(r[1])}</small>` : ''}`, r[r.length - 1])).join('')}${t.totals ? line(`<b>${esc(total)}</b>`, t.totals[t.totals.length - 1], 'big') : ''}</table>`
      : `${rows.map((r) => block(t.headers, r)).join('')}${t.totals ? block(t.headers, t.totals, total) : ''}`;
    return `<hr><div class="tt">${esc(t.title)}</div>${t.rows.length ? inner : `<div class="c">${dir === 'rtl' ? 'لا يوجد' : 'None'}</div>`}${more > 0 ? `<div class="c">… +${more} (A4)</div>` : ''}`;
  };
  return page(`<style>.tt{font-weight:bold;font-size:1.1em;margin:2px 0 4px}.blk{border-bottom:1px dotted #000;padding:3px 0}.kv{display:flex;justify-content:space-between;gap:6px;font-size:.92em}small{font-size:.85em}</style>
${logo(settings)}<h1>${esc(doc.title)}</h1><div class="c">${esc(doc.range)}<br>${esc(new Date().toLocaleString(dir === 'rtl' ? 'ar-EG-u-nu-latn' : 'en-GB'))}</div>
${doc.kpis?.length ? `<hr><table>${doc.kpis.map(([l, v]) => line(esc(l), v)).join('')}</table>` : ''}
${doc.tables.map(table).join('')}<hr>`, settings, dir);
}

module.exports = { reportA4, reportSlip, daySlip, kitchen, customer, booking, shift, salary, rent, daily, qrSheet };
