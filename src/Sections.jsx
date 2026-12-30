// القسم اللي شغال عليه: اختيار واحد مشترك بين المنتجات والوصفات والتسعير، وبيفضل محفوظ لحد ما يغيره
import { useSyncExternalStore } from 'react';

const KEY = 'work-section';
const watchers = new Set();
const watch = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };
const read = () => localStorage.getItem(KEY) || '';
export const pick = (name) => { localStorage.setItem(KEY, name); watchers.forEach((fn) => fn()); };

// list: المنتجات. بيرجع القسم المختار، ولو القسم اتمسح أو اسمه اتغير بيرجع لكل الأقسام
export function useSection(list) {
  const saved = useSyncExternalStore(watch, read);
  const section = (list || []).some((p) => p.category === saved) ? saved : '';
  return { section, inSection: (p) => !section || p.category === section };
}

export function Sections({ list, section }) {
  const counts = new Map();
  for (const p of list) counts.set(p.category, (counts.get(p.category) || 0) + 1);
  return (
    <div className="chips sections" role="group" aria-label="القسم">
      <button type="button" className={section ? '' : 'on'} aria-pressed={!section} onClick={() => pick('')}><span>كل الأقسام</span> <small>{list.length}</small></button>
      {[...counts].map(([name, count]) => (
        <button type="button" key={name} className={section === name ? 'on' : ''} aria-pressed={section === name} onClick={() => pick(name)}><span>{name}</span> <small>{count}</small></button>
      ))}
    </div>
  );
}

// اختيار القسم من الموجود، أو كتابة قسم جديد
export const SectionNames = ({ id, list }) => <datalist id={id}>{[...new Set(list.map((p) => p.category))].map((c) => <option key={c} value={c} />)}</datalist>;
