import { createPortal } from 'react-dom';
import { createContext, useContext, useEffect, useRef, useState } from 'react';

// toast / ask (بديل prompt اللي مش شغال في Electron)
export const Ui = createContext(null);
export const useUi = () => useContext(Ui);
// الطباعة بتعرف لغة البرنامج علشان فاتورة العميل تطلع بيها
export const call = (name, args) => window.pos.call(name, name === 'print' ? { ...args, lang } : args);
// أي خطأ من المتصفح نفسه (بالإنجليزي) بيتقال بالعربي، والرسايل العربي زي ما هي
export function arabicError(e) {
  const text = String(e?.message || e || '');
  if (/[\u0621-\u064A]/.test(text)) return text.replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
  console.error(e);
  if (/fetch|network|load failed/i.test(text)) return 'مفيش اتصال بجهاز الكاشير. اتأكد إن البرنامج مفتوح عليه وإنك على نفس الواي فاي';
  if (/quota/i.test(text)) return 'مساحة التخزين على الجهاز ده خلصت. فضّي مساحة وجرّب تاني';
  return `حصلت مشكلة في الشاشة دي. ارجع للشاشة اللي قبلها وجرّب تاني، ولو اتكررت ابعت صورة الرسالة للدعم (كود: ${text.slice(0, 120)})`;
}

// رسايل الخانات الناقصة أو الغلط: بتقول اسم الخانة والغلط فين بدل رسالة ويندوز الإنجليزي
const fieldName = (el) => (el.closest('label')?.querySelector('span')?.textContent || el.placeholder || el.getAttribute('aria-label') || '').replace(/[*:]/g, '').trim();
// خانات الأرقام: أرقام بس (العربي بيتحول لإنجليزي)، ومن غير ما الرقم يتغير بسكرول الماوس أو الأسهم
const isNumber = (el) => el instanceof HTMLInputElement && el.type === 'number';
export function numbersOnly() {
  document.addEventListener('beforeinput', (event) => {
    const el = event.target;
    if (!isNumber(el) || !event.data || event.isComposing) return;
    // فاصلة الآلاف بتتشال (1,500 = 1500) علشان متتقريش قروش
    const text = event.data.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
      .replace(/٫/g, '.').replace(/[,،٬]/g, '').trim();
    // السالب بس في الخانات اللي مالهاش حد أدنى (زي رصيد المخزن)
    const valid = (el.min === '' || Number(el.min) < 0 ? /^-?[\d.]*$/ : /^[\d.]*$/).test(text) && (text.match(/\./g) || []).length <= 1;
    if (valid && text === event.data) return;
    event.preventDefault();
    if (valid && text) document.execCommand('insertText', false, text);
  }, true);
  document.addEventListener('keydown', (event) => {
    if (isNumber(event.target) && ['ArrowUp', 'ArrowDown'].includes(event.key)) event.preventDefault();
  }, true);
  // الخانة بتسيب المؤشر أول ما الماوس يتحرك عليها، فالرقم مبيتغيرش والصفحة بتتحرك لوحدها.
  // passive: السكرول مبيستناش الكود خالص
  document.addEventListener('wheel', (event) => {
    if (isNumber(event.target) && document.activeElement === event.target && !event.ctrlKey) event.target.blur();
  }, { capture: true, passive: true });
}

export function arabicValidation() {
  document.addEventListener('invalid', (event) => {
    const el = event.target;
    const v = el.validity;
    if (!v || (v.customError && Object.keys(ValidityState.prototype).filter((k) => v[k]).length === 1)) return;
    const name = fieldName(el) ? `«${fieldName(el)}»` : 'الخانة دي';
    el.setCustomValidity(v.valueMissing ? `${name} لازم تتكتب` : v.rangeUnderflow ? `${name} أقل رقم مسموح ${el.min}` : v.rangeOverflow ? `${name} أكبر رقم مسموح ${el.max}`
      : v.badInput ? `${name} لازم تكون ${el.type === 'number' ? 'رقم' : 'تاريخ أو وقت صحيح'}` : v.stepMismatch ? `${name} الرقم ده مش مقبول` : v.tooLong || v.tooShort ? `${name} طولها مش مظبوط` : `${name} مكتوبة غلط`);
  }, true);
  const clear = (event) => event.target.setCustomValidity?.('');
  document.addEventListener('input', clear, true);
  document.addEventListener('change', clear, true);
}
// البحث ميفرقش بين أ وإ وآ وا، ولا ة وه، ولا ى وي، ولا الكابيتال: "ايس تي" بتلاقي "آيس تي"
const plain = (text) => String(text ?? '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064B-\u0652\u0640]/g, '');
import { lang } from './i18n';
export { simple } from './i18n';
export const matches = (text, search) => { const hay = plain(text); return plain(search).split(/\s+/).every((word) => hay.includes(word)); };
// كميات الخامات: الأرقام الصغيرة (0.018 كيلو) بتبان كاملة
export const fmtQty = (v) => { const n = Number(v) || 0; const p = Math.abs(n) < 10 ? 10000 : 100; return (Math.round(n * p) / p).toLocaleString('en-US', { maximumFractionDigits: 4 }); };
export const fmt = (v) => (Math.round((Number(v) || 0) * 100) / 100).toLocaleString('en-US');
export const today = () => new Date().toLocaleDateString('en-CA');
// المستخدم يقدر يعمل الحاجة دي؟ (من شاشة الصلاحيات)
export const can = (user, feature) => !user?.closed?.includes(feature) && (user?.role === 'owner' || user?.role === 'programmer' || !!user?.features?.includes(feature));

// بنصغّر الصورة قبل ما تتبعت (صورة الحضور أو الكشف الطبي)
export function shrinkImage(file, size = 900, stamp = '') {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, size / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      // الاسم والتاريخ مكتوبين على الصورة نفسها
      if (stamp) {
        const h = Math.max(22, Math.round(canvas.height * 0.07));
        ctx.fillStyle = 'rgba(0,0,0,.6)';
        ctx.fillRect(0, canvas.height - h, canvas.width, h);
        ctx.fillStyle = '#fff';
        ctx.font = `${Math.round(h * 0.6)}px sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillText(stamp, canvas.width / 2, canvas.height - h / 2, canvas.width - 10);
      }
      URL.revokeObjectURL(image.src);
      resolve(canvas.toDataURL('image/jpeg', 0.7));
    };
    image.onerror = () => reject(new Error('الصورة مش مقروءة'));
    image.src = URL.createObjectURL(file);
  });
}

// كل نافذة بتتحط في آخر الصفحة لحظة فتحها: اللي يتفتح من جوه نافذة (زي فاتورة من الأوردرات السابقة) يظهر فوقها مش تحتها
export function Modal({ title, onClose, children, wide }) {
  return createPortal(
    <div className="overlay">
      <div className={`modal${wide ? ` ${wide === true ? 'wide' : wide}` : ''}`}>
        <header><h2>{title}</h2><button className="ghost" onClick={onClose}>✕</button></header>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// المورد بيتختار من قائمة الموردين المسجلين
export function SupplierSelect({ value, onChange, list = [], label = 'المورد' }) {
  return (
    <label className="field"><span>{label}</span>
      <select value={value || ''} onChange={onChange}>
        <option value="">— بدون مورد —</option>
        {list.map((s) => <option key={s} value={s}>{s}</option>)}
        {value && !list.includes(value) && <option value={value}>{value}</option>}
      </select>
    </label>
  );
}

const afterDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };

// ميعاد سداد الآجل + اختيارات سريعة
export function DueDate({ value, onChange }) {
  return (
    <div className="field">
      <span>ميعاد السداد</span>
      <input type="date" value={value || ''} min={afterDays(0)} onChange={(e) => onChange(e.target.value)} />
      <div className="chips quick">
        {[['بعد أسبوع', 7], ['بعد أسبوعين', 14], ['بعد شهر', 30]].map(([label, n]) => (
          <button type="button" key={n} className={value === afterDays(n) ? 'on' : ''} onClick={() => onChange(afterDays(n))}>{label}</button>
        ))}
      </div>
    </div>
  );
}

// حالة ميعاد السداد بالكلام
export const dueText = (days) => (days === null || days === undefined ? '' : days < 0 ? `متأخر ${-days} يوم` : days === 0 ? 'النهارده' : `فاضل ${days} يوم`);
export const dueClass = (days, soon = 3) => (days === null || days === undefined ? '' : days <= 0 ? 'due late' : days <= soon ? 'due soon' : 'due');

export function Field({ label, ...props }) {
  return <label className="field"><span>{label}</span><input {...props} /></label>;
}

// خانة باسورد فيها عين: بتورّي اللي اتكتب (عربي أو إنجليزي)
export function PasswordInput({ label, ...props }) {
  const [shown, setShown] = useState(false);
  const input = (
    <span className="pw-wrap">
      <input {...props} type={shown ? 'text' : 'password'} autoComplete="off" />
      <button type="button" className="eye" title="إظهار / إخفاء" onClick={() => setShown(!shown)}>{shown ? '🙈' : '👁'}</button>
    </span>
  );
  return label ? <label className="field"><span>{label}</span>{input}</label> : input;
}

// صورة إثبات (فاتورة أو إيصال دفع): بتتصور أو بتتاخد من المعرض وبتتصغّر قبل الحفظ
// صورة من الموبايل: كود QR بيفتح الكاميرا على الموبايل، والصورة بترجع هنا لوحدها
function PhoneSnap({ onPhoto, onClose, title = 'صوّر الريسيت بالموبايل', onFile }) {
  const done = useRef(onPhoto);
  done.current = onPhoto;
  const [qr, setQr] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    let timer;
    (async () => {
      try {
        const { token } = await call('photoSlot');
        const code = await call('photoQr', { token });
        if (!alive) return;
        setQr(code);
        const poll = async () => {
          try {
            const { photo } = await call('slotPhoto', { token });
            if (!alive) return;
            if (photo) { done.current(photo); onClose(); return; }
            timer = setTimeout(poll, 1500);
          } catch (e) { if (alive) setError(e.message); }
        };
        poll();
      } catch (e) { if (alive) setError(e.message); }
    })();
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  return (
    <Modal title={title} onClose={onClose}>
      {error ? <p className="warn">{error}</p> : !qr ? <p>بيتجهز…</p> : (
        <div className="snap-qr">
          <img src={qr.img} alt="" />
          <p>افتح كاميرا الموبايل (على واي فاي المحل) وصوّر الكود ده، وبعدين صوّر الريسيت أو اختار صورته من الموبايل. الصورة هتيجي هنا لوحدها.</p>
          <small dir="ltr" className="snap-url">{qr.url}</small>
          <small>مستني الصورة…</small>
        </div>
      )}
      {onFile && <label className="pick-file">🖼️ اختار صورة من الجهاز<input type="file" accept="image/*" hidden onChange={onFile} /></label>}
    </Modal>
  );
}

// auto: الكود يفتح لوحده (كل قيمة جديدة بتفتحه تاني لو لسه مفيش صورة)
export function ProofPhoto({ value, onChange, label = 'صورة الفاتورة / الإيصال', required = false, auto = false, title }) {
  const { conn } = useUi() || {};
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(false);
  useEffect(() => { if (auto && !value && conn?.mode === 'main') setPhone(true); }, [auto]);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try { onChange(await shrinkImage(file, 1100)); } catch { onChange(''); }
    setBusy(false);
  };
  return (
    <div className="proof">
      <label className="field"><span>{label}{required ? ' *' : ''}</span>
        {window.pos?.remote ? (
          <span className="pick-two">
            <span className="pick-file">📷 صوّر<input type="file" accept="image/*" capture="environment" onChange={pick} /></span>
            <span className="pick-file">🖼️ من الصور<input type="file" accept="image/*" onChange={pick} /></span>
          </span>
        ) : <input type="file" accept="image/*" onChange={pick} />}
      </label>
      {!window.pos?.remote && !value && <button type="button" onClick={() => setPhone(true)}>📱 صوّر بالموبايل</button>}
      {phone && <PhoneSnap onPhoto={onChange} onClose={() => setPhone(false)} title={title} onFile={(e) => { setPhone(false); pick(e); }} />}
      {busy && <small>بتتجهز…</small>}
      {value && <img className="proof-thumb" src={value} alt="" onClick={() => onChange('')} title="اضغط لمسح الصورة" />}
    </div>
  );
}

// صورة أي دفع إلكتروني: أول ما تتختار الطريقة الكود بيفتح لوحده
export function PayProof({ method, value, onChange, auto = true, label }) {
  const [need, setNeed] = useState(true);
  useEffect(() => { call('settings').then((s) => setNeed((s.payPhotos || s.requirePhotos) !== '0')).catch(() => {}); }, []);
  if (!method || method === 'كاش' || method === 'آجل') return null;
  return <ProofPhoto key={method} auto={auto} value={value} onChange={onChange} required={need} label={label || `صورة إيصال ${method}`} title={`صوّر إيصال ${method}`} />;
}

// عرض صورة إثبات محفوظة على الجهاز
export function ProofView({ file, label = 'الصورة' }) {
  const [src, setSrc] = useState(null);
  if (!file) return null;
  return (
    <>
      <button onClick={async (e) => { e.stopPropagation(); setSrc(await call('proofPhoto', { file }) || 'none'); }}>{label}</button>
      {src && (
        <Modal title={label} onClose={() => setSrc(null)}>
          {src === 'none' ? <p>الصورة مش موجودة على الجهاز ده</p> : <img className="proof-full" src={src} alt="" />}
        </Modal>
      )}
    </>
  );
}

// التحديث كل كام ثانية ميعيدش رسم الشاشة لو مفيش جديد: setX(same(next))
export const same = (next) => (old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next);
