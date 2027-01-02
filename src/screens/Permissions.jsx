// صاحب البيزنس بيتحكم في السيستم من هنا: كل مجموعة جواها ميزاتها (مفتوحة ولا مقفولة)، مين يستخدمها، صفحاتها وإعداداتها
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { Field, Modal, PasswordInput, call, useUi } from '../ui';
import { RINGS, playRing } from '../ring';

const ROLES = ['accountant', 'hr', 'manager', 'cashier', 'waiter', 'chef'];

// إعدادات كل مجموعة: [المفتاح، الاسم، النوع، القيمة لو لسه متحددتش]
const SETTINGS = {
  sell: [['posParts', 'المكونات تظهر للكاشير قبل ما يضيف أي منتج', 'flag', '1'], ['cashierCharge', 'عجز الدرج ينزل خصم على الكاشير اللي قفل اليوم', 'flag', '1'], ['payPhotos', 'لازم صورة إيصال مع كل دفع إلكتروني', 'flag', '1'], ['serviceOn', 'شغّل الخدمة', 'flag', '0'], ['serviceRate', 'نسبة الخدمة %', 'number', ''], ['serviceTakeaway', 'الخدمة على التيك أواي', 'flag', '0'], ['taxOn', 'شغّل الضريبة', 'flag', '0'], ['taxRate', 'نسبة الضريبة %', 'number', ''], ['taxOnService', 'الضريبة تتحسب على المبلغ + الخدمة', 'flag', '1'], ['tableCount', 'عدد ترابيزات الصالة', 'number', '20']],
  events: [['eventTaxed', 'الخدمة والضريبة تتحسب على رسوم الحجوزات والمناسبات كمان', 'flag', '0']],
  buy: [['requirePhotos', 'لازم صورة الفاتورة أو الإيصال مع كل مصروف ومشتريات', 'flag', '1'], ['dueAlertDays', 'تنبيه سداد الموردين قبلها بكام يوم', 'number', '3']],
  stock: [['wasteCharge', 'تحميل الهالك على الموظف', 'flag', '0'], ['wasteFirstPct', 'أول مرة (% من الأساس)', 'number', '0'], ['wasteSecondPct', 'تاني مرة (%)', 'number', '50'], ['wasteThirdPct', 'تالت مرة وأكتر (%)', 'number', '100'], ['countCharge', 'عجز الجرد يتحمّل على الباريستا', 'flag', '1'], ['countReviewPct', 'الجرد: فرق أكبر من كام % لازم يتعد تاني', 'number', '20'], ['expiryAlertDays', 'تنبيه الصلاحية قبلها بكام يوم', 'number', '7']],
  phone: [['tablets', 'تشغيل الدخول من الموبايل والتابلت (الويتر والفريق والحضور)', 'flag', '0'], ['guestOrders', 'العميل يقدر يطلب من موبايله', 'flag', '0'], ['guestOnline', 'أكواد الترابيزات تفتح من باقة الموبايل كمان', 'flag', '0'], ['guestApproval', 'طلب العميل من الموبايل يستنى موافقة الكاشير', 'flag', '1'], ['guestRing', 'رنة أوردر الترابيزة', 'ring', '1'], ['waiterRing', 'موبايل الويتر يرن لما ترابيزة تنادي', 'flag', '1'], ['guestReviews', 'العميل يقيّم من موبايله لما يطلب الحساب', 'flag', '1']],
  system: [['cafeName', 'اسم الكافيه على الإيصال', 'text', 'Jireh'], ['footer', 'سطر آخر الإيصال', 'text', 'شكراً لزيارتكم'], ['footerEn', 'سطر آخر الإيصال (إنجليزي)', 'text', 'Thank you for visiting']],
};
// دول بيتظبطوا من جهاز الكافيه نفسه بس
const CAFE_ONLY = ['tablets', 'guestOnline'];
const DEFAULTS = Object.fromEntries(Object.values(SETTINGS).flat().map(([key, , , fallback]) => [key, fallback]));
// باقي التعديلات ليها شاشاتها: زرار بيفتحها على طول
const LINKS = {
  sell: [['settings', 'المنتجات'], ['settings', 'الإضافات'], ['settings', 'طرق الدفع'], ['settings', 'أنواع اللبن'], ['settings', 'التحلية'], ['settings', 'التغليف'], ['settings', 'الضريبة والخدمة']],
  events: [['events']],
  buy: [['orders', 'حد الطلب والموردين'], ['suppliers'], ['purchases']],
  stock: [['recipes', 'الوصفات'], ['recipes', 'الأسعار والمكسب'], ['settings', 'المخزن'], ['settings', 'الهالك']],
  money: [['reports', 'الشجرة المحاسبية'], ['reports', 'الأصول']],
  staff: [['hr', 'الموظفين والهيكل'], ['hr', 'القواعد']],
  phone: [['settings', 'الموبايل والتابلت'], ['settings', 'أكواد QR'], ['settings', 'الدخول من بعيد']],
  system: [['settings', 'المستخدمين'], ['settings', 'الإيصال والطابعات'], ['settings', 'البيانات']],
};
const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function Switch({ on, onChange, disabled, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={on ? 'switch on' : 'switch'} onClick={onChange}>
      <i /><span>{on ? 'مفتوح' : 'مقفول'}</span>
    </button>
  );
}

// حساب جديد باسمه وصلاحياته، أو تعديل حساب موجود. start: يبدأ من صلاحيات دور جاهز وبعدين يزود أو يشيل
function Account({ data, person, features, onClose, onDone }) {
  const { run, toast } = useUi();
  const [name, setName] = useState(person?.name || '');
  const [pin, setPin] = useState('');
  const [list, setList] = useState(features);
  const label = (id) => data.features.find((f) => f.id === id).label;
  // الميزة اللي ملهاش شاشة لوحدها بتاخد معاها اللي محتاجاه
  const flip = (id) => {
    if (!list.includes(id)) { const need = data.needs[id]; return setList([...list, id, ...(need && !need.some((n) => list.includes(n)) ? [need[0]] : [])]); }
    let next = list.filter((f) => f !== id);
    next = next.filter((f) => !data.needs[f] || data.needs[f].some((n) => next.includes(n)));
    return setList(next);
  };
  return (
    <Modal title={person ? `حساب ${person.name}` : 'حساب جديد'} wide onClose={onClose}>
      {!person && <Field label="اسم الحساب (اسم الشخص أو وظيفته، زي: القائم بالأعمال)" maxLength="40" value={name} onChange={(e) => setName(e.target.value)} />}
      <PasswordInput label={person ? 'باسورد جديد (سيبه فاضي لو مش هتغيّره)' : 'الباسورد (8 حروف على الأقل: حرف ورقم ورمز، عربي أو إنجليزي)'} value={pin} onChange={(e) => setPin(e.target.value)} />
      <h3>يقدر يشتغل على إيه؟</h3>
      <div className="chips">
        {ROLES.map((r) => <button type="button" key={r} className={same([...list].sort(), [...(data.roles[r] || [])].sort()) ? 'on' : ''} onClick={() => setList([...(data.roles[r] || [])])}>{`زي ${data.roles_labels[r]}`}</button>)}
        <button type="button" onClick={() => setList([])}>شيل الكل</button>
      </div>
      <div className="bulk-list sweet-products">
        {data.groups.map((g) => { const every = g.features.every((id) => list.includes(id)); return (
          <div key={g.id}>
            <b>{g.label} <button type="button" onClick={() => setList(every ? g.features.reduce((l, id) => l.filter((f) => f !== id), list) : [...new Set([...list, ...g.features])])}>{every ? 'شيل الكل' : 'اختار الكل'}</button></b>
            {g.features.map((id) => <label className="check" key={id}><input type="checkbox" checked={list.includes(id)} onChange={() => flip(id)} /> <span>{label(id)}{data.closed.includes(id) && <small> (مقفول)</small>}</span></label>)}
          </div>
        ); })}
      </div>
      {list.includes('settings') && <p className="warn-line">صلاحية الإعدادات بتخليه يعمل ويوقف حسابات ويغير باسوردات (غير حسابك).</p>}
      <button className="primary" disabled={!list.length || (!person && (!name.trim() || !pin))} onClick={() => run(async () => { await call('saveAccess', { name: person?.name || name, pin, features: list, fresh: !person }); toast('اتحفظ الحساب'); onDone(); })}>حفظ</button>
    </Modal>
  );
}

export default function Permissions({ screens = [], tabs = [], onGo, reload }) {
  const { run, toast, prompt, conn } = useUi();
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null); // roles, custom, closed, hidden, settings
  const [start, setStart] = useState(null);
  const [open, setOpen] = useState('sell');
  const [account, setAccount] = useState(null); // {} = جديد، { person } = تعديل
  const load = () => run(async () => {
    const [d, s] = [await call('permissions'), await call('settings')];
    const now = { roles: d.roles, custom: d.custom || {}, closed: d.closed, hidden: d.hidden, settings: Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, (k === 'payPhotos' ? s.payPhotos || s.requirePhotos : s[k]) ?? DEFAULTS[k]])) };
    setData(d);
    setForm(now);
    setStart(now);
  });
  useEffect(() => { load(); }, []);
  if (!data || !form) return <Loader />;

  const { roles, custom, closed, hidden, settings } = form;
  const put = (part) => setForm({ ...form, ...part });
  const feature = (id) => data.features.find((f) => f.id === id);
  const isOpen = (id) => !closed.includes(id);
  const people = data.users.filter((u) => !(u.top ?? ['owner', 'programmer'].includes(u.role)));
  const columns = data.owner_role ? ['owner', ...ROLES] : ROLES;
  const dirty = !same(form, start);
  const setGroup = (g, on) => {
    const ids = g.features.filter((id) => !feature(id).core);
    put({ closed: on ? closed.filter((id) => !ids.includes(id)) : [...new Set([...closed, ...ids])] });
  };
  const openAccount = async (person) => {
    if (dirty && !(await prompt('في تعديلات متحفظتش وهتضيع. تكمل؟', false))) return;
    if (dirty) setForm(start);
    setAccount({ person });
  };
  const leave = async (id, sub) => {
    if (dirty && !(await prompt('في تعديلات متحفظتش. تخرج من غير حفظ؟', false))) return;
    onGo(id, sub);
  };
  const save = async () => {
    const shut = closed.filter((id) => !start.closed.includes(id));
    if (shut.length && !(await prompt(`هيتقفل على الكل: ${shut.map((id) => feature(id).label).join('، ')}. تأكيد؟`, false))) return;
    run(async () => {
      const changed = Object.fromEntries(Object.entries(settings).filter(([k, v]) => v !== start.settings[k]));
      if (Object.keys(changed).length) await call('saveSettings', changed);
      await call('savePermissions', { roles, users: custom, closed, hidden });
      toast('اتحفظت الصلاحيات — بتتطبق من أول عملية جاية');
      await load();
      reload?.();
    });
  };
  const field = ([key, label, type]) => {
    if (['remote', 'tablet'].includes(conn?.mode) && CAFE_ONLY.includes(key)) return <div className="ctl-line" key={key}><span>{label}</span><small>من كمبيوتر الكافيه بس</small></div>;
    const set = (value) => put({ settings: { ...settings, [key]: value } });
    if (type === 'flag') return <div className="ctl-line" key={key}><span>{label}</span><Switch label={label} on={settings[key] === '1'} onChange={() => set(settings[key] === '1' ? '0' : '1')} /></div>;
    if (type === 'ring') return <label className="ctl-line" key={key}><span>{label}</span><select value={settings[key]} onChange={(e) => { playRing(e.target.value); set(e.target.value); }}>{['1', '2', '3', '0'].map((k) => <option key={k} value={k}>{RINGS[k]}</option>)}</select></label>;
    return <label className="ctl-line" key={key}><span>{label}</span><input type={type} min="0" step="any" value={settings[key]} onChange={(e) => set(e.target.value)} /></label>;
  };

  return (
    <div className="page">
      <div className="card">
        <h2>التحكم في السيستم والصلاحيات</h2>
        <p className="muted-line">كل مجموعة جواها كل اللي يخصها. «مقفول» بيوقف الميزة ويخفيها عند الكل، حتى صاحب البيزنس، والداتا المسجلة بتفضل زي ما هي وترجع لما تفتحها. علامات الأدوار بتحدد مين يستخدم الميزة وهي مفتوحة.</p>
      </div>
      <div className="card">
        <div className="row"><h2>الحسابات</h2><button type="button" className="primary" onClick={() => openAccount()}>+ حساب جديد</button></div>
        <p className="muted-line">اعمل حساب بأي اسم، زي «القائم بالأعمال»، وعلّم على الصلاحيات اللي محتاجها بس.</p>
        <div className="scroll-x">
          <table className="data">
            <thead><tr><th>الحساب</th><th>الصلاحيات</th><th>عدد الصلاحيات</th><th /></tr></thead>
            <tbody>
              {people.map((u) => (
                <tr key={u.id}><td><b>{u.name}</b></td><td>{u.role !== 'custom' && start.custom[u.name] ? `${data.roles_labels[u.role]} (خاص)` : data.roles_labels[u.role]}</td><td>{(start.custom[u.name] || start.roles[u.role] || []).length}</td>
                  <td><button type="button" onClick={() => openAccount(u)}>تعديل</button>{' '}
                    <button type="button" className="danger" onClick={async () => { if (await prompt(`إيقاف ${u.name}؟`, false)) run(async () => { await call('disableUser', { id: u.id }); toast('اتوقف الحساب'); load(); }); }}>إيقاف</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {account && <Account data={data} person={account.person} features={account.person ? start.custom[account.person.name] || start.roles[account.person.role] || [] : []} onClose={() => setAccount(null)} onDone={() => { setAccount(null); load(); }} />}
      {data.groups.map((g) => {
        const off = g.features.filter((id) => !isOpen(id)).length;
        const gone = hidden.filter((h) => g.screens.includes(h.split('/')[0])).length;
        const canClose = g.features.some((id) => !feature(id).core);
        const fields = SETTINGS[g.id] || [];
        const links = LINKS[g.id].map(([id, sub]) => [tabs.find((t) => t.id === id), sub]).filter(([t, sub]) => t && (!sub || t.subs?.includes(sub)));
        const pages = g.screens.map((id) => screens.find((t) => t.id === id)).filter(Boolean);
        return (
          <section className="card ctl" key={g.id}>
            <button type="button" className="ctl-head" aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? null : g.id)}>
              <b>{g.label}</b>
              {gone > 0 && <small className="neg">{`${gone} صفحة مخفية`}</small>}
              {(off > 0 || !gone) && <small className={off ? 'neg' : ''}>{off ? `${off} مقفول من ${g.features.length}` : 'كله مفتوح'}</small>}
              <span className="caret">{open === g.id ? '▴' : '▾'}</span>
            </button>
            {open === g.id && (
              <div className="ctl-body">
                {canClose && g.features.length > 1 && <div className="row"><button type="button" onClick={() => setGroup(g, true)}>افتح المجموعة كلها</button><button type="button" onClick={() => setGroup(g, false)}>اقفل المجموعة كلها</button></div>}
                <div className="scroll-x">
                  <table className="data perms">
                    <thead><tr><th>الميزة</th><th>في السيستم</th>{columns.map((r) => <th key={r}>{data.roles_labels[r]}</th>)}</tr></thead>
                    <tbody>
                      {g.features.map(feature).map((f) => (
                        <tr key={f.id} className={isOpen(f.id) ? '' : 'muted'}>
                          <td>{f.label}</td>
                          <td>{f.core ? <small>أساسي، مفتوح دايماً</small> : <Switch label={f.label} on={isOpen(f.id)} onChange={() => put({ closed: toggle(closed, f.id) })} />}</td>
                          {columns.map((r) => (
                            <td key={r}><input type="checkbox" aria-label={`${f.label} — ${data.roles_labels[r]}`} disabled={!isOpen(f.id)} checked={(roles[r] || []).includes(f.id)} onChange={() => put({ roles: { ...roles, [r]: toggle(roles[r] || [], f.id) } })} /></td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {pages.map((t) => (
                  <div key={t.id}>
                    <h3>صفحات {t.label}</h3>
                    <p className="muted-line">دوس على الصفحة علشان تخفيها من القايمة أو ترجعها.</p>
                    <div className="chips">{t.subs.map((s) => {
                      const id = `${t.id}/${s}`;
                      const shown = !hidden.includes(id);
                      return <button type="button" key={s} aria-pressed={shown} className={shown ? 'on' : 'gone'} onClick={() => put({ hidden: toggle(hidden, id) })}>{s}</button>;
                    })}</div>
                  </div>
                ))}
                {fields.length > 0 && <><h3>الإعدادات</h3><div className="ctl-fields">{fields.map(field)}</div></>}
                {links.length > 0 && <><h3>تعديلات تانية</h3><div className="row">{links.map(([t, sub]) => <button type="button" key={`${t.id}${sub || ''}`} onClick={() => leave(t.id, sub)}>{sub || t.label} ←</button>)}</div></>}
              </div>
            )}
          </section>
        );
      })}

      <div className="card">
        <h2>صلاحيات خاصة لشخص معين</h2>
        <p><small>لو عايز حد بالذات يختلف عن باقي دوره، فعّل "خاص" واختار له. من غير كده بياخد صلاحيات دوره.</small></p>
        {people.length > 0 && (
          <div className="scroll-x">
            <table className="data perms">
              <thead><tr><th>الصلاحيات</th>{people.map((u) => (
                <th key={u.name}>
                  {u.name}<br /><small>{data.roles_labels[u.role]}</small><br />
                  <label className="check inline"><input type="checkbox" disabled={u.role === 'custom'} checked={u.role === 'custom' || !!custom[u.name]}
                    onChange={(e) => put({ custom: { ...custom, [u.name]: e.target.checked ? [...(roles[u.role] || [])] : undefined } })} /> خاص</label>
                </th>
              ))}</tr></thead>
              {data.groups.map((g) => (
                <tbody key={g.id}>
                  <tr className="ctl-sep"><th colSpan={people.length + 1}>{g.label}</th></tr>
                  {g.features.map(feature).map((f) => (
                    <tr key={f.id} className={isOpen(f.id) ? '' : 'muted'}>
                      <td>{f.label}{!isOpen(f.id) && <small> (مقفول)</small>}</td>
                      {people.map((u) => {
                        const list = custom[u.name] || roles[u.role] || [];
                        return <td key={u.name}><input type="checkbox" aria-label={`${f.label} — ${u.name}`} disabled={(u.role !== 'custom' && !custom[u.name]) || !isOpen(f.id)} checked={list.includes(f.id)} onChange={() => put({ custom: { ...custom, [u.name]: toggle(list, f.id) } })} /></td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
        {!people.length && <p>مفيش مستخدمين غيرك — ضيفهم من «حساب جديد» فوق</p>}
      </div>
      <div className="ctl-save">
        <b>{dirty ? 'في تعديلات متحفظتش' : 'كل حاجة محفوظة'}</b>
        {dirty && <button type="button" onClick={() => setForm(start)}>رجوع عن التعديلات</button>}
        <button type="button" className="primary big" disabled={!dirty} onClick={save}>حفظ</button>
      </div>
    </div>
  );
}
