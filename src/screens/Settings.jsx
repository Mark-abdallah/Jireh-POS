import { useEffect, useState } from 'react';
import { Field, Modal, call, useUi, shrinkImage } from '../ui';
import { applyTheme, brandColorOf, parseTheme, removeBackground } from '../theme';
import { AnimatedLogo } from '../Logo';

function General() {
  const { run, toast } = useUi();
  const [form, setForm] = useState(null);
  const [printers, setPrinters] = useState([]);
  const [preview, setPreview] = useState(0);
  useEffect(() => {
    run(async () => {
      const saved = await call('settings');
      setForm({ cafeName: '', phone: '', address: '', logo: '', footer: 'شكراً لزيارتكم', width: '80', cashierPrinter: '', kitchenPrinter: '', a4Printer: '', tableCount: 20, ...saved, theme: parseTheme(saved.theme) });
      setPrinters(await call('printers'));
    });
  }, []);
  if (!form) return null;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  // الألوان بتتجرب على الشاشة على طول، وبتتحفظ مع حفظ
  const setTheme = (theme) => { applyTheme(theme); setForm((f) => ({ ...f, theme })); };
  const fromLogo = async (logo) => { const c = logo && await brandColorOf(logo); setTheme(c ? { brand: c } : null); };
  const printer = (key, label) => (
    <label className="field"><span>{label}</span>
      <select value={form[key]} onChange={set(key)}>
        <option value="">{key === 'kitchenPrinter' ? 'نفس طابعة الكاشير' : 'اسأل كل مرة'}</option>
        {printers.map((p) => <option key={p}>{p}</option>)}
      </select>
    </label>
  );
  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); run(async () => { await call('saveSettings', form); window.dispatchEvent(new Event('brand-changed')); toast('اتحفظ'); }); }}>
      <h3>بيانات المحل</h3>
      <Field label="اسم المحل" value={form.cafeName} onChange={set('cafeName')} />
      <div className="field"><span>الشعار (بيظهر في البرنامج والإيصالات وصفحات الموبايل)</span>
        <div className="row">
          {form.logo ? <img className="logo-preview" src={form.logo} alt="" /> : <small>مفيش شعار — هيتكتب اسم المحل مكانه</small>}
          <label className="button">{form.logo ? 'تغيير الشعار' : 'رفع شعار'}
            <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) run(async () => { const logo = await removeBackground(await shrinkImage(f, 400, 'image/png')); setForm((x) => ({ ...x, logo })); await fromLogo(logo); }); }} />
          </label>
          {form.logo && <button type="button" onClick={() => setPreview(preview + 1)}>شوف الحركة</button>}
          {form.logo && <button type="button" onClick={() => setForm({ ...form, logo: '' })}>شيل الشعار</button>}
        </div>
      </div>
      <div className="field"><span>ألوان البرنامج</span>
        <div className="row">
          <label className="color-pick">اللون الأساسي <input type="color" value={form.theme?.brand || '#97432a'} onChange={(e) => setTheme({ ...form.theme, brand: e.target.value })} /></label>
          <label className="color-pick">لون القائمة <input type="color" value={form.theme?.side || '#2f2219'} onChange={(e) => setTheme({ brand: form.theme?.brand || '#97432a', side: e.target.value })} /></label>
          {form.logo && <button type="button" onClick={() => run(() => fromLogo(form.logo))}>خد الألوان من الشعار</button>}
          {form.theme && <button type="button" onClick={() => setTheme(null)}>الألوان الأصلية</button>}
        </div>
      </div>
      <Field label="التليفون (على إيصال الزبون)" value={form.phone} onChange={set('phone')} />
      <Field label="العنوان (على إيصال الزبون)" value={form.address} onChange={set('address')} />
      {preview > 0 && (
        <Modal title="الشاشة الافتتاحية" onClose={() => setPreview(0)}>
          <div className="loader full preview-splash"><AnimatedLogo key={preview} brand={{ name: form.cafeName, logo: form.logo }} /></div>
          <button type="button" onClick={() => setPreview(preview + 1)}>تاني</button>
        </Modal>
      )}
      <h3>الإيصال والطابعات</h3>
      <Field label="سطر آخر الإيصال" value={form.footer} onChange={set('footer')} />
      <label className="field"><span>عرض ورق الطابعة</span>
        <select value={form.width} onChange={set('width')}><option value="80">80mm</option><option value="58">58mm</option></select>
      </label>
      {printer('cashierPrinter', 'طابعة الكاشير')}
      {printer('kitchenPrinter', 'طابعة المطبخ')}
      {printer('a4Printer', 'طابعة التقارير A4')}
      <Field label="عدد ترابيزات الصالة" type="number" min="1" max="200" value={form.tableCount} onChange={set('tableCount')} />
      <button className="primary">حفظ</button>
    </form>
  );
}

function Products() {
  const { run } = useUi();
  const [list, setList] = useState([]);
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState(null);
  const load = () => run(async () => setList((await call('menu')).products));
  useEffect(() => { load(); }, []);
  const set = (key) => (e) => setEdit({ ...edit, [key]: e.target.value });
  return (
    <div className="card">
      <div className="row">
        <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="primary" onClick={() => setEdit({ name: '', category: '', price: '', active: 1 })}>+ منتج جديد</button>
      </div>
      <table>
        <thead><tr><th>المنتج</th><th>القسم</th><th>السعر</th><th>ظاهر</th><th /></tr></thead>
        <tbody>
          {list.filter((p) => p.name.includes(search)).map((p) => (
            <tr key={p.id}><td>{p.name}</td><td>{p.category}</td><td>{p.price || '—'}</td><td>{p.active ? 'أيوه' : 'لأ'}</td><td><button onClick={() => setEdit(p)}>تعديل</button></td></tr>
          ))}
        </tbody>
      </table>
      {edit && (
        <Modal title="المنتج" onClose={() => setEdit(null)}>
          <Field label="الاسم" value={edit.name} onChange={set('name')} />
          <Field label="الاسم بالإنجليزي" value={edit.name_en || ''} onChange={set('name_en')} />
          <Field label="القسم" value={edit.category} onChange={set('category')} />
          <Field label="السعر" type="number" min="0" value={edit.price} onChange={set('price')} />
          <label className="check"><input type="checkbox" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked ? 1 : 0 })} /> ظاهر في المنيو</label>
          <button className="primary" onClick={() => run(async () => { await call('saveProduct', edit); setEdit(null); load(); })}>حفظ</button>
        </Modal>
      )}
    </div>
  );
}

function Stock() {
  const { run, toast } = useUi();
  const [list, setList] = useState([]);
  const load = () => run(async () => setList(await call('stock')));
  useEffect(() => { load(); }, []);
  const change = (id, key, value) => setList(list.map((i) => (i.id === id ? { ...i, [key]: value, dirty: true } : i)));
  return (
    <div className="card">
      <p>الأحمر = وصل لحد الطلب. بعد الجرد الفعلي اكتب الرصيد الصح واحفظ.</p>
      <table>
        <thead><tr><th>الخامة</th><th>الوحدة</th><th>الرصيد</th><th>حد الطلب</th><th>سعر الوحدة</th><th /></tr></thead>
        <tbody>
          {list.map((i) => (
            <tr key={i.id} className={Number(i.reorder_level) > 0 && Number(i.stock) <= Number(i.reorder_level) ? 'low' : ''}>
              <td>{i.name}</td><td>{i.unit}</td>
              {['stock', 'reorder_level', 'unit_cost'].map((k) => (
                <td key={k}><input type="number" step="any" value={i[k]} onChange={(e) => change(i.id, k, e.target.value)} /></td>
              ))}
              <td>{i.dirty && <button onClick={() => run(async () => { await call('saveIngredient', i); toast('اتحفظ'); load(); })}>حفظ</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ROLE_NAMES = { owner: 'صاحب البيزنس', accountant: 'محاسب', manager: 'مدير', cashier: 'كاشير', waiter: 'ويتر', hr: 'شؤون العاملين' };

function Users() {
  const { run, toast, prompt } = useUi();
  const [list, setList] = useState([]);
  const [form, setForm] = useState({ name: '', pin: '', role: 'cashier' });
  const load = () => run(async () => setList(await call('users')));
  useEffect(() => { load(); }, []);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <div className="card narrow">
      <table><tbody>
        {list.filter((u) => u.active).map((u) => (
          <tr key={u.id}>
            <td>{u.name}</td><td>{ROLE_NAMES[u.role]}</td>
            <td><button className="danger" onClick={async () => { if (await prompt(`إيقاف ${u.name}؟`, false)) run(async () => { await call('disableUser', { id: u.id }); load(); }); }}>إيقاف</button></td>
          </tr>
        ))}
      </tbody></table>
      <h3>مستخدم جديد أو تغيير رقم سري (بنفس الاسم)</h3>
      <Field label="الاسم" value={form.name} onChange={set('name')} />
      <Field label="الرقم السري" type="password" value={form.pin} onChange={set('pin')} />
      <label className="field"><span>الصلاحية</span>
        <select value={form.role} onChange={set('role')}>
          <option value="waiter">ويتر — طلبات من التابلت</option><option value="cashier">كاشير — بيع ومشتريات ودرج</option><option value="manager">مدير — مبيعات وإلغاء وخصم</option>
          <option value="hr">شؤون العاملين — الموظفين والحضور والإجازات والمرتبات</option><option value="accountant">محاسب — كل الحسابات</option><option value="owner">صاحب البيزنس — كل حاجة ويحدد الصلاحيات</option>
        </select>
      </label>
      <button className="primary" onClick={() => run(async () => { await call('saveUser', form); setForm({ name: '', pin: '', role: 'cashier' }); toast('اتحفظ'); load(); })}>حفظ</button>
    </div>
  );
}

function Data() {
  const { run, toast } = useUi();
  const [result, setResult] = useState(null);
  const [lic, setLic] = useState(null);
  useEffect(() => { call('licenseInfo').then(setLic, () => {}); }, []);
  return (
    <div className="card narrow">
      {lic && (
        <>
          <h3>الترخيص</h3>
          <p>مرخّص لـ <b>{lic.shop}</b> — {lic.expires ? `لحد ${lic.expires}` : 'دايم'}<br />كود الجهاز: <b dir="ltr" data-keep="1">{lic.machineCode}</b><br />الإصدار: <b dir="ltr" data-keep="1">{lic.version}</b></p>
          <p><small>التحديث: سطّب الـ Setup الجديد فوق القديم. البيانات والتفعيل بيفضلوا زي ما هم، وبنحفظ نسخة احتياطية أوتوماتيك قبل أول تشغيل للإصدار الجديد.</small></p>
        </>
      )}
      <h3>استيراد المنيو والوصفات والخامات</h3>
      <p>نزّل القالب واملاه بالمنتجات والخامات والوصفات (أو من Google Sheets: ملف ← تنزيل ← Microsoft Excel)، وبعدين استورده. الاستيراد بيعدّل الموجود ويضيف الجديد، وبنحفظ نسخة احتياطية قبله.</p>
      <div className="row">
        <button className="primary" onClick={() => run(async () => { const r = await call('importSheet'); if (r) { setResult(r); toast('تم الاستيراد'); } })}>استيراد من ملف xlsx</button>
        <button onClick={() => run(async () => { if (await call('saveTemplate')) toast('اتحفظ القالب'); })}>تنزيل قالب فاضي</button>
      </div>
      {result && <p>{result.products} منتج، {result.ingredients} خامة، {result.recipeLines} سطر وصفة.{result.missing.length > 0 && ` مش متطابقين: ${result.missing.join('، ')}`}</p>}
      <h3>النسخ الاحتياطي</h3>
      <p>فيه نسخة تلقائية كل يوم. احفظ نسخة على فلاشة من وقت للتاني.</p>
      <div className="row">
        <button onClick={() => run(async () => { if (await call('backup')) toast('اتحفظت النسخة'); })}>حفظ نسخة الآن</button>
        <button className="danger" onClick={() => run(() => call('restore'))}>استرجاع نسخة…</button>
      </div>
      <p><small>الاسترجاع بيرجّع البرنامج لوقت النسخة اللي هتختارها، وبيحفظ الوضع الحالي الأول. النسخ التلقائية في فولدر backups.</small></p>
    </div>
  );
}

function Tablets() {
  const { run, toast } = useUi();
  const [form, setForm] = useState(null);
  const [status, setStatus] = useState(null);
  const check = () => run(async () => setStatus(await call('network')));
  useEffect(() => {
    run(async () => {
      const s = await call('settings');
      setForm({ tablets: s.tablets || '0', port: s.port || '8080' });
    });
    check();
  }, []);
  if (!form) return null;
  const save = (e) => {
    e.preventDefault();
    run(async () => { await call('saveSettings', form); toast('اتحفظ'); setTimeout(check, 800); });
  };
  return (
    <form className="card narrow" onSubmit={save}>
      <label className="check"><input type="checkbox" checked={form.tablets === '1'} onChange={(e) => setForm({ ...form, tablets: e.target.checked ? '1' : '0' })} /> تشغيل الدخول من الموبايل والتابلت (الويتر والفريق والحضور)</label>
      <Field label="رقم المنفذ" type="number" value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} />
      <button className="primary">حفظ</button>
      {status?.error && <p className="warn">{status.error}</p>}
      {status?.running && (
        <>
          <h3>اكتب العنوان ده في متصفح التابلت</h3>
          {status.urls.map((u) => <div className="total" dir="ltr" key={u}>{u}</div>)}
          {!status.urls.length && <p className="warn">الجهاز مش متوصل بشبكة</p>}
          <p>لازم التابلت على نفس الواي فاي. لو ويندوز سألك عن جدار الحماية، اسمح للشبكة الخاصة (Private). أي حد له حساب يقدر يدخل باسمه ورقمه السري ويشوف اللي مسموح له بس، من غير ما يعطّل الكاشير.</p>
        </>
      )}
    </form>
  );
}

function QrCodes() {
  const { run, toast } = useUi();
  const [codes, setCodes] = useState(null);
  const [form, setForm] = useState(null);
  const load = () => run(async () => {
    const s = await call('settings');
    setForm({ guestOrders: s.guestOrders || '0', hostIp: s.hostIp || '' });
    setCodes(await call('qrCodes'));
  });
  useEffect(() => { load(); }, []);
  if (!form) return null;
  const save = (next) => run(async () => { await call('saveSettings', next); toast('اتحفظ'); load(); });
  return (
    <div className="card">
      <label className="check"><input type="checkbox" checked={form.guestOrders === '1'} onChange={(e) => save({ ...form, guestOrders: e.target.checked ? '1' : '0' })} /> الزبون يقدر يطلب من موبايله (لازم كمان "الموبايل والتابلت" يكون شغال)</label>
      {codes && (
        <>
          <label className="field"><span>عنوان الجهاز اللي بيتطبع في الأكواد — لازم يكون ثابت من الراوتر</span>
            <select value={codes.ip} onChange={(e) => save({ ...form, hostIp: e.target.value })}>{codes.ips.map((ip) => <option key={ip}>{ip}</option>)}</select>
          </label>
          <div className="row">
            <button className="primary" onClick={() => run(() => call('printQr', { kind: 'tables' }))}>طباعة بادجات الترابيزات (A4)</button>
            <button onClick={() => run(() => call('printQr', { kind: 'staff' }))}>طباعة كود دخول الفريق والحضور</button>
          </div>
          <p><small>الموبايل لازم يكون على نفس الواي فاي (مش باقة الموبايل). لو العنوان <b dir="ltr">{codes.ip}</b> اتغير، اطبع الأكواد من جديد.</small></p>
          <div className="notice">
            {!codes.running ? '⛔ الدخول من الموبايل متوقف — شغّله من "الموبايل والتابلت"'
              : codes.lastPhone ? `✔ آخر جهاز وصل للبرنامج: ${codes.lastPhone.ip} الساعة ${codes.lastPhone.at}`
              : '⚠️ لسه مفيش أي موبايل وصل للكمبيوتر. افتح العنوان من الموبايل ودوس تحديث. لو فضل كده، وصّل الموبايل على هوت سبوت الكمبيوتر واختار عنوان 192.168.137.1 من فوق.'}
            {' '}<button onClick={load}>تحديث</button>
          </div>
          <div className="qr-grid">
            {[...codes.staff, ...codes.tables].map((c) => <figure key={c.url}><img src={c.img} alt={c.title} /><figcaption>{c.title}<br /><button onClick={() => run(() => call('openQr', { url: c.url }))}>افتحه هنا للتجربة</button></figcaption></figure>)}
          </div>
        </>
      )}
    </div>
  );
}

const SECTIONS = { 'أكواد QR': QrCodes, 'الموبايل والتابلت': Tablets, 'الإيصال والطابعات': General, 'المنتجات': Products, 'المخزن': Stock, 'المستخدمين': Users, 'البيانات': Data };

export const SUBS = ['الإيصال والطابعات', 'المنتجات', 'المخزن', 'المستخدمين', 'الموبايل والتابلت', 'أكواد QR', 'البيانات'];

export default function Settings({ sub }) {
  const section = sub || SUBS[0];
  const Section = SECTIONS[section];
  return (
    <div className="page">
      <Section />
    </div>
  );
}
