// تحديث البرنامج: يدوّر على آخر نسخة، وينزلها ويسطبها لما حد يدوس
import { useEffect, useState } from 'react';
import { isTablet } from './transport';
import { call, can, useUi } from './ui';

export default function Update({ user }) {
  const mayInstall = !isTablet && can(user, 'settings');
  const { run } = useUi();
  const [state, setState] = useState(null);
  const [checked, setChecked] = useState(false);
  const check = () => run(async () => { setChecked(false); setState((s) => ({ ...s, busy: 'check' })); try { setState(await call('checkUpdate')); setChecked(true); } catch (e) { setState(await call('updateInfo')); throw e; } });
  useEffect(() => { run(async () => { const s = await call('updateInfo'); setState(s); if (s.installed && (!s.busy || s.busy === 'check')) check(); }); }, []);
  // نسبة التنزيل
  const going = state?.busy === 'download';
  useEffect(() => {
    if (!going) return undefined;
    const timer = setInterval(() => call('updateInfo').then((s) => setState((old) => (old.busy === 'download' ? { ...old, percent: s.percent } : old)), () => {}), 700);
    return () => clearInterval(timer);
  }, [going]);
  if (!state) return null;
  const install = () => run(async () => { setState({ ...state, busy: 'download', percent: 0 }); try { setState(await call('installUpdate')); } catch (e) { setState(await call('updateInfo')); throw e; } });
  return (
    <div className="page"><div className="card narrow update-card">
      <h3>تحديث البرنامج</h3>
      <p>{isTablet ? 'النسخة اللي على جهاز الكافيه:' : 'النسخة اللي عندك:'} <b dir="ltr" data-keep="1">{state.version}</b></p>
      {!state.installed && <p>التحديث بيشتغل من البرنامج المتسطب بس</p>}
      {state.busy === 'check' && <p>بيدوّر على آخر نسخة…</p>}
      {!state.busy && checked && !state.available && <p><b className="latest">✅ انت على آخر نسخة</b></p>}
      {!state.busy && state.available && (
        <>
          <p>في نسخة جديدة: <b dir="ltr" data-keep="1">{state.latest}</b>{state.size > 0 && <span>{` (${Math.round(state.size / 1048576)} ميجا)`}</span>}</p>
          {!mayInstall && <p className="warn-line">{isTablet ? 'التحديث بيتسطب من جهاز الكافيه نفسه، من حساب معاه صلاحية الإعدادات.' : 'التحديث بيتسطب من حساب معاه صلاحية الإعدادات — بلّغ الأدمن.'}</p>}
          {mayInstall && <p className="warn-line">بعد التنزيل البرنامج هيقفل حوالي دقيقة ويفتح لوحده، والموبايلات والتابلت هيقفوا لحد ما يفتح. الداتا وكود التفعيل بيفضلوا زي ما هم، وبتتاخد نسخة احتياطي قبلها.</p>}
        </>
      )}
      {going && <><p>{`بينزّل التحديث: ${state.percent}%`}</p><progress max="100" value={state.percent} style={{ width: '100%' }} /></>}
      {state.busy === 'install' && <p><b>بيتسطب دلوقتي — البرنامج هيقفل ويفتح لوحده</b></p>}
      <div className="row">
        {mayInstall && state.available && <button className="primary" disabled={!!state.busy} onClick={install}>نزّل وسطّب التحديث</button>}
        {state.installed && <button disabled={!!state.busy} onClick={check}>دوّر على تحديث</button>}
      </div>
    </div></div>
  );
}
