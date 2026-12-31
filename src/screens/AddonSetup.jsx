// الإضافات: شوت زيادة، صوص، واي فاي… بسعرها، ومع أنهي أقسام أو منتجات بتظهر
import { useEffect, useState } from 'react';
import { Loader } from '../Logo';
import { Lines } from './Recipes';
import { Field, Modal, call, fmt, matches, simple, useUi } from '../ui';

const flip = (list, x) => (list.includes(x) ? list.filter((v) => v !== x) : [...list, x]);

// الأقسام بتتعلّم كلها (وأي منتج جديد فيها)، والمنتجات واحد واحد من البحث
function Targets({ data, value, onChange }) {
  const [search, setSearch] = useState('');
  const inSection = (p) => value.sections.includes(p.category);
  const rows = data.products.filter((p) => !inSection(p) && (search ? matches(`${p.name} ${p.category}`, search) : value.products.includes(p.id)));
  return (
    <>
      <h3>بتظهر مع إيه؟</h3>
      <div className="chips sections">
        {data.sections.map((s) => <button type="button" key={s} className={value.sections.includes(s) ? 'on' : ''} aria-pressed={value.sections.includes(s)} onClick={() => onChange((old) => ({ ...old, sections: flip(old.sections, s) }))}>{s}</button>)}
      </div>
      <input type="search" placeholder="أو ابحث عن منتج معين" value={search} onChange={(e) => setSearch(e.target.value)} />
      {(!!rows.length || search) && (
        <div className="bulk-list"><div>
          {rows.map((p) => <label className="check" key={p.id}><input type="checkbox" checked={value.products.includes(p.id)} onChange={() => onChange((old) => ({ ...old, products: flip(old.products, p.id) }))} /> <span>{p.name}</span> <small className="tag">{p.category}</small></label>)}
          {!rows.length && <p className="muted-line">مفيش منتج بالاسم ده، أو قسمه متعلّم فوق</p>}
        </div></div>
      )}
      {!value.sections.length && !value.products.length && <p className="muted-line">من غير اختيار: بتتضاف على الأوردر لوحدها بس من زرار «+ إضافات» في شاشة البيع</p>}
    </>
  );
}

const BLANK = { name: '', nameEn: '', price: '', inMenu: false, kitchen: true, on: true, sections: [], products: [], recipe: [] };

function AddonForm({ data, addon, onClose, onDone }) {
  const { run, toast, prompt } = useUi();
  const [f, setF] = useState(addon.id ? addon : { ...BLANK, ...addon });
  const [recipe, setRecipe] = useState(addon.id ? addon.recipe : []);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const flag = (key, label) => <label className="check"><input type="checkbox" checked={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.checked })} /> {label}</label>;
  const act = (fn, done) => run(async () => { setBusy(true); try { await fn(); toast(done); onDone(); } finally { setBusy(false); } });
  return (
    <Modal title={addon.id ? 'تعديل إضافة' : 'إضافة جديدة'} wide onClose={onClose}>
      <div className="new-recipe">
        <Field label="اسم الإضافة" placeholder="مثلاً: خدمة الواي فاي، صوص كراميل" maxLength="60" value={simple(f.name)} onChange={set('name')} />
        <Field label="الاسم بالإنجليزي" dir="ltr" maxLength="60" value={f.nameEn} onChange={set('nameEn')} />
        <Field label="السعر (0 = مجانا)" type="number" min="0" step="any" value={f.price} onChange={set('price')} />
      </div>
      <Targets data={data} value={f} onChange={setF} />
      <h3>الخامات اللي بتستهلكها</h3>
      <p className="muted-line">لو خدمة زي الواي فاي سيبها فاضية، ومش هيتخصم حاجة من المخزن.</p>
      <Lines rows={recipe} setRows={(rows) => { setRecipe(rows); setTouched(true); }} ingredients={data.ingredients} />
      {flag('on', 'شغالة (شيل العلامة علشان توقفها مؤقتا)')}
      {flag('kitchen', 'تتكتب في تيكت المطبخ (شيل العلامة لو خدمة زي الواي فاي)')}
      {flag('inMenu', 'تظهر كمان لوحدها كصنف في المنيو')}
      <div className="row">
        <button type="button" className="primary" disabled={busy || !f.name.trim()} onClick={() => act(() => call('saveAddon', { ...f, recipe: undefined, rows: touched || !addon.id ? recipe : undefined }), 'اتحفظت')}>حفظ</button>
        {addon.id && <button type="button" disabled={busy} onClick={async () => { if (await prompt(`${addon.name} ترجع منتج عادي؟ مش هتظهر كإضافة مع أي منتج`, false)) act(() => call('removeAddon', { id: addon.id }), 'رجعت منتج عادي'); }}>رجّعها منتج عادي</button>}
        {addon.id && <button type="button" className="danger" disabled={busy} onClick={async () => { if (await prompt(`مسح ${addon.name} نهائي؟`, false)) act(() => call('removeAddon', { id: addon.id, wipe: true }), 'اتمسحت'); }}>مسح</button>}
      </div>
    </Modal>
  );
}

// كذا إضافة مرة واحدة: منتجات موجودة تبقى إضافات، أو إضافات تتحدد مع أقسام
function Many({ data, list, title, ids, isNew, onClose, onDone }) {
  const { run, toast } = useUi();
  const [picked, setPicked] = useState(ids);
  const [where, setWhere] = useState({ sections: [], products: [] });
  const [hide, setHide] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = list.filter((p) => (search ? matches(`${p.name} ${p.category}`, search) : !isNew || picked.includes(p.id)));
  // اللي هيبقوا إضافات مش من المنتجات اللي الإضافة بتظهر معاها
  const left = data.products.filter((p) => !picked.includes(p.id));
  const places = { ...data, products: left, sections: data.sections.filter((s) => left.some((p) => p.category === s)) };
  return (
    <Modal title={title} wide onClose={onClose}>
      <h3>الإضافات</h3>
      {isNew && <input type="search" placeholder="ابحث باسم المنتج أو القسم" value={search} onChange={(e) => setSearch(e.target.value)} />}
      <div className="bulk-list"><div>
        {rows.map((p) => <label className="check" key={p.id}><input type="checkbox" checked={picked.includes(p.id)} onChange={() => setPicked((old) => flip(old, p.id))} /> <span>{p.name}</span> <small className="tag">{fmt(p.price)} ج</small></label>)}
        {!rows.length && <p className="muted-line">{search ? 'مفيش منتج بالاسم ده' : 'ابحث واختار المنتجات اللي هتبقى إضافات'}</p>}
      </div></div>
      <Targets data={places} value={where} onChange={setWhere} />
      {isNew && <label className="check"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> متظهرش لوحدها في المنيو (بتفضل مع المنتجات ومن زرار «+ إضافات»)</label>}
      {!isNew && <p className="warn-line">الاختيار ده هيتحط مكان القديم في كل الإضافات اللي متعلّمة فوق</p>}
      <button type="button" className="primary" disabled={busy || !picked.length} onClick={() => run(async () => {
        setBusy(true);
        try {
          if (isNew) await call('addAddons', { ids: picked, hide });
          await call('saveAddonTargets', { ids: picked, ...where });
          toast('اتحفظت');
          onDone();
        } finally { setBusy(false); }
      })}>{`حفظ ${picked.length} إضافة`}</button>
    </Modal>
  );
}

export default function AddonSetup() {
  const { run } = useUi();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null); // { edit } أو { many }
  const load = () => run(async () => setData(await call('addonSetup')));
  useEffect(() => { load(); }, []);
  if (!data) return <Loader />;
  const done = () => { setForm(null); load(); };
  const waiting = data.products.filter((p) => p.category === data.home);
  const where = (a) => [...a.sections, ...(a.products.length ? [`${a.products.length} منتج`] : [])].join('، ') || 'على الأوردر لوحدها';
  return (
    <div className="card">
      <h2>الإضافات</h2>
      <p className="muted-line">أي حاجة بتتضاف على الأوردر بسعرها: شوت زيادة، صوص، كريمة، خدمة الواي فاي… بتظهر للكاشير والعميل مع المنتجات اللي تختارها، وبتتكتب على الفاتورة سطر لوحدها.</p>
      {!!waiting.length && (
        <div className="notice">
          <span>{`عندك ${waiting.length} منتج في قسم «${data.home}» لسه بيتباعوا كأصناف عادية. تقدر تخليهم إضافات بأسعارهم ووصفاتهم زي ما هي.`}</span>
          <button type="button" className="primary" onClick={() => setForm({ many: true, isNew: true, ids: waiting.map((p) => p.id) })}>خليهم إضافات</button>
        </div>
      )}
      <div className="row">
        <button type="button" className="primary" onClick={() => setForm({ edit: {} })}>+ إضافة جديدة</button>
        <button type="button" onClick={() => setForm({ many: true, isNew: true, ids: [] })}>منتج موجود يبقى إضافة</button>
        {data.rows.length > 1 && <button type="button" onClick={() => setForm({ many: true, ids: data.rows.map((a) => a.id) })}>حدد أماكن كذا إضافة مرة واحدة</button>}
      </div>
      {data.rows.length ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>الإضافة</th><th>السعر</th><th>التكلفة</th><th>بتظهر مع</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {data.rows.map((a) => (
                <tr key={a.id}><td>{a.name}{!a.kitchen && <small className="tag">خدمة، من غير تيكت مطبخ</small>}</td><td>{a.price ? fmt(a.price) : 'مجانا'}</td><td>{a.cost ? fmt(a.cost) : '—'}</td><td>{where(a)}</td><td>{a.on ? 'شغالة' : 'متوقفة'}{a.inMenu && <small className="tag">ولوحدها في المنيو</small>}</td><td><button type="button" onClick={() => setForm({ edit: a })}>تعديل</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="empty">لسه مفيش إضافات</p>}
      {form?.edit && <AddonForm data={data} addon={form.edit} onClose={() => setForm(null)} onDone={done} />}
      {form?.many && <Many data={data} ids={form.ids} isNew={form.isNew} title={form.isNew ? 'منتجات تبقى إضافات' : 'أماكن الإضافات'} list={form.isNew ? data.products : data.rows} onClose={() => setForm(null)} onDone={done} />}
    </div>
  );
}
