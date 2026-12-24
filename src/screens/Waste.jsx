// الهالك من الكاشير: اختار الموظف اللي حصل منه، والصنف، والكمية
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { Field, call, fmt, useUi, matches } from '../ui';

export default function Waste() {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ kind: 'خطأ', what: 'product', productId: '', ingredientId: '', qty: '1', employeeId: '', note: '' });
  const [search, setSearch] = useState('');
  const load = () => run(async () => setData(await call('wasteLists')));
  useEffect(() => { load(); }, []);
  if (!data) return <Loader />;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const list = form.what === 'product' ? data.products : data.ingredients;
  const found = (rows) => rows.filter((x) => matches(`${x.name} ${x.name_en || ''}`, search));
  // اللي اسمه فيه الجملة زي ما هي الأول
  const phrase = (x) => (matches(x.name.replace(/\s+/g, '_'), search.trim().replace(/\s+/g, '_')) ? 0 : 1);
  const shown = search ? found(list).sort((a, b) => phrase(a) - phrase(b)) : list;
  // مفيش نتيجة هنا بس موجود في النوع التاني (منتج / خامة)
  const other = search && !shown.length ? found(form.what === 'product' ? data.ingredients : data.products).length : 0;
  // المتحدد لازم يكون ظاهر قدامه، ولو البحث طلّع صنف واحد بيتحدد لوحده
  const key = form.what === 'product' ? 'productId' : 'ingredientId';
  const picked = shown.find((x) => String(x.id) === String(form[key])) || (search && shown.length === 1 ? shown[0] : null);
  const none = !data.employees.length;
  const kind = none && form.kind === 'خطأ' ? 'طبيعي' : form.kind;
  const switchTo = (what) => setForm({ ...form, what, kind: what === 'product' && form.kind === 'صلاحية' ? 'خطأ' : form.kind });
  const submit = (e) => {
    e.preventDefault();
    if (!picked) { toast(search && !shown.length ? `مفيش صنف اسمه «${search}» — راجع البحث` : 'اختار الصنف من القايمة الأول', true); return; }
    run(async () => {
      const r = await call('addWaste', { kind, [key]: picked.id, qty: form.qty, employeeId: Number(form.employeeId) || undefined, note: form.note });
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
              <select value={kind} onChange={set('kind')}>{!none && <option value="خطأ">غلط موظف</option>}<option value="طبيعي">هالك طبيعي</option>{form.what === 'ingredient' && !none && <option value="صلاحية">انتهت صلاحيته</option>}</select>
            </label>
            {none ? <p className="warn-line">مفيش موظفين متسجلين، فمتاح «هالك طبيعي» بس. لتسجيل الموظفين: شؤون العاملين ← الموظفين والهيكل.</p> : <label className="field"><span>الموظف {kind === 'طبيعي' ? '(اختياري)' : '(إجباري)'}</span>
              <select required={kind !== 'طبيعي'} value={form.employeeId} onChange={set('employeeId')}>
                <option value="">— اختار —</option>
                {data.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>}
            <div className="chips">
              <button type="button" className={form.what === 'product' ? 'on' : ''} onClick={() => switchTo('product')}>مشروب / منتج</button>
              <button type="button" className={form.what === 'ingredient' ? 'on' : ''} onClick={() => switchTo('ingredient')}>خامة</button>
            </div>
            <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
            <span className="field-title">الصنف</span>
            <div className="pick-list">
              {shown.map((x) => <button type="button" key={x.id} className={picked?.id === x.id ? 'on' : ''} onClick={() => setForm({ ...form, [key]: x.id })}>{x.name}{x.unit ? ` (${x.unit})` : ''}</button>)}
              {!shown.length && <p>مفيش نتيجة</p>}
            </div>
            {other > 0 && <button type="button" onClick={() => switchTo(form.what === 'product' ? 'ingredient' : 'product')}>«{search}» موجود في {form.what === 'product' ? 'الخامات' : 'المنتجات'} — دوس هنا</button>}
            {picked && <p className="muted-line">المختار: <b>{picked.name}</b></p>}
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
