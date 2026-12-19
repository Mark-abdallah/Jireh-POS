import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ui, Modal, call, can, shrinkImage } from './ui';
import { applyTheme, brandColorOf, removeBackground } from './theme';
import { isTablet } from './transport';
import Purchases from './screens/Purchases';
import Hr, { SUBS as hrSubs } from './screens/Hr';
import Permissions from './screens/Permissions';
import Pos from './screens/Pos';
import Expenses from './screens/Expenses';
import Drawer from './screens/Drawer';
import Reports, { SUBS as reportSubs } from './screens/Reports';
import Settings, { SUBS as settingsSubs } from './screens/Settings';
import Sales, { SUBS as salesSubs } from './screens/Sales';
import { Loader, Brand, setBrand, hasLogo } from './Logo';
import { lang, toggleLang } from './i18n';
import Payroll, { SUBS as payrollSubs } from './screens/Payroll';
import Recipes, { SUBS as recipeSubs } from './screens/Recipes';
import Staff from './screens/Staff';
import Suppliers from './screens/Suppliers';
import Help from './screens/Help';

function beep() {
  try {
    const audio = new AudioContext();
    for (const at of [0, 0.25]) {
      const tone = audio.createOscillator();
      tone.frequency.value = 880;
      tone.connect(audio.destination);
      tone.start(audio.currentTime + at);
      tone.stop(audio.currentTime + at + 0.15);
    }
    setTimeout(() => audio.close(), 700);
  } catch { /* مفيش صوت */ }
}

// جرس التنبيهات: بيرن لما يظهر تنبيه جديد
function Alerts({ run }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const seen = useRef(new Set());
  const load = async () => {
    try {
      const rows = await call('alerts');
      if (rows.some((r) => !seen.current.has(r.key))) { beep(); setOpen(true); }
      seen.current = new Set(rows.map((r) => r.key));
      setList(rows);
    } catch { /* هيحاول تاني */ }
  };
  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <button className={list.length ? 'bell on' : 'bell'} onClick={() => setOpen(!open)}>🔔 {list.length || ''}</button>
      {open && list.length > 0 && (
        <div className="alerts">
          {list.map((a) => (
            <div key={a.key}>⚠️ {a.text}{a.dismiss && <button onClick={() => run(async () => { await call('clearAlert', { key: a.key }); await load(); })}>تم</button>}</div>
          ))}
          <button onClick={() => setOpen(false)}>إخفاء</button>
        </div>
      )}
    </>
  );
}

// أيقونات القائمة (خطوط بسيطة)
const ICONS = {
  pos: 'M5 8h12v5a6 6 0 0 1-12 0zM17 9h1.5a2.5 2.5 0 0 1 0 5H17M8 2v3M11 2v3M14 2v3',
  sales: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  expenses: 'M3 6h18M3 12h18M3 18h12M19 15v6M16 18h6',
  suppliers: 'M2 7h11v9H2zM13 10h4l4 3v3h-8M6 19a2 2 0 1 0 0-.1M17 19a2 2 0 1 0 0-.1',
  payroll: 'M2 6h20v12H2zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M6 12h.01M18 12h.01',
  drawer: 'M3 4h18v6H3zM3 10h18v10H3zM10 7h4M10 15h4',
  reports: 'M4 3h12l4 4v14H4zM8 17v-4M12 17v-7M16 17v-2',
  staff: 'M9 7a3 3 0 1 0 0 .1M3 20a6 6 0 0 1 12 0M17 11l2 2 4-4',
  recipes: 'M6 3h10a2 2 0 0 1 2 2v16H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 8h6M8 12h6M8 16h4',
  settings: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
  purchases: 'M3 4h2l2 11h11l2-8H6M9 20a1 1 0 1 0 0-.1M17 20a1 1 0 1 0 0-.1',
  hr: 'M12 3a3 3 0 1 0 0 .1M5 21v-3a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v3M12 14v7',
  permissions: 'M12 2l8 4v6c0 5-3.5 9-8 10c-4.5-1-8-5-8-10V6zM9 12l2 2 4-4',
  help: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01',
};
const Icon = ({ d }) => <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

// كل شاشة بتظهر لمين عنده صلاحيتها (من شاشة الصلاحيات)
const TABS = [
  { id: 'pos', label: 'البيع', Screen: Pos, feature: 'pos' },
  { id: 'purchases', label: 'فواتير المشتريات', Screen: Purchases, feature: 'purchases' },
  { id: 'sales', label: 'المبيعات والفريق', Screen: Sales, subs: salesSubs, feature: 'sales' },
  { id: 'expenses', label: 'المصروفات والمشتريات', Screen: Expenses, feature: 'expenses' },
  { id: 'suppliers', label: 'الموردين', Screen: Suppliers, feature: 'suppliers' },
  { id: 'payroll', label: 'المرتبات والإيجارات', Screen: Payroll, subs: payrollSubs, feature: 'payroll_view' },
  { id: 'drawer', label: 'الدرج وتقفيل اليوم', Screen: Drawer, feature: 'drawer' },
  { id: 'reports', label: 'التقارير', Screen: Reports, subs: reportSubs, feature: 'reports' },
  { id: 'hr', label: 'شؤون العاملين', Screen: Hr, subs: hrSubs, feature: 'employees' },
  { id: 'staff', label: 'الحضور', Screen: Staff, feature: 'attendance' },
  { id: 'recipes', label: 'الوصفات والتحضيرات', Screen: Recipes, subs: recipeSubs, feature: 'recipes' },
  { id: 'settings', label: 'الإعدادات', Screen: Settings, subs: settingsSubs, feature: 'settings' },
  { id: 'permissions', label: 'الصلاحيات', Screen: Permissions, owner: true },
  { id: 'help', label: 'دليل الاستخدام', Screen: Help, always: true },
];
const visible = (tab, user) => (tab.always ? true : tab.owner ? user?.role === 'owner' : can(user, tab.feature));
// الإيجارات لمين يقدر يصرف بس
const subsOf = (tab, user) => (tab.id === 'payroll' && !can(user, 'payroll_pay') ? tab.subs.filter((s) => s !== 'الإيجارات') : tab.subs);

function AskModal({ ask, done }) {
  const [value, setValue] = useState('');
  return (
    <Modal title={ask.title} onClose={() => done(null)}>
      <form onSubmit={(e) => { e.preventDefault(); done(ask.input ? value.trim() || null : true); }}>
        {ask.input && <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} />}
        <button className="primary" autoFocus={!ask.input}>تأكيد</button>
      </form>
    </Modal>
  );
}

function Login({ status, onDone, run }) {
  const [name, setName] = useState(status.needsSetup ? 'صاحب المحل' : status.users[0]?.name);
  const [shopName, setShopName] = useState('');
  const [logo, setLogo] = useState('');
  const [color, setColor] = useState('');
  // أول تشغيل: الشعار بيتحط والألوان بتتاخد منه، وتقدر تغيّر اللون
  const pickColor = (c) => { setColor(c); applyTheme(c ? { brand: c } : null); };
  const pickLogo = (file) => run(async () => {
    const image = await removeBackground(await shrinkImage(file, 400, 'image/png'));
    setLogo(image);
    pickColor(await brandColorOf(image) || '');
  });
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (status.needsSetup) {
        if (pin !== confirm) throw new Error('الرقمين مش زي بعض');
        await call('setup', { name, pin, shopName, logo, theme: color ? { brand: color } : null });
      }
      await call('login', { name, pin });
      onDone();
    });
    setPin('');
  };
  return (
    <form className="login" onSubmit={submit}>
      <Brand brand={status.needsSetup ? { name: shopName, logo } : status.brand} className="login-brand" />
      {status.needsSetup ? (
        <>
          <p>أول تشغيل: حط هوية المحل (الاسم والشعار) واعمل حساب صاحب البيزنس — مفتوح له كل حاجة وبيحدد صلاحيات الباقيين</p>
          <label className="field"><span>اسم المحل</span><input value={shopName} onChange={(e) => setShopName(e.target.value)} autoFocus /></label>
          <div className="field"><span>شعار المحل — بيظهر في الشاشة الافتتاحية والإيصالات، وألوان البرنامج بتتاخد منه</span>
            <div className="row">
              <label className="button">{logo ? 'تغيير الشعار' : 'اختار صورة الشعار'}
                <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) pickLogo(f); }} />
              </label>
              {logo && <label className="color-pick">اللون الأساسي <input type="color" value={color || '#97432a'} onChange={(e) => pickColor(e.target.value)} /></label>}
            </div>
          </div>
          <label className="field"><span>اسم صاحب البيزنس</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
        </>
      ) : (
        <select value={name} onChange={(e) => setName(e.target.value)}>
          {status.users.map((u) => <option key={u.name}>{u.name}</option>)}
        </select>
      )}
      <input type="password" inputMode="numeric" placeholder="الرقم السري (4 لـ 8 أرقام)" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus={!status.needsSetup} />
      {status.needsSetup && <input type="password" inputMode="numeric" placeholder="تأكيد الرقم السري" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
      <button className="primary big">دخول</button>
      {isTablet && <a className="ghost" href="?page=attendance">الحضور والإجازات (للموظفين) ←</a>}
      <button type="button" className="ghost" data-keep="1" onClick={toggleLang}>{lang === 'en' ? 'عربي' : 'English'}</button>
    </form>
  );
}

export default function App() {
  const [status, setStatus] = useState(null);
  const [nav, setNav] = useState({ tab: 'pos', sub: null });
  const [expanded, setExpanded] = useState(null);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('menu') === 'small' || window.innerWidth < 900);
  const [message, setMessage] = useState(null);
  const [ask, setAsk] = useState(null);

  const toast = useCallback((text, error) => {
    setMessage({ text, error });
    if (error) beep();
    setTimeout(() => setMessage(null), 3500);
  }, []);
  const run = useCallback(async (fn) => {
    try { return await fn(); } catch (e) { toast(e.message, true); return undefined; }
  }, [toast]);
  const prompt = useCallback((title, input = true) => new Promise((resolve) => setAsk({ title, input, resolve })), []);
  const ui = useMemo(() => ({ toast, run, prompt, user: status?.user }), [toast, run, prompt, status]);

  const [intro, setIntro] = useState(true);
  useEffect(() => {
    // الشعار المرسوم محتاج وقت أطول علشان يكمل
    const timer = setTimeout(() => setIntro(false), hasLogo() ? 3200 : 1800);
    return () => clearTimeout(timer);
  }, []);

  const refresh = () => run(async () => { const s = await call('status'); if (!s.needsSetup) setBrand(s.brand); setStatus(s); });
  useEffect(() => { refresh(); }, []);
  // الإعدادات بتبعت ده لما الاسم أو الشعار يتغير
  useEffect(() => { const f = () => refresh(); window.addEventListener('brand-changed', f); return () => window.removeEventListener('brand-changed', f); }, []);

  const tabs = TABS.filter((t) => visible(t, status?.user)).map((t) => (t.subs ? { ...t, subs: subsOf(t, status.user) } : t));
  const current = tabs.find((t) => t.id === nav.tab) ?? tabs[0] ?? TABS[0];
  const { Screen } = current;
  const go = (tab, sub = null) => {
    setNav({ tab: tab.id, sub: sub ?? tab.subs?.[0] ?? null });
    if (window.innerWidth < 900) setCollapsed(true);
  };
  const openGroup = (tab) => {
    if (collapsed && tab.subs) setCollapsed(false);
    setExpanded(expanded === tab.id && current.id === tab.id ? null : tab.id);
    if (current.id !== tab.id) go(tab);
  };
  const toggleMenu = () => { localStorage.setItem('menu', collapsed ? 'big' : 'small'); setCollapsed(!collapsed); };

  return (
    <Ui.Provider value={ui}>
      {status && (!status.user ? <Login status={status} onDone={() => { setNav({ tab: 'pos', sub: null }); refresh(); }} run={run} /> : (
        <div className={collapsed ? 'shell small' : 'shell'}>
          <aside className="side">
            <div className="side-head">
              <button className="ghost menu-toggle" onClick={toggleMenu} title="القائمة">☰</button>
              {!collapsed && <Brand brand={status.brand} />}
            </div>
            <div className="side-list">
              {tabs.map((t) => {
                const active = current.id === t.id;
                const isOpen = t.subs && expanded === t.id && !collapsed;
                return (
                  <div key={t.id} className={`group${active ? ' active' : ''}${isOpen ? ' open' : ''}`}>
                    <button className="parent" title={t.label} onClick={() => (t.subs ? openGroup(t) : go(t))}>
                      <Icon d={ICONS[t.id]} />
                      <span className="label">{t.label}</span>
                      {t.subs && <span className="caret">▾</span>}
                    </button>
                    {t.subs && (
                      <div className="children">
                        <div>
                          {t.subs.map((s) => (
                            <button key={s} className={active && (nav.sub || t.subs[0]) === s ? 'child on' : 'child'} onClick={() => go(t, s)}>{s}</button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="side-foot">
              <div className="who" title={status.user.name}><b>{status.user.name.slice(0, 1)}</b><span className="label">{status.user.name}</span></div>
              <button className="ghost" data-keep="1" title="Language" onClick={toggleLang}>{lang === 'en' ? 'ع' : 'EN'}<span className="label">{lang === 'en' ? ' عربي' : ' English'}</span></button>
              <button className="ghost" title="خروج" onClick={() => run(async () => { await call('logout'); refresh(); })}>⎋<span className="label"> خروج</span></button>
            </div>
          </aside>
          <section className="content">
            <header className="topbar">
              <h1>{current.label}{nav.tab === current.id && nav.sub && <small> / {nav.sub}</small>}</h1>
              {status.user.role !== 'waiter' && <Alerts key={status.user.name} run={run} />}
            </header>
            <main><Screen key={current.id} sub={nav.tab === current.id ? nav.sub : null} /></main>
          </section>
          {!collapsed && <div className="side-shade" onClick={toggleMenu} />}
        </div>
      ))}
      {(intro || !status) && <div className="splash" onClick={() => setIntro(false)}><Loader full /></div>}
      {ask && <AskModal ask={ask} done={(v) => { ask.resolve(v); setAsk(null); }} />}
      {message && <div className={`toast${message.error ? ' error' : ''}`}>{message.text}</div>}
    </Ui.Provider>
  );
}
