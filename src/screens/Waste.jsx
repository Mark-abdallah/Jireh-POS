// الهالك من الكاشير: اختار الموظف اللي حصل منه، والصنف، والكمية
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { Field, call, fmt, useUi } from '../ui';

export default function Waste() {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ kind: 'صلاحية', what: 'ingredient', productId: '', ingredientId: '', qty: '1', employeeId: '', note: '' });
  const [search, setSearch] = useState('');
  const load = () => run(async () => setData(await call('wasteLists')));
  useEffect(() => { load(); }, []);
  if (!data) return <Loader />;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const list = form.what === 'product' ? data.products : data.ingredients;
  const shown = list.filter((x) => `${x.name} ${x.name_en || ''}`.toLowerCase().includes(search.toLowerCase()));
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await call('addWaste', { kind: form.kind, productId: form.what === 'product' ? Number(form.productId) || undefined : undefined, ingredientId: form.what === 'product' ? undefined : Number(form.ingredientId) || undefined, qty: form.qty, employeeId: Number(form.employeeId) || undefined, note: form.note });
      toast(r.charge ? `اتسجل — التحميل على الموظف ${fmt(r.charge)} ج (المرة رقم ${r.nth})` : 'اتسجل');
      setForm({ ...form, qty: '1', note: '' });
      load();
    });
  };
  return (
    <div className="page">
      <div className="grid">
        <div className="card">
          <h2>تسجيل هالك</h2>
          <form onSubmit={submit}>
            <label className="field"><span>النوع</span>
              <select value={form.kind} onChange={set('kind')}><option value="خطأ">غلط موظف</option><option value="طبيعي">هالك طبيعي</option>{form.what === 'ingredient' && <option value="صلاحية">انتهت صلاحيته</option>}</select>
            </label>
            <label className="field"><span>الموظف {form.kind === 'طبيعي' ? '(اختياري)' : '(إجباري)'}</span>
              <select value={form.employeeId} onChange={set('employeeId')}>
                <option value="">— اختار —</option>
                {data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
            <div className="chips">
              <button type="button" className={form.what === 'product' ? 'on' : ''} onClick={() => setForm({ ...form, what: 'product', kind: form.kind === 'صلاحية' ? 'طبيعي' : form.kind })}>مشروب / منتج</button>
              <button type="button" className={form.what === 'ingredient' ? 'on' : ''} onClick={() => setForm({ ...form, what: 'ingredient' })}>خامة</button>
            </div>
            <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
            <label className="field"><span>الصنف</span>
              <select value={form.what === 'product' ? form.productId : form.ingredientId} onChange={set(form.what === 'product' ? 'productId' : 'ingredientId')} size={6}>
                {shown.map((x) => <option key={x.id} value={x.id}>{x.name}{x.unit ? ` (${x.unit})` : ''}</option>)}
              </select>
            </label>
            <Field label={form.what === 'product' ? 'العدد' : 'الكمية'} type="number" min="0" step="any" value={form.qty} onChange={set('qty')} />
            <Field label="السبب (إجباري)" required value={form.note} onChange={set('note')} />
            {data.rules.on && <p className="muted-line">التحميل شغال: أول مرة {data.rules.first}% ، تاني مرة {data.rules.second}% ، تالت مرة {data.rules.third}% من {data.rules.basis === 'cost' ? 'تكلفة' : 'سعر بيع'} الصنف لنفس الموظف.</p>}
            <button className="primary">تسجيل الهالك</button>
          </form>
        </div>
        <div className="card">
          <h2>اللي سجلته النهارده</h2>
          <table>
            <tbody>
              {data.mine.map((w) => <tr key={w.id}><td>{w.at.slice(11, 16)}</td><td>{w.kind}</td><td>{w.item} × {fmt(w.qty)}</td><td>{w.employee_name}</td><td><small>{w.note}</small></td></tr>)}
            </tbody>
          </table>
          {!data.mine.length && <p>لسه مفيش</p>}
        </div>
      </div>
    </div>
  );
}
