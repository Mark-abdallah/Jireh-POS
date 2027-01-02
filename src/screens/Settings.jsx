import { useEffect, useState } from 'react';
import RemoteSettings from './Remote';
import { RINGS, playRing } from '../ring';
import UnitChange from '../UnitChange';
import NewIngredient from '../NewIngredient';
import DeleteIngredient from '../DeleteIngredient';
import MenuOrder from '../MenuOrder';
import Sweetness from './Sweetness';
import MilkTypes from './MilkTypes';
import ClearSales from './ClearSales';
import PayMethods from './PayMethods';
import AddonSetup from './AddonSetup';
import SizesModal from '../Sizes';
import Restore from './Restore';
import Update from '../Update';
import { PackingSetup } from '../Packing';
import GuestParts from '../GuestParts';
import { Sections, SectionNames, useSection } from '../Sections';
import { PasswordInput, Field, Modal, call, useUi, matches, simple } from '../ui';

function General() {
  const { run, toast } = useUi();
  const [form, setForm] = useState(null);
  const [printers, setPrinters] = useState([]);
  useEffect(() => {
    run(async () => {
      setForm({ cafeName: 'Jireh', footer: 'شكراً لزيارتكم', footerEn: 'Thank you for visiting', width: '80', cashierPrinter: '', kitchenPrinter: '', a4Printer: '', tableCount: 20, ...(await call('settings')) });
      setPrinters(await call('printers'));
    });
  }, []);
  if (!form) return null;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const printer = (key, label) => (
    <label className="field"><span>{label}</span>
      <select value={form[key]} onChange={set(key)}>
        <option value="">{key === 'kitchenPrinter' ? 'نفس طابعة الكاشير' : 'اسأل كل مرة'}</option>
        {printers.map((p) => <option key={p}>{p}</option>)}
      </select>
    </label>
  );
  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); run(async () => { await call('saveSettings', form); toast('اتحفظ'); }); }}>
      <Field label="اسم الكافيه على الإيصال" value={form.cafeName} onChange={set('cafeName')} />
      <Field label="سطر آخر الإيصال" value={form.footer} onChange={set('footer')} />
      <Field label="سطر آخر الإيصال (إنجليزي)" dir="ltr" value={form.footerEn} onChange={set('footerEn')} />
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

// الضريبة والخدمة: بتتحسب على كل فاتورة بالنسبة اللي تكتبها
function Taxes() {
  const { run, toast } = useUi();
  const [form, setForm] = useState(null);
  useEffect(() => { run(async () => setForm({ serviceOn: '0', serviceRate: '', serviceTakeaway: '0', taxOn: '0', taxRate: '', taxOnService: '1', eventTaxed: '0', requirePhotos: '1', payPhotos: '', ...(await call('settings')) })); }, []);
  if (!form) return null;
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const flag = (key, label, fallbackOn = false) => (
    <label className="check"><input type="checkbox" checked={form[key] === '1' || (form[key] === undefined && fallbackOn)} onChange={(e) => setForm({ ...form, [key]: e.target.checked ? '1' : '0' })} /> {label}</label>
  );
  return (
    <form className="card narrow" onSubmit={(e) => { e.preventDefault(); run(async () => { await call('saveSettings', form); toast('اتحفظ'); }); }}>
      <h3>الخدمة</h3>
      {flag('serviceOn', 'شغّل الخدمة')}
      <Field label="نسبة الخدمة %" type="number" required={form.serviceOn === '1'} min={form.serviceOn === '1' ? 0.01 : 0} max="100" step="any" value={form.serviceRate} onChange={set('serviceRate')} />
      {flag('serviceTakeaway', 'احسب الخدمة على التيك أواي كمان (الأساسي: أوردرات الصالة بس)')}
      <h3>الضريبة</h3>
      {flag('taxOn', 'شغّل الضريبة')}
      <Field label="نسبة الضريبة %" type="number" required={form.taxOn === '1'} min={form.taxOn === '1' ? 0.01 : 0} max="100" step="any" value={form.taxRate} onChange={set('taxRate')} />
      {flag('taxOnService', 'الضريبة تتحسب على المبلغ + الخدمة', true)}
      {flag('eventTaxed', 'الخدمة والضريبة تتحسب على رسوم الحجوزات والمناسبات كمان')}
      <p className="muted-line">الأسعار في المنيو والإيصال بتتكتب إنها غير شاملة الضريبة والخدمة. لو قفلت الاتنين الجملة دي بتختفي.</p>
      <h3>إثبات المصروفات</h3>
      {flag('requirePhotos', 'لازم صورة الفاتورة أو الإيصال مع كل مصروف ومشتريات', true)}
      <label className="check"><input type="checkbox" checked={(form.payPhotos || form.requirePhotos) !== '0'} onChange={(e) => setForm({ ...form, payPhotos: e.target.checked ? '1' : '0' })} /> لازم صورة إيصال مع كل دفع إلكتروني</label>
      <button className="primary">حفظ</button>
    </form>
  );
}

function Products() {
  const { run, prompt } = useUi();
  const [list, setList] = useState([]);
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState(null);
  const [arrange, setArrange] = useState(false);
  const [parts, setParts] = useState(false);
  const [sizesOf, setSizesOf] = useState(null);
  const { section, inSection } = useSection(list);
  const load = () => run(async () => setList((await call('menuLayout')).products));
  useEffect(() => { load(); }, []);
  const set = (key) => (e) => setEdit({ ...edit, [key]: e.target.value });
  if (arrange) return <MenuOrder onClose={() => { setArrange(false); load(); }} />;
  return (
    <div className="card">
      <div className="row">
        <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="primary" onClick={() => setEdit({ name: '', category: section, price: '', active: 1 })}>+ منتج جديد</button>
        <button onClick={() => setArrange(true)}>ترتيب المنيو والأقسام</button>
        <button onClick={() => setParts(true)}>المكونات للعميل</button>
      </div>
      <Sections list={list} section={section} />
      <table>
        <thead><tr><th>المنتج</th><th>القسم</th><th>السعر</th><th>ظاهر</th><th /></tr></thead>
        <tbody>
          {list.filter((p) => (search ? matches(`${p.name} ${p.name_en || ''}`, search) : inSection(p))).map((p) => (
            <tr key={p.id}><td>{p.name}{p.size_name && <small className="tag">{`حجم ${p.size_name}`}</small>}{!!p.addon && <small className="tag">من الإضافات</small>}</td><td>{p.category}</td><td>{p.price || '—'}</td><td>{p.active ? 'أيوه' : 'لأ'}</td><td><button onClick={() => setEdit(p)}>تعديل</button></td></tr>
          ))}
        </tbody>
      </table>
      {parts && <GuestParts onClose={() => setParts(false)} />}
      {sizesOf && <SizesModal id={sizesOf} onClose={() => setSizesOf(null)} onDone={() => { setSizesOf(null); load(); }} />}
      {edit && (
        <Modal title="المنتج" onClose={() => setEdit(null)}>
          <Field label="الاسم" value={simple(edit.name)} onChange={set('name')} />
          <Field label="الاسم بالإنجليزي" value={edit.name_en || ''} onChange={set('name_en')} />
          <Field label="القسم" list="product-categories" placeholder="اختار أو اكتب قسم جديد" value={simple(edit.category)} disabled={!!edit.size_of} onChange={set('category')} />
          <SectionNames id="product-categories" list={list} />
          <Field label="السعر" type="number" min="0" value={edit.price} onChange={set('price')} />
          <label className="check"><input type="checkbox" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked ? 1 : 0 })} /> ظاهر في المنيو</label>
          {!!edit.id && !edit.addon && <label className="check"><input type="checkbox" checked={!!edit.sweetened} onChange={(e) => setEdit({ ...edit, sweetened: e.target.checked, sweet_choice: e.target.checked ? 2 : 0 })} /> العميل يختار التحلية</label>}
          {edit.id && !edit.addon && <button onClick={() => { setSizesOf(edit.id); setEdit(null); }}>{edit.size_name ? 'أحجام المنتج' : '+ أحجام (صغير، وسط، كبير، دبل…)'}</button>}
          {!!edit.addon && <p className="muted-line">المنتج ده إضافة. المنتجات اللي بتظهر معاه بتتحدد من الإعدادات ← الإضافات</p>}
          <button className="primary" onClick={() => run(async () => { await call('saveProduct', edit); setEdit(null); load(); })}>حفظ</button>
          {edit.id && <button className="danger" onClick={async () => { if (await prompt(`مسح ${edit.name} نهائي مع وصفته؟`, false)) run(async () => { await call('deleteProduct', { id: edit.id }); setEdit(null); load(); }); }}>مسح المنتج</button>}
        </Modal>
      )}
    </div>
  );
}

function Stock() {
  const { run, toast } = useUi();
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [list, setList] = useState([]);
  const [search, setSearch] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [unitOf, setUnitOf] = useState(null);
  useEffect(() => { run(async () => setSuppliers(await call('supplierList'))); }, []);
  const load = () => run(async () => setList((await call('stock')).map((i) => ({ ...i, orig: i.name }))));
  useEffect(() => { load(); }, []);
  const change = (id, key, value) => setList(list.map((i) => (i.id === id ? { ...i, [key]: value, dirty: true } : i)));
  return (
    <div className="card">
      <div className="row">
        <input placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="primary" onClick={() => setAdding(true)}>+ خامة جديدة</button>
      </div>
      <p>الأحمر = وصل لحد الطلب. بعد الجرد الفعلي اكتب الرصيد الصح واحفظ.</p>
      <table>
        <thead><tr><th>الخامة</th><th>الوحدة</th><th>الرصيد</th><th>حد الطلب</th><th>أقل كمية للطلب</th><th>سعر الوحدة</th><th>المورد</th><th /></tr></thead>
        <tbody>
          {list.filter((i) => matches(`${i.name} ${i.orig || ''}`, search)).map((i) => (
            <tr key={i.id} className={Number(i.reorder_level) > 0 && Number(i.stock) <= Number(i.reorder_level) ? 'low' : ''}>
              <td><input value={simple(i.name)} onChange={(e) => change(i.id, 'name', e.target.value)} /></td><td><button className="unit-btn" title="تغيير الوحدة" onClick={() => setUnitOf(i.id)}>{i.unit} <span aria-hidden="true">✎</span></button><span className="unit-print">{i.unit}</span></td>
              {['stock', 'reorder_level', 'min_order', 'unit_cost'].map((k) => (
                <td key={k}><input type="number" step="any" value={i[k]} onChange={(e) => change(i.id, k, e.target.value)} /></td>
              ))}
              <td><select value={i.supplier_id ?? ''} onChange={(e) => change(i.id, 'supplier_id', e.target.value ? Number(e.target.value) : null)}><option value="">توريد عام</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></td>
              <td>{i.dirty && <button onClick={() => run(async () => { if (i.name !== i.orig) await call('renameIngredient', { id: i.id, name: i.name }); await call('saveIngredient', i); toast('اتحفظ'); load(); })}>حفظ</button>} <button className="danger" onClick={() => setDeleting(i.id)}>مسح</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {adding && <NewIngredient onClose={() => setAdding(false)} onDone={(name) => { setAdding(false); setSearch(name); load(); }} />}
      {deleting && <DeleteIngredient id={deleting} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); load(); }} />}
      {unitOf && <UnitChange id={unitOf} onClose={() => setUnitOf(null)} onDone={() => { setUnitOf(null); load(); }} />}
    </div>
  );
}

const ROLE_NAMES = { programmer: 'أدمن', owner: 'صاحب البيزنس', accountant: 'محاسب', manager: 'مدير', cashier: 'كاشير', waiter: 'ويتر', hr: 'شؤون العاملين', chef: 'شيف', custom: 'صلاحيات خاصة' };

function WasteRules() {
  const { run, toast } = useUi();
  const [s, setS] = useState(null);
  useEffect(() => { run(async () => setS(await call('settings'))); }, []);
  if (!s) return null;
  const set = (key) => (e) => setS({ ...s, [key]: e.target.type === 'checkbox' ? (e.target.checked ? '1' : '0') : e.target.value });
  const save = () => run(async () => { await call('saveSettings', { wasteCharge: s.wasteCharge || '0', wasteBasis: s.wasteBasis || 'price', wasteFirstPct: s.wasteFirstPct ?? '0', wasteSecondPct: s.wasteSecondPct ?? '50', wasteThirdPct: s.wasteThirdPct ?? '100', expiryAlertDays: s.expiryAlertDays ?? '7', countCharge: s.countCharge ?? '1', cashierCharge: s.cashierCharge ?? '1', countReviewPct: s.countReviewPct ?? '20' }); toast('اتحفظ'); });
  return (
    <div className="card narrow">
      <label className="check"><input type="checkbox" checked={s.wasteCharge === '1'} onChange={set('wasteCharge')} /> تحميل الهالك على الموظف</label>
      <p className="muted-line">لما يكون شغال: نفس الموظف لو أهلك نفس الصنف أكتر من مرة بيتحمّل نسبة من تكلفته، والمحاسب بيخصمها من مرتبه بزرار. وقفه وهيتسجل الهالك من غير تحميل.</p>
      <label className="field"><span>النسبة بتتحسب من</span>
        <select value={s.wasteBasis || 'price'} onChange={set('wasteBasis')}><option value="price">سعر البيع</option><option value="cost">سعر التكلفة</option></select>
      </label>
      <p className="muted-line">الخامات (مش مشروب) ملهاش سعر بيع فبتتحسب بالتكلفة دايماً.</p>
      <Field label="أول مرة (% من الأساس)" type="number" min="0" max="100" value={s.wasteFirstPct ?? '0'} onChange={set('wasteFirstPct')} />
      <Field label="تاني مرة (%)" type="number" min="0" max="100" value={s.wasteSecondPct ?? '50'} onChange={set('wasteSecondPct')} />
      <Field label="تالت مرة وأكتر (%)" type="number" min="0" max="100" value={s.wasteThirdPct ?? '100'} onChange={set('wasteThirdPct')} />
      <label className="check"><input type="checkbox" checked={(s.cashierCharge ?? '1') === '1'} onChange={set('cashierCharge')} /> عجز الدرج ينزل خصم على الكاشير اللي قفل اليوم</label>
      <p className="muted-line">عجز الكاش بس، وبينزل على الموظف المربوط بالحساب المفتوح وقت التقفيل. الربط من الإعدادات ← المستخدمين.</p>
      <label className="check"><input type="checkbox" checked={(s.countCharge ?? '1') === '1'} onChange={set('countCharge')} /> عجز الجرد يتحمّل على الباريستا</label>
      <p className="muted-line">العجز (بالتكلفة) بيتقسم بالتساوي على الباريستا اللي حضروا يوم الجرد، وبيتسجل خصم على مرتبهم.</p>
      <Field label="الجرد: فرق أكبر من كام % لازم يتعد تاني" type="number" min="1" max="100" value={s.countReviewPct ?? '20'} onChange={set('countReviewPct')} />
      <Field label="تنبيه الصلاحية قبلها بكام يوم" type="number" min="0" value={s.expiryAlertDays ?? '7'} onChange={set('expiryAlertDays')} />
      <button className="primary" onClick={save}>حفظ</button>
    </div>
  );
}

function Users() {
  const { run, toast, prompt } = useUi();
  const [list, setList] = useState([]);
  const [form, setForm] = useState({ name: '', pin: '', role: 'cashier' });
  const [people, setPeople] = useState([]);
  const load = () => run(async () => { setList(await call('users')); setPeople(await call('userEmployees')); });
  const oneAdmin = list.some((u) => u.fixed);
  useEffect(() => { load(); }, []);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <div className="card">
      <h3>الباسوردات وتفاصيلها</h3>
      <p className="muted-line">الباسورد نفسه بيتخزن مشفر ومبيتعرضش لحد — اللي بيتعرض تفاصيله: مين غيّره وإمتى وقوته وآخر دخول. لو حد نسي، غيّره من تحت وشوف اللي بتكتبه بالعين.</p>
      <table><thead><tr><th>المستخدم</th><th>الصلاحية</th><th>الموظف</th><th>آخر تغيير</th><th>بواسطة</th><th>القوة</th><th>آخر دخول</th><th /></tr></thead><tbody>
        {list.map((u) => (
          <tr key={u.id} className={u.active ? '' : 'muted'}>
            <td>{u.name}{!u.active && <small> (موقوف)</small>}</td><td>{ROLE_NAMES[u.role]}</td><td>{u.fixed || !u.active ? '—' : <select aria-label={`الموظف صاحب حساب ${u.name}`} value={u.employeeId} onChange={(e) => run(async () => { await call('linkUser', { id: u.id, employeeId: Number(e.target.value) }); toast('اتحفظ'); load(); })}><option value={0}>مش مربوط</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</td><td>{u.pw_changed_at || 'قديم'}</td><td>{u.pw_changed_by || '—'}</td>
            <td className={u.pw_strength === 'ضعيف' || !u.pw_strength ? 'neg' : ''}>{u.pw_strength || 'ضعيف (قديم) — غيّره'}</td><td>{u.last_login || '—'}</td>
            <td>{u.fixed ? <small>ثابت</small> : !!u.active && <><button onClick={() => setForm({ name: u.name, pin: '', role: u.role })}>غيّر الباسورد</button> <button className="danger" onClick={async () => { if (await prompt(`إيقاف ${u.name}؟`, false)) run(async () => { await call('disableUser', { id: u.id }); load(); }); }}>إيقاف</button></>}</td>
          </tr>
        ))}
      </tbody></table>
      <p className="muted-line">«الموظف»: الحساب ده بتاع مين من الموظفين. عجز الدرج بينزل خصم على مرتبه لو هو اللي قفل اليوم.</p>
      <h3>مستخدم جديد أو تغيير باسورد (بنفس الاسم)</h3>
      <Field label="الاسم" value={form.name} onChange={set('name')} />
      <PasswordInput label="الباسورد (8 حروف على الأقل: حرف ورقم ورمز، عربي أو إنجليزي)" value={form.pin} onChange={set('pin')} />
      <label className="field"><span>الصلاحية</span>
        <select value={form.role} onChange={set('role')}>
          <option value="waiter">ويتر — طلبات من التابلت</option><option value="cashier">كاشير — بيع ومشتريات ودرج</option><option value="manager">مدير — مبيعات وإلغاء وخصم</option>
          <option value="chef">شيف — الوصفات والتحضيرات والتغليف</option><option value="hr">شؤون العاملين — الموظفين والحضور والإجازات والمرتبات</option><option value="accountant">محاسب — كل الحسابات</option><option value="owner">{oneAdmin ? 'صاحب البيزنس — صلاحياته بتتحدد من شاشة الصلاحيات' : 'صاحب البيزنس — كل حاجة ويحدد الصلاحيات'}</option>{form.role === 'custom' && <option value="custom">صلاحيات خاصة — بتتحدد من شاشة الصلاحيات</option>}{!oneAdmin && <option value="programmer">مبرمج — كل الصلاحيات وكل التعديلات والإعدادات</option>}
        </select>
      </label>
      <button className="primary" onClick={() => run(async () => { await call('saveUser', form); setForm({ name: '', pin: '', role: 'cashier' }); toast('اتحفظ'); load(); })}>حفظ</button>
    </div>
  );
}

// البرنامج متفعّل باسم مين ولحد إمتى، ومكان الكود الجديد
function License() {
  const { run, toast } = useUi();
  const [lic, setLic] = useState(null);
  const [key, setKey] = useState(null);
  useEffect(() => { call('licenseInfo').then(setLic, () => {}); }, []);
  if (!lic) return null;
  return (
    <>
      <h3>ترخيص البرنامج</h3>
      <p>البرنامج متفعّل على الجهاز ده بس، باسم <b data-keep="1">{lic.shop}</b> — {lic.expires ? <span className={lic.daysLeft <= 10 ? 'warn' : ''}>{`لحد ${lic.expires}`}</span> : 'دايم'}</p>
      <p>كود الجهاز: <b dir="ltr" data-keep="1">{lic.machineCode}</b></p>
      {key === null ? <button onClick={() => setKey('')}>كود تفعيل جديد</button> : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { setLic(await call('renewLicense', { key })); setKey(null); toast('الترخيص اتجدد'); }); }}>
          <textarea dir="ltr" rows="3" autoFocus value={key} onChange={(e) => setKey(e.target.value)} placeholder="الصق كود التفعيل هنا" />
          <div className="row"><button className="primary" disabled={!key.trim()}>تفعيل</button><button type="button" onClick={() => setKey(null)}>رجوع</button></div>
        </form>
      )}
    </>
  );
}

// نسخة كل يوم في ساعة محددة جنب ملف الداتا، والجديدة بتاخد مكان القديمة
function DailyCopy() {
  const { run, toast } = useUi();
  const [info, setInfo] = useState(null);
  const [at, setAt] = useState('');
  const load = async () => { const i = await call('dailyCopyInfo'); setInfo(i); setAt(i.at); };
  useEffect(() => { load().catch(() => {}); }, []);
  if (!info) return null;
  return (
    <>
      <p>وكل يوم في الساعة دي بتتحفظ نسخة جنب ملف الداتا نفسه، والجديدة بتاخد مكان القديمة. لو البرنامج مقفول وقتها بتتاخد أول ما يفتح.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { await call('saveSettings', { backupAt: at }); await load(); toast('اتحفظ'); }); }}>
        <label>ساعة النسخة اليومية <input type="time" required value={at} onChange={(e) => setAt(e.target.value)} /></label>
        <button disabled={!at || at === info.at}>حفظ</button>
      </form>
      <p><small>{info.last ? `آخر نسخة: ${new Date(info.last).toLocaleString('sv-SE').slice(0, 16)}` : 'لسه مفيش نسخة'} — <span dir="ltr" data-keep="1" style={{ overflowWrap: 'anywhere' }}>{info.file}</span></small></p>
      {info.drive.dir ? (
        <p><small>{info.drive.error ? <span className="warn">{`نسخة Google Drive واقفة: ${info.drive.error}`}</span> : info.drive.at ? `آخر نسخة في فولدر Google Drive: ${new Date(info.drive.at).toLocaleString('sv-SE').slice(0, 16)}` : 'نسخة Google Drive شغالة'} — <span dir="ltr" data-keep="1" style={{ overflowWrap: 'anywhere' }}>{info.drive.dir}</span></small></p>
      ) : <p className="warn-line">النسخة لسه مش بتترفع على Google Drive. شغلها مرة واحدة من الإعدادات ← «الدخول من بعيد» ← «نسخة مشفرة على Google Drive».</p>}
    </>
  );
}

function Data() {
  const { run, toast, user } = useUi();
  const [result, setResult] = useState(null);
  return (
    <div className="card narrow">
      <License />
      <h3>استيراد المنيو والوصفات والخامات</h3>
      <p>المنيو والوصفات متحمّلين جوه البرنامج. للتحديث من Google Sheets: ملف ← تنزيل ← Microsoft Excel (.xlsx)، وبعدين اختاره هنا.</p>
      <button className="primary" onClick={() => run(async () => { const r = await call('importSheet'); if (r) { setResult(r); toast('تم الاستيراد'); } })}>استيراد من ملف xlsx</button>
      {result && <p>{result.products} منتج، {result.ingredients} خامة، {result.recipeLines} سطر وصفة.{result.missing.length > 0 && ` مش متطابقين: ${result.missing.join('، ')}`}</p>}
      <h3>النسخ الاحتياطي</h3>
      <p>فيه نسخة تلقائية كل يوم. احفظ نسخة على فلاشة من وقت للتاني.</p>
      <button onClick={() => run(async () => { if (await call('backup')) toast('اتحفظت النسخة'); })}>حفظ نسخة الآن</button>
      <DailyCopy />
      <Restore />
      {user.admin && <ClearSales />}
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
      setForm({ tablets: s.tablets || '0', staffOnline: s.staffOnline ?? '1', port: s.port || '8080' });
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
      {form.tablets === '1' && <label className="check"><input type="checkbox" checked={form.staffOnline !== '0'} onChange={(e) => setForm({ ...form, staffOnline: e.target.checked ? '1' : '0' })} /> الفريق يدخل بحسابه من أي مكان بالنت (الحضور بيفضل على واي فاي الكافيه بس)</label>}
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
    setForm({ guestOrders: s.guestOrders || '0', guestOnline: s.guestOnline || '0', guestApproval: s.guestApproval ?? '1', guestRing: s.guestRing || '1', waiterRing: s.waiterRing ?? '1', hostIp: s.hostIp || '' });
    setCodes(await call('qrCodes'));
  });
  useEffect(() => { load(); }, []);
  if (!form) return null;
  const save = (next) => run(async () => { await call('saveSettings', next); toast('اتحفظ'); await load(); if (next.guestOnline === '1') setTimeout(load, 3000); });
  return (
    <div className="card">
      <label className="check"><input type="checkbox" checked={form.guestOrders === '1'} onChange={(e) => save({ ...form, guestOrders: e.target.checked ? '1' : '0' })} /> العميل يقدر يطلب من موبايله (لازم كمان "الموبايل والتابلت" يكون شغال)</label>
      {form.guestOrders === '1' && (
        <>
          <label className="check"><input type="checkbox" checked={form.guestOnline === '1'} onChange={(e) => save({ ...form, guestOnline: e.target.checked ? '1' : '0' })} /> أكواد الترابيزات تفتح من باقة الموبايل كمان (من غير واي فاي)</label>
          <label className="check"><input type="checkbox" checked={form.guestApproval !== '0'} onChange={(e) => save({ ...form, guestApproval: e.target.checked ? '1' : '0' })} /> طلب العميل يستنى موافقة الكاشير قبل المطبخ (من الواي فاي أو من الباقة)</label>
          <label className="field"><span>رنة أوردر الترابيزة</span>
            <select value={form.guestRing} onChange={(e) => { playRing(e.target.value); save({ ...form, guestRing: e.target.value }); }}>{['1', '2', '3', '0'].map((k) => <option key={k} value={k}>{RINGS[k]}</option>)}</select>
          </label>
          {form.guestRing !== '0' && <button type="button" onClick={() => playRing(form.guestRing)}>🔔 اسمع الرنة</button>}
          <label className="check"><input type="checkbox" checked={form.waiterRing !== '0'} onChange={(e) => save({ ...form, waiterRing: e.target.checked ? '1' : '0' })} /> موبايل الويتر يرن لما ترابيزة تنادي (لو قفلتها التنبيه بيظهر من غير صوت)</label>
          {codes?.online && <p className={codes.online.connected ? 'ok-line' : 'warn'}>{codes.online.connected ? 'أكواد الباقة شغالة. اطبع بادجات الترابيزات من جديد مرة واحدة' : codes.online.error || 'بيتصل…'} <button onClick={load}>تحديث</button></p>}
        </>
      )}
      {codes && (
        <>
          <label className="field"><span>عنوان الجهاز اللي بيتطبع في الأكواد — لازم يكون ثابت من الراوتر</span>
            <select value={codes.ip} onChange={(e) => save({ ...form, hostIp: e.target.value })}>{codes.ips.map((ip) => <option key={ip}>{ip}</option>)}</select>
          </label>
          <div className="row">
            <button className="primary" onClick={() => run(() => call('printQr', { kind: 'tables' }))}>طباعة بادجات الترابيزات (A4)</button>
            <button onClick={() => run(() => call('printQr', { kind: 'counter' }))}>طباعة كود التيك أواي (قدام الكاشير)</button>
            <button onClick={() => run(() => call('printQr', { kind: 'staff' }))}>طباعة كود دخول الفريق والحضور</button>
          </div>
          <p><small>{codes.far ? 'كود دخول الفريق بيفتح من أي مكان بالنت. كود الحضور على واي فاي الكافيه بس.' : 'كود الفريق والحضور بيشتغل على واي فاي الكافيه بس.'} لو العنوان <b dir="ltr">{codes.ip}</b> اتغير، اطبع الأكواد من جديد.</small></p>
          <div className="notice">
            {!codes.running ? '⛔ الدخول من الموبايل متوقف — شغّله من "الموبايل والتابلت"'
              : codes.lastPhone ? `✔ آخر جهاز وصل للبرنامج: ${codes.lastPhone.ip} الساعة ${codes.lastPhone.at}`
              : '⚠️ لسه مفيش أي موبايل وصل للكمبيوتر. افتح العنوان من الموبايل ودوس تحديث. لو فضل كده، وصّل الموبايل على هوت سبوت الكمبيوتر واختار عنوان 192.168.137.1 من فوق.'}
            {' '}<button onClick={load}>تحديث</button>
          </div>
          <div className="qr-grid">
            {[...codes.counter, ...codes.staff, ...codes.tables].map((c) => <figure key={c.url}><img src={c.img} alt={c.title} /><figcaption>{c.title}<br /><button onClick={() => run(() => call('openQr', { url: c.url }))}>افتحه هنا للتجربة</button></figcaption></figure>)}
          </div>
        </>
      )}
    </div>
  );
}

const SECTIONS = { 'تحديث البرنامج': Update, 'الدخول من بعيد': RemoteSettings, 'الهالك': WasteRules, 'الضريبة والخدمة': Taxes, 'أكواد QR': QrCodes, 'الموبايل والتابلت': Tablets, 'الإيصال والطابعات': General, 'المنتجات': Products, 'الإضافات': AddonSetup, 'أنواع اللبن': MilkTypes, 'طرق الدفع': PayMethods, 'التحلية': Sweetness, 'التغليف': PackingSetup, 'المخزن': Stock, 'المستخدمين': Users, 'البيانات': Data };

export const SUBS = ['الإيصال والطابعات', 'تحديث البرنامج', 'طرق الدفع', 'الضريبة والخدمة', 'الهالك', 'المنتجات', 'الإضافات', 'أنواع اللبن', 'التحلية', 'التغليف', 'المخزن', 'المستخدمين', 'الموبايل والتابلت', 'أكواد QR', 'الدخول من بعيد', 'البيانات'];

// بتشتغل على كمبيوتر الكافيه نفسه بس: ملف الداتا وشبكته وطابعاته. الصفحة بتظهر في كل مكان، وبره الكمبيوتر بتقول تتعمل منين
const CAFE_ONLY = ['الموبايل والتابلت', 'أكواد QR', 'الدخول من بعيد', 'البيانات'];
const AtCafe = ({ name }) => <div className="card narrow"><h3>{name}</h3><p>الصفحة دي بتتعمل من كمبيوتر الكافيه نفسه: الإعدادات ← {name}</p></div>;

export default function Settings({ sub, mode }) {
  const section = sub || SUBS[0];
  const away = (['remote', 'copy', 'tablet'].includes(mode) && CAFE_ONLY.includes(section)) || (mode === 'tablet' && section === 'تحديث البرنامج');
  const Section = away ? AtCafe : SECTIONS[section];
  return (
    <div className="page">
      <Section key={section} {...(away ? { name: section } : {})} />
    </div>
  );
}
