import { createContext, useContext } from 'react';

// toast / ask (بديل prompt اللي مش شغال في Electron)
export const Ui = createContext(null);
export const useUi = () => useContext(Ui);
export const call = (name, args) => window.pos.call(name, args);
export const fmt = (v) => (Math.round((Number(v) || 0) * 100) / 100).toLocaleString('en-US');
export const today = () => new Date().toLocaleDateString('en-CA');
// المستخدم يقدر يعمل الحاجة دي؟ (من شاشة الصلاحيات)
export const can = (user, feature) => user?.role === 'owner' || !!user?.features?.includes(feature);

// بنصغّر الصورة قبل ما تتبعت (صورة الحضور أو الكشف الطبي)
export function shrinkImage(file, size = 900, type = 'image/jpeg') {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, size / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(image.src);
      resolve(canvas.toDataURL(type, 0.7));
    };
    image.onerror = () => reject(new Error('الصورة مش مقروءة'));
    image.src = URL.createObjectURL(file);
  });
}

export function Modal({ title, onClose, children, wide }) {
  return (
    <div className="overlay">
      <div className={`modal${wide ? ' wide' : ''}`}>
        <header><h2>{title}</h2><button className="ghost" onClick={onClose}>✕</button></header>
        {children}
      </div>
    </div>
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
