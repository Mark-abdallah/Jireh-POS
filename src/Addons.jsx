// اختيار الإضافات مع الصنف: الدوسة تضيف واحدة، والزيادة بالعدد. واحدة للكاشير ولمنيو العميل
import { fmt } from './ui';

export const MAX_EACH = 5;
// { رقم الإضافة: عدد } ← اللي بيتبعت مع الصنف
export const picked = (value) => Object.entries(value || {}).filter(([, n]) => n > 0).map(([id, n]) => ({ id: Number(id), n }));
export const addonsPrice = (list, value) => list.reduce((s, a) => s + a.price * (value[a.id] || 0), 0);
export const addonsOf = (product, menu) => (product.addons || []).map((id) => (menu.addons || []).find((a) => a.id === id)).filter(Boolean);

// تحت عنوان «إضافات» الاسم من غير كلمة إضافة
export const short = (name) => name.replace(/^[إا]ضاف[ةه]\s+(?=\S)/, '');

export function AddonPicker({ list, value, onChange, name = (a) => short(a.name), free = 'مجانا', className = '' }) {
  const set = (id, n) => onChange({ ...value, [id]: Math.max(0, Math.min(MAX_EACH, n)) });
  return (
    <div className={`addons ${className}`}>
      {list.map((a) => {
        const n = value[a.id] || 0;
        return (
          <div key={a.id} className={n ? 'addon on' : 'addon'}>
            <button type="button" aria-pressed={!!n} onClick={() => set(a.id, n ? 0 : 1)}><b>{name(a)}</b><small>{a.price ? `+ ${fmt(a.price)} ج` : free}</small></button>
            {n > 0 && (
              <span className="qty">
                <button type="button" aria-label="أقل" onClick={() => set(a.id, n - 1)}>−</button><span>{n}</span><button type="button" aria-label="أكتر" disabled={n >= MAX_EACH} onClick={() => set(a.id, n + 1)}>+</button>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
