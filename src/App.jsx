import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PasswordInput, Ui, Modal, arabicError, call, can, same } from './ui';
import { isFar, isTablet } from './transport';
import './phone.css';
import { phoneTables } from './phone-tables';
import { scrollAnywhere } from './scroll';
import Purchases from './screens/Purchases';
import Hr, { SUBS as hrSubs } from './screens/Hr';
import Permissions from './screens/Permissions';
import Pos from './screens/Pos';
import Expenses from './screens/Expenses';
import Drawer from './screens/Drawer';
import Waste from './screens/Waste';
import Events from './screens/Events';
import CashierReview from './screens/CashierReview';
import { pageDoc } from './printPage';
import Opening from './screens/Opening';
import { WasteErrors } from './screens/Inventory';
import Reports, { SUBS as reportSubs } from './screens/Reports';
import Settings, { SUBS as settingsSubs } from './screens/Settings';
import Sales, { SUBS as salesSubs } from './screens/Sales';
import { Logo } from './Logo';
import { opened } from './hello';
import { lang, toggleLang } from './i18n';
import Payroll, { SUBS as payrollSubs } from './screens/Payroll';
import Recipes, { SUBS as recipeSubs } from './screens/Recipes';
import Update from './Update';
import Cancelled from './screens/Cancelled';
import Boxes from './screens/Boxes';
import Reviews from './screens/Reviews';
import Staff from './screens/Staff';
import Suppliers from './screens/Suppliers';
import Customers from './screens/Customers';
import { playRing } from './ring';
import WaiterCalls from './WaiterCalls';
import GuestRequests from './GuestRequests';
import PrintPreview from './PrintPreview';
import SupplyOrders, { SUBS as orderSubs } from './screens/SupplyOrders';
import { ConnBar, FirstRun, Offline } from './screens/Remote';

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
function Alerts({ run, onGo, rings, toast }) {
  const ringOn = useRef(rings);
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const seen = useRef(new Set());
  // اللي اتقرا ميتعدّش: الرقم على الجرس بيقل ويختفي لما تفتح التنبيهات
  const [read, setRead] = useState(() => new Set(JSON.parse(localStorage.getItem('alerts-read') || '[]')));
  const readRef = useRef(read);
  const markRead = (rows) => {
    const next = new Set([...readRef.current, ...rows.map((r) => r.key)]);
    readRef.current = next;
    localStorage.setItem('alerts-read', JSON.stringify([...next].slice(-200)));
    setRead(next);
  };
  const unread = list.filter((a) => !read.has(a.key)).length;
  const load = async () => {
    try {
      const rows = await call('alerts');
      // طلب العميل ليه رنته، فمبيرنش الجرس العادي معاها
      if (rows.some((r) => !seen.current.has(r.key) && !readRef.current.has(r.key) && !(ringOn.current && r.key.startsWith('guest-')))) beep();
      seen.current = new Set(rows.map((r) => r.key));
      setList(same(rows));
    } catch { /* هيحاول تاني */ }
  };
  // أوردر جديد من ترابيزة: رنة مختلفة في أي شاشة الكاشير واقف عليها
  const last = useRef(null);
  const pending = useRef(null);
  useEffect(() => {
    if (!rings) return undefined;
    const check = async () => {
      try {
        const g = await call('guestPing');
        ringOn.current = g.ring !== '0';
        if (last.current !== null && g.n > last.current) {
          playRing(g.ring);
          toast(!g.table ? '📱 طلب تيك أواي جديد مستني موافقتك' : g.waiting ? `📱 طلب جديد من ترابيزة ${g.table} مستني موافقتك` : `📱 طلب جديد من ترابيزة ${g.table}`);
          load();
        }
        // حد رد من جهاز تاني: الجرس يتحدّث علطول بدل ما يستنى دوره
        if (pending.current !== null && g.pending < pending.current) load();
        pending.current = g.pending;
        last.current = g.n;
      } catch { /* هيحاول تاني */ }
    };
    check();
    const timer = setInterval(check, 3000);
    return () => clearInterval(timer);
  }, [rings]);
  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    // شاشة البيع لقت طلب عميل: الجرس يرن علطول
    window.addEventListener('alerts-now', load);
    return () => { clearInterval(timer); window.removeEventListener('alerts-now', load); };
  }, []);
  return (
    <>
      <button key={unread} className={unread ? 'bell on' : 'bell'} onClick={() => { if (!open) markRead(list); setOpen(!open); }}>🔔{unread ? ` ${unread}` : ''}</button>
      {open && list.length > 0 && (
        <div className="alerts">
          {list.map((a) => (
            <div key={a.key}>{a.go ? <a href="#" className="alert-link" onClick={(e) => { e.preventDefault(); setOpen(false); onGo(a.go); }}>{a.text}</a> : a.text}{a.dismiss && <button onClick={() => run(async () => { await call('clearAlert', { key: a.key }); await load(); })}>تم</button>}</div>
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
  cancelled: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM9 9l6 6M15 9l-6 6',
  boxes: 'M4 4h16v14H4zM7 18v2M17 18v2M12 8a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM12 8v1M17 9v4',
  drawer: 'M3 4h18v6H3zM3 10h18v10H3zM10 7h4M10 15h4',
  reports: 'M4 3h12l4 4v14H4zM8 17v-4M12 17v-7M16 17v-2',
  staff: 'M9 7a3 3 0 1 0 0 .1M3 20a6 6 0 0 1 12 0M17 11l2 2 4-4',
  review: 'M9 4h6v3H9zM8 5H5v16h14V5h-3M8 14l3 3 5-6',
  waste: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  wasteReview: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M9 14l2 2 4-4',
  update: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5M12 8v6M9 12l3 3 3-3',
  recipes: 'M6 3h10a2 2 0 0 1 2 2v16H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 8h6M8 12h6M8 16h4',
  settings: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
  reviews: 'M12 3l2.7 5.6 6.1.9-4.400 4.300 1 6.100L12 17l-5.400 2.900 1-6.100L3.200 9.500l6.100-.9z',
  purchases: 'M3 4h2l2 11h11l2-8H6M9 20a1 1 0 1 0 0-.1M17 20a1 1 0 1 0 0-.1',
  orders: 'M9 3h6v3H9zM7 4H5v17h14V4h-2M8 11h8M8 15h5',
  hr: 'M12 3a3 3 0 1 0 0 .1M5 21v-3a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v3M12 14v7',
  events: 'M3 5h18v16H3zM3 10h18M8 2v5M16 2v5M12 13v5M9.500 15.500h5',
  customers: 'M9 4a3.500 3.500 0 1 0 0 .1M2 20a7 7 0 0 1 12-5M15 17h7M18.500 13.500v7',
  permissions: 'M12 2l8 4v6c0 5-3.5 9-8 10c-4.5-1-8-5-8-10V6zM9 12l2 2 4-4',
};
const Icon = ({ d }) => <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

// كل شاشة بتظهر لمين عنده صلاحيتها (من شاشة الصلاحيات)
const TABS = [
  { id: 'pos', label: 'البيع', Screen: Pos, feature: 'pos' },
  { id: 'customers', label: 'حسابات العملاء (الآجل)', Screen: Customers, feature: 'credit' },
  { id: 'purchases', label: 'فواتير المشتريات', Screen: Purchases, feature: 'purchases' },
  { id: 'orders', label: 'طلبات الموردين', Screen: SupplyOrders, subs: orderSubs, feature: 'orders' },
  { id: 'sales', label: 'المبيعات والفريق', Screen: Sales, subs: salesSubs, feature: 'sales' },
  { id: 'cancelled', label: 'الأوردرات الملغية', Screen: Cancelled, feature: 'cancelled' },
  { id: 'reviews', label: 'تقييمات العملاء', Screen: Reviews, feature: 'reviews' },
  { id: 'expenses', label: 'المصروفات والمشتريات', Screen: Expenses, feature: 'expenses' },
  { id: 'review', label: 'مراجعة عمليات الكاشير', Screen: CashierReview, feature: 'expenses' },
  { id: 'suppliers', label: 'الموردين والالتزامات', Screen: Suppliers, feature: 'suppliers' },
  { id: 'payroll', label: 'المرتبات والإيجارات', Screen: Payroll, subs: payrollSubs, feature: 'payroll_view' },
  { id: 'drawer', label: 'الدرج وتقفيل اليوم', Screen: Drawer, feature: 'drawer' },
  { id: 'boxes', label: 'إجمالي الخزن', Screen: Boxes, feature: 'boxes' },
  { id: 'waste', label: 'هالك', Screen: Waste, feature: 'waste_add' },
  { id: 'events', label: 'الحجوزات والمناسبات', Screen: Events, feature: 'events' },
  { id: 'wasteReview', label: 'هالك الموظفين والخصم', Screen: WasteErrors, feature: 'waste' },
  { id: 'reports', label: 'التقارير', Screen: Reports, subs: reportSubs, feature: 'reports' },
  { id: 'hr', label: 'شؤون العاملين', Screen: Hr, subs: hrSubs, feature: 'employees' },
  { id: 'staff', label: 'الحضور', Screen: Staff, feature: 'attendance' },
  { id: 'recipes', label: 'الوصفات والتحضيرات', Screen: Recipes, subs: recipeSubs, feature: 'recipes', also: 'chef' },
  { id: 'settings', label: 'الإعدادات', Screen: Settings, subs: settingsSubs, feature: 'settings' },
  { id: 'permissions', label: 'الصلاحيات', Screen: Permissions, owner: true },
  { id: 'update', label: 'تحديث البرنامج', Screen: Update, everyone: true }, // أي حساب يشوف هو على آخر نسخة ولا لأ
];
const visible = (tab, user) => (tab.everyone ? !!user : tab.owner ? (user?.admin ?? ['owner', 'programmer'].includes(user?.role)) : can(user, tab.feature) || (!!tab.also && can(user, tab.also)));
// الإيجارات لمين يقدر يصرف بس
// صفحات جوه شاشة بتتبع صلاحية تانية غير صلاحية الشاشة
const SUB_FEATURE = { payroll: { 'الإيجارات': 'payroll_pay' }, recipes: { 'الأسعار والمكسب': 'recipes', 'أسعار الخامات': 'inventory', 'الجرد': 'inventory', 'هالك أخطاء': 'waste', 'هالك وتواريخ صلاحية': 'waste' } };
const subsOf = (tab, user) => tab.subs
  .filter((s) => { const f = SUB_FEATURE[tab.id]?.[s]; return !f || can(user, f); }).filter((s) => !user?.hidden?.includes(`${tab.id}/${s}`));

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
  const [name, setName] = useState(status.needsSetup ? 'المحاسب' : status.users[0]?.name);
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (status.needsSetup) {
        if (pin !== confirm) throw new Error('الباسوردين مش زي بعض');
        await call('setup', { name, pin });
      }
      await call('login', { name, pin });
      onDone();
    });
    setPin('');
  };
  return (
    <form className="login" onSubmit={submit}>
      <Logo animate />
      {status.needsSetup ? (
        <>
          <p>أول تشغيل: اعمل باسورد للمحاسب (8 حروف على الأقل فيها حرف ورقم ورمز، عربي أو إنجليزي)</p>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </>
      ) : (
        <select value={name} onChange={(e) => setName(e.target.value)}>
          {status.users.map((u) => <option key={u.name}>{u.name}</option>)}
        </select>
      )}
      <PasswordInput placeholder="الباسورد" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus />
      {status.needsSetup && <PasswordInput placeholder="تأكيد الباسورد" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
      <button className="primary big">دخول</button>
      {isFar && <p className="muted-line">تسجيل الحضور من كود الحضور، على واي فاي الكافيه بس</p>}
      {isTablet && !isFar && <a className="ghost" href="?page=attendance">الحضور والإجازات (للموظفين) ←</a>}
      <button type="button" className="ghost" data-keep="1" onClick={toggleLang}>{lang === 'en' ? 'عربي' : 'English'}</button>
    </form>
  );
}

// أي خانة رقم: أقصى قيمة 9,999,999 (سبع خانات)
if (typeof document !== 'undefined') {
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el?.type === 'number' && Number(el.value) > 9999999) el.value = '9999999';
  }, true);
}

phoneTables();
scrollAnywhere();

export default function App() {
  const [status, setStatus] = useState(null);
  const [nav, setNav] = useState({ tab: 'pos', sub: null });
  const [expanded, setExpanded] = useState(null);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('menu') === 'small' || window.innerWidth < 900);
  const [message, setMessage] = useState(null);
  const [ask, setAsk] = useState(null);
  const [conn, setConn] = useState(null); // الجهاز الأساسي ولا متوصل من بعيد

  const toast = useCallback((text, error) => {
    setMessage({ text, error });
    if (error) beep();
    // رسالة الخطأ بتفضل على قد ما تتقري
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => setMessage(null), error ? Math.min(15000, 3500 + String(text).length * 60) : 3500);
  }, []);
  const run = useCallback(async (fn) => {
    try { return await fn(); } catch (e) { toast(arabicError(e), true); return undefined; }
  }, [toast]);
  const prompt = useCallback((title, input = true) => new Promise((resolve) => setAsk({ title, input, resolve })), []);
  const ui = useMemo(() => ({ toast, run, prompt, user: status?.user, conn }), [toast, run, prompt, status, conn?.mode]);


  // لو الشاشة وقفت أكتر من ثانيتين بتتسجل في سجل المشاكل باسم الصفحة
  useEffect(() => {
    if (!window.pos.slow) return undefined;
    let last = performance.now();
    const timer = setInterval(() => {
      const late = performance.now() - last - 500;
      last = performance.now();
      if (late > 2000 && late < 120000) window.pos.slow(`${Math.round(late / 100) / 10} ثانية — ${document.querySelector('.topbar h1')?.innerText || ''}`);
    }, 500);
    return () => clearInterval(timer);
  }, []);

  const refresh = () => run(async () => {
    const c = await call('connection');
    setConn(c);
    if (c.mode === 'new') return;
    try { setStatus(await call('status')); } finally { setConn(await call('connection')); }
  });
  useEffect(() => { refresh(); }, []);
  // حالة الاتصال بتتقري من الجهاز نفسه، من غير طلبات على النت
  useEffect(() => {
    if (conn?.mode !== 'remote') return undefined;
    const timer = setInterval(async () => { const c = await call('connection'); setConn((old) => (JSON.stringify(old) === JSON.stringify(c) ? old : c)); }, 3000);
    return () => clearInterval(timer);
  }, [conn?.mode]);
  const cut = conn?.mode === 'remote' && conn.online === false && !status;
  const ready = !!status || cut || conn?.mode === 'new';
  useEffect(() => { if (ready) opened(); }, [ready]);

  const tabs = TABS.filter((t) => visible(t, status?.user)).map((t) => (t.subs ? { ...t, subs: subsOf(t, status.user) } : t)).filter((t) => !t.subs || t.subs.length);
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
  // Esc: يقفل اللي فوق الأول (نافذة، بعدها الأوردر المفتوح)، ولو مفيش يخرج من الصفحة لشاشة البيع
  const typed = useRef(new Set());
  useEffect(() => { typed.current.clear(); }, [nav]);
  useEffect(() => {
    const onInput = (e) => { if (e.isTrusted !== false && !['search', 'date', 'month', 'checkbox', 'radio'].includes(e.target.type)) typed.current.add(e.target); };
    const onKey = async (e) => {
      if (e.key !== 'Escape' || e.repeat || e.isComposing) return;
      const top = [...document.querySelectorAll('.overlay')].at(-1);
      if (top) { e.preventDefault(); (top.querySelector('.modal > header button') || top).click(); return; }
      if (document.querySelector('.alerts')) { e.preventDefault(); document.querySelector('.bell').click(); return; }
      if (e.target.type === 'search' && e.target.value) return; // أول مرة بتمسح البحث
      const back = document.querySelector('main [data-esc]');
      if (back) { e.preventDefault(); back.click(); return; }
      if (!document.querySelector('.shell') || !tabs[0] || current.id === tabs[0].id) return;
      e.preventDefault();
      const unsaved = [...typed.current].some((el) => el.isConnected && el.closest('main') && String(el.value).trim());
      if (unsaved && !(await prompt('في كلام مكتوب في الصفحة دي ومتحفظش. تخرج من غير حفظ؟', false))) return;
      go(tabs[0]);
    };
    document.addEventListener('input', onInput, true);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('input', onInput, true); window.removeEventListener('keydown', onKey); };
  });
  const toggleMenu = () => { localStorage.setItem('menu', collapsed ? 'big' : 'small'); setCollapsed(!collapsed); };

  return (
    <Ui.Provider value={ui}>
      {conn?.mode === 'new' && <FirstRun run={run} />}
      {cut && <Offline conn={conn} run={run} retry={refresh} />}
      {status && <ConnBar conn={conn} run={run} />}
      {status && (!status.user ? <Login status={status} onDone={() => { setNav({ tab: 'pos', sub: null }); refresh(); }} run={run} /> : status.needsOpening ? (
        <Opening user={status.user} onDone={refresh} onLogout={() => run(async () => { await call('logout'); refresh(); })} />
      ) : (
        <div className={collapsed ? 'shell small' : 'shell'}>
          <aside className="side">
            <div className="side-head">
              <button className="ghost menu-toggle" onClick={toggleMenu} title="القائمة">☰</button>
              {!collapsed && <Logo tagline={false} />}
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
              {conn?.dev && <span className="dev-mark">نسخة تجربة</span>}
              <h1>{current.label}{nav.tab === current.id && nav.sub && <small> / {nav.sub}</small>}</h1>
              {!isTablet && <button className="ghost print-page" title="طباعة الصفحة A4" onClick={() => run(async () => {
                const doc = pageDoc(document.querySelector('.content main'), `${current.label}${nav.tab === current.id && nav.sub ? ` — ${nav.sub}` : ''}`);
                if (!doc.tables.length && !doc.kpis.length) throw new Error('مفيش بيانات في الصفحة دي تتطبع');
                await call('printReport', { paper: 'a4', doc });
              })}>🖨️ A4</button>}
              {status.user.role !== 'waiter' && <Alerts key={status.user.name} run={run} toast={toast} rings={can(status.user, 'pay') && ['main', 'tablet'].includes(conn?.mode)} onGo={([id, sub]) => { const t = tabs.find((x) => x.id === id); if (t) { go(t, sub || null); setExpanded(t.subs ? t.id : null); } }} />}
            </header>
            <main><Screen key={current.id} {...(current.id === 'settings' ? { mode: conn?.mode } : current.id === 'update' ? { user: status.user } : {})} sub={nav.tab === current.id ? nav.sub : null} {...(['permissions', 'orders'].includes(current.id) ? { screens: TABS, tabs, reload: refresh, onGo: (id, sub) => { const t = tabs.find((x) => x.id === id); if (t) { go(t, sub); setExpanded(t.subs ? t.id : null); } } } : {})} /></main>
          </section>
          <div className={ask ? 'floating off' : 'floating'}>
            {current.id !== 'pos' && can(status.user, 'guest_orders') && conn?.mode !== 'copy' && <GuestRequests key={status.user.name} every={conn?.mode === 'remote' ? 12000 : 3000} />}
            {can(status.user, 'pos') && ['main', 'tablet'].includes(conn?.mode) && <WaiterCalls key={status.user.name} phone={status.user.role === 'waiter'} />}
          </div>
          {!collapsed && <div className="side-shade" onClick={toggleMenu} />}
        </div>
      ))}
      {!isTablet && <PrintPreview toast={toast} />}
      {ask && <AskModal ask={ask} done={(v) => { ask.resolve(v); setAsk(null); }} />}
      {message && <div className={`toast${message.error ? ' error' : ''}`} onClick={() => setMessage(null)}>{message.text}</div>}
    </Ui.Provider>
  );
}
