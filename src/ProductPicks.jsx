import { useState } from 'react';
import { matches } from './ui';

// منتجات مقسّمة بالأقسام وكل واحد عليه علامة. choice فيها اللي اتغير بس
export default function ProductPicks({ list, choice, onChange }) {
  const [search, setSearch] = useState('');
  const on = (p) => choice[p.id] ?? !!p.choice;
  const flip = (some, value) => onChange({ ...choice, ...Object.fromEntries(some.map((p) => [p.id, value])) });
  const groups = new Map();
  for (const p of list) if (matches(`${p.name} ${p.category}`, search)) groups.set(p.category, [...(groups.get(p.category) || []), p]);
  return (
    <>
      <input type="search" placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="bulk-list sweet-products">
        {[...groups].map(([name, some]) => (
          <div key={name}>
            <b>{name} <button type="button" onClick={() => flip(some, !some.every(on))}>{some.every(on) ? 'شيل الكل' : 'اختار الكل'}</button></b>
            {some.map((p) => <label className="check" key={p.id}><input type="checkbox" checked={on(p)} onChange={(e) => flip([p], e.target.checked)} /> <span>{p.name}</span></label>)}
          </div>
        ))}
      </div>
    </>
  );
}
