// الدخول من بعيد: شاشة أول تشغيل، وشاشة انقطاع الاتصال، وإعدادات جهاز الكافيه
import { useEffect, useState } from 'react';
import { Field, PasswordInput, call, useUi } from '../ui';
import { Loader, Logo } from '../Logo';
import { lang, toggleLang } from '../i18n';

const when = (iso) => new Date(iso).toLocaleString(lang === 'en' ? 'en-GB' : 'ar-EG', { dateStyle: 'medium', timeStyle: 'short' });

export function ConnectForm({ run }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); setBusy(true); run(() => call('connectTo', { code })).finally(() => setBusy(false)); }}>
      <label className="field"><span>كود الاتصال (من جهاز الكافيه: الإعدادات ← الدخول من بعيد)</span><textarea dir="ltr" rows="3" required value={code} onChange={(e) => setCode(e.target.value)} /></label>
      <button className="primary" disabled={busy}>{busy ? 'بيتصل…' : 'اتصل بالكافيه'}</button>
    </form>
  );
}

export function CopyForm({ run }) {
  const [pass, setPass] = useState('');
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => call('openCopy', { pass })); }}>
      <PasswordInput label="كلمة سر النسخة" value={pass} onChange={(e) => setPass(e.target.value)} />
      <button disabled={!pass}>افتح آخر نسخة من Google Drive (للعرض بس)</button>
    </form>
  );
}

// أول تشغيل على جهاز جديد
export function FirstRun({ run }) {
  const [connect, setConnect] = useState(false);
  return (
    <div className="login wide">
      <Logo animate />
      <h2>الجهاز ده هيشتغل إزاي؟</h2>
      {!connect ? (
        <>
          <button className="primary big" onClick={() => run(() => call('useMain'))}>ده جهاز الكافيه الأساسي</button>
          <p className="muted-line">الداتا بتتحفظ على الجهاز ده.</p>
          <button className="big" onClick={() => setConnect(true)}>متابعة كافيه من بعيد</button>
          <p className="muted-line">بتشتغل على داتا الكافيه نفسها عن طريق النت، ومفيش داتا بتتسجل على الجهاز ده.</p>
        </>
      ) : (
        <>
          <ConnectForm run={run} />
          <CopyForm run={run} />
          <button className="ghost" onClick={() => setConnect(false)}>رجوع</button>
        </>
      )}
      <button type="button" className="ghost" data-keep="1" onClick={toggleLang}>{lang === 'en' ? 'عربي' : 'English'}</button>
    </div>
  );
}

// الكافيه مش بيرد قبل الدخول
export function Offline({ conn, run, retry }) {
  const [change, setChange] = useState(false);
  return (
    <div className="login wide">
      <Logo />
      <h2>مش متصل بالكافيه</h2>
      <p className="warn">{conn.problem}</p>
      <button className="primary big" onClick={retry}>جرّب تاني</button>
      <CopyForm run={run} />
      {change ? <ConnectForm run={run} /> : <button className="ghost" onClick={() => setChange(true)}>كود اتصال جديد</button>}
      {conn.hasLocal && <button className="ghost" onClick={() => run(() => call('useMain'))}>ارجع للداتا اللي على الجهاز ده</button>}
    </div>
  );
}

// الشريط اللي فوق: متصل ولا لأ، أو نسخة للعرض
export function ConnBar({ conn, run }) {
  if (conn?.mode === 'remote') {
    return (
      <div className={conn.online === false ? 'conn-bar off' : 'conn-bar'}>
        <b>{conn.online === false ? 'الكافيه مش متصل' : 'متصل بالكافيه من بعيد'}</b>
        {conn.online === false && <span>{conn.problem}</span>}
        {conn.hasLocal && <button className="ghost" onClick={() => run(() => call('useMain'))}>ارجع للداتا اللي على الجهاز ده</button>}
      </div>
    );
  }
  if (conn?.mode === 'copy') {
    return (
      <div className="conn-bar copy">
        <b>للعرض بس — نسخة من {when(conn.at)}</b>
        <button className="ghost" onClick={() => run(() => call('reconnect'))}>اتصل بالكافيه</button>
        {conn.hasLocal && <button className="ghost" onClick={() => run(() => call('useMain'))}>ارجع للداتا اللي على الجهاز ده</button>}
      </div>
    );
  }
  return null;
}

export default function RemoteSettings() {
  const { run, toast, prompt, user } = useUi();
  const [data, setData] = useState(null);
  const [relay, setRelay] = useState('');
  const [dir, setDir] = useState('');
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');
  const load = async (first) => {
    try {
      const d = await call('remoteAccess');
      setData(d);
      if (first) { setRelay(d.relay); setDir(d.copy.dir); }
    } catch (e) { setError(e.message); }
  };
  useEffect(() => {
    load(true);
    const timer = setInterval(() => load(false), 5000);
    return () => clearInterval(timer);
  }, [user?.name]);
  if (error && !data) return <div className="card narrow"><p className="warn">{error}</p></div>;
  if (!data) return <Loader />;
  const save = (values, text) => run(async () => { await call('saveRemoteAccess', { on: data.on, relay, ...values }); await load(true); toast(text); });
  return (
    <>
      <div className="card narrow">
        <h3>الدخول من بعيد</h3>
        <p className="muted-line">أي جهاز عليه البرنامج يقدر يشتغل على الداتا دي عن طريق النت بكود الاتصال، وبعدها باسم وباسورد حساب معاه صلاحية «الدخول من بعيد». لازم الجهاز ده يكون شغال والبرنامج مفتوح.</p>
        <Field label="عنوان الوسيط" dir="ltr" placeholder="https://" value={relay} onChange={(e) => setRelay(e.target.value)} />
        <label className="check"><input type="checkbox" checked={data.on} onChange={(e) => save({ on: e.target.checked }, e.target.checked ? 'اتفتح الدخول من بعيد' : 'اتقفل الدخول من بعيد')} /> تشغيل الدخول من بعيد</label>
        {relay !== data.relay && <button className="primary" onClick={() => save({}, 'اتحفظ')}>حفظ العنوان</button>}
        {data.on && <p className={data.connected ? 'ok-line' : 'warn'}>{data.connected ? 'الجهاز متصل وجاهز' : data.error || 'بيتصل…'}</p>}
        {data.on && data.code && (
          <>
            <label className="field"><span>كود الاتصال — ابعته للي هيدخل بس، زي الباسورد</span><textarea dir="ltr" rows="3" readOnly value={data.code} onFocus={(e) => e.target.select()} /></label>
            <div className="row">
              <button onClick={() => run(async () => { await navigator.clipboard.writeText(data.code); toast('اتنسخ الكود'); })}>نسخ الكود</button>
              <button className="danger" onClick={async () => { if (await prompt('كود جديد؟ كل الأجهزة اللي على الكود القديم هتقف فورًا', false)) save({ fresh: true }, 'اتعمل كود جديد'); }}>كود جديد</button>
            </div>
            <h3>داخل من بعيد دلوقتي</h3>
            {data.online.length ? data.online.map((o, i) => <div key={i}>{o.name}</div>) : <p className="muted-line">مفيش حد</p>}
          </>
        )}
      </div>
      <div className="card narrow">
        <h3>نسخة مشفرة على Google Drive</h3>
        <p className="muted-line">نسخة مرة كل يوم في ساعة النسخة اليومية (من الإعدادات ← البيانات)، وآخر 7 أيام. لو الجهاز كان مقفول وقتها بتتاخد أول ما يفتح. بتفتحها من جهازك لو جهاز الكافيه مقفول، للعرض بس ومن غير صور الإيصالات. لازم Google Drive للكمبيوتر يكون شغال على الجهازين.</p>
        <div className="row"><button onClick={() => run(async () => { const d = await call('pickCopyDir'); if (d) setDir(d); })}>اختار فولدر Google Drive</button><span dir="ltr">{dir}</span></div>
        <PasswordInput label={data.copy.dir ? 'كلمة سر جديدة للنسخة (سيبها فاضية لو مش هتغيرها)' : 'كلمة سر النسخة (8 حروف على الأقل)'} value={pass} onChange={(e) => setPass(e.target.value)} />
        <p className="warn">احفظ كلمة السر في مكان أمين. لو ضاعت، النسخ مش هتتفتح ومحدش يقدر يرجعها.</p>
        <div className="row">
          <button className="primary" onClick={() => run(async () => { await call('saveCopy', { dir, pass }); setPass(''); await load(true); toast('اتحفظت أول نسخة'); })}>{data.copy.dir ? 'حفظ وعمل نسخة دلوقتي' : 'تشغيل النسخة'}</button>
          {data.copy.dir && <button onClick={() => run(async () => { await call('saveCopy', { off: true }); await load(true); toast('اتقفلت'); })}>إيقاف</button>}
        </div>
        {data.copy.at && <p className="ok-line">آخر نسخة: {when(data.copy.at)}</p>}
        {data.copy.error && <p className="warn">{data.copy.error}</p>}
      </div>
      <div className="card narrow">
        <h3>الجهاز ده يتابع كافيه تاني</h3>
        <p className="muted-line">الداتا اللي على الجهاز ده بتفضل زي ما هي، وتقدر ترجعلها في أي وقت.</p>
        <ConnectForm run={run} />
        <CopyForm run={run} />
      </div>
    </>
  );
}
