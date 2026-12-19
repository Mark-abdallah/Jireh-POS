// بوابة الموظف من الموبايل: تسجيل دخول وخروج بالوقت الفعلي، وطلب إجازة، وموافقات المدير المباشر
import { useEffect, useState } from 'react';
import { ask } from './api';
import { shrinkImage } from '../ui';

const STATUS = { pending: '⏳ مستنية', approved: '✔ موافق عليها', rejected: '✖ مرفوضة' };
const today = () => new Date().toLocaleDateString('en-CA');

export default function Attendance() {
  const [employees, setEmployees] = useState([]);
  const [login, setLogin] = useState({ id: '', pin: '' });
  const [me, setMe] = useState(null);
  const [view, setView] = useState('home'); // home | leave | approvals
  const [leave, setLeave] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(undefined);
  useEffect(() => { ask('attendanceEmployees', {}).then(setEmployees).catch((e) => setMessage(e.message)); }, []);

  const refresh = () => ask('portal', login).then(setMe);
  const enter = (e) => {
    e.preventDefault();
    refresh().then(() => setMessage('')).catch((err) => setMessage(err.message));
  };
  const out = () => { setMe(null); setLogin({ id: '', pin: '' }); setView('home'); };
  const safely = async (fn) => {
    setBusy(true);
    try { await fn(); } catch (err) { setMessage(err.message); }
    setBusy(false);
  };

  const punch = (action) => async (e) => {
    const photo = e.target.files[0];
    e.target.value = '';
    if (!photo) return;
    await safely(async () => {
      const done = await ask('punch', { ...login, action, photo: await shrinkImage(photo, 640, `${me?.name || ''} — ${new Date().toLocaleString('en-GB', { hour12: false }).replace(',', '')}`) });
      setMessage(`✔ اتسجل ${done.action} — ${done.at.slice(11, 16)}`);
      await refresh();
    });
  };

  const startLeave = () => {
    const type = me.types[0];
    setLeave({ type: type.name, from: type.earliest > today() ? type.earliest : today(), to: '', reason: '', attachment: null });
    setView('leave');
  };
  const rule = me && leave && me.types.find((t) => t.name === leave.type);
  const days = leave?.from && leave?.to && leave.to >= leave.from ? Math.round((Date.parse(leave.to) - Date.parse(leave.from)) / 86400000) + 1 : 0;
  const needsFile = rule && rule.fileAfterDays !== null && rule.fileAfterDays !== undefined && days > rule.fileAfterDays;
  const sendLeave = (e) => {
    e.preventDefault();
    safely(async () => {
      await ask('requestLeave', { ...login, ...leave, to: leave.to || leave.from });
      setMessage('✔ الطلب اتبعت لمديرك');
      setView('home');
      await refresh();
    });
  };
  const attach = async (e) => {
    const picked = e.target.files[0];
    if (!picked) return;
    setLeave({ ...leave, attachment: await shrinkImage(picked) });
  };
  const decide = (l, approve) => safely(async () => {
    const note = approve ? '' : window.prompt(`سبب رفض إجازة ${l.name}`) || '';
    if (!approve && !note) return;
    await ask('decideLeave', { ...login, leaveId: l.id, approve, note });
    setMessage(approve ? `✔ وافقت على إجازة ${l.name}` : `اترفضت إجازة ${l.name}`);
    await refresh();
  });
  const showFile = (l) => safely(async () => setFile(await ask('leaveFile', { ...login, leaveId: l.id })));

  return (
    <div className="public">
      <header><h1>Jireh</h1><b>{me ? me.name : 'الحضور والإجازات'}</b></header>
      {message && <div className="notice" onClick={() => setMessage('')}>{message}</div>}

      {!me && (
        <form className="card" onSubmit={enter}>
          <label className="field"><span>اسمك</span>
            <select value={login.id} onChange={(e) => setLogin({ ...login, id: e.target.value })}>
              <option value="">— اختار —</option>
              {employees.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
          <label className="field"><span>الرقم السري</span><input type="password" inputMode="numeric" value={login.pin} onChange={(e) => setLogin({ ...login, pin: e.target.value })} /></label>
          <button className="primary big" disabled={!login.id || !login.pin}>دخول</button>
          <a className="ghost" href="./">دخول حسابات البرنامج ←</a>
        </form>
      )}

      {me && view === 'home' && (
        <>
          <div className="card">
            <p>ميعادك: <b dir="ltr">{me.schedule.from} - {me.schedule.to}</b>{me.manager && <> — مديرك: {me.manager}</>}</p>
            <p>{me.record ? `✔ مسجل دخول من ${me.record.in_at.slice(11, 16)}` : 'مش مسجل دخول دلوقتي'}</p>
            <div className="grid two">
              <label className={`shoot${busy || me.record ? ' off' : ''}`}>
                📷 تسجيل دخول
                <input type="file" accept="image/*" capture="user" disabled={busy || !!me.record} onChange={punch('in')} />
              </label>
              <label className={`shoot${busy || !me.record ? ' off' : ''}`}>
                📷 تسجيل خروج
                <input type="file" accept="image/*" capture="user" disabled={busy || !me.record} onChange={punch('out')} />
              </label>
            </div>
            <small>الوقت بيتسجل بالدقيقة اللي بتصوّر فيها.</small>
          </div>
          {me.allowance.monthly > 0 && (
            <div className="card">
              <b>رصيد ضيافة أيام العمل: {me.allowance.remaining} ج</b>
              <p><small>{me.allowance.days} يوم شغل الشهر ده × {Math.round((me.allowance.monthly / 30) * 100) / 100} ج − اتصرف {me.allowance.used} ج</small></p>
            </div>
          )}
          <div className="row">
            <button className="primary big" onClick={startLeave}>طلب إجازة</button>
            {me.team.length > 0 && <button className="big" onClick={() => setView('approvals')}>موافقات الإجازات {me.approvals.length > 0 && `(${me.approvals.length})`}</button>}
          </div>
          <div className="card">
            <h3>إجازاتي</h3>
            {me.leaves.map((l) => (
              <div className="line" key={l.id}>
                <span>{l.type} — {l.from}{l.to !== l.from && ` لـ ${l.to}`} ({l.days} يوم)</span>
                <span>{STATUS[l.status]}{l.note && <small> {l.note}</small>}
                  {l.status === 'pending' && <button onClick={() => safely(async () => { await ask('cancelLeave', { ...login, leaveId: l.id }); await refresh(); })}>إلغاء</button>}</span>
              </div>
            ))}
            {!me.leaves.length && <p>مفيش طلبات</p>}
          </div>
          <div className="card">
            <h3>حضوري الشهر ده</h3>
            {me.month.map((d, i) => <div className="line" key={i}><span>{d.day}</span><span dir="ltr">{d.in} → {d.out || '…'}</span></div>)}
            {!me.month.length && <p>لسه مفيش</p>}
          </div>
          <button onClick={out}>خروج</button>
        </>
      )}

      {me && view === 'leave' && leave && (
        <form className="card" onSubmit={sendLeave}>
          <h2>طلب إجازة</h2>
          <div className="chips">
            {me.types.map((t) => (
              <button type="button" key={t.name} className={leave.type === t.name ? 'on' : ''}
                onClick={() => setLeave({ ...leave, type: t.name, from: leave.from < t.earliest ? t.earliest : leave.from })}>{t.name}</button>
            ))}
          </div>
          {rule && (
            <p><small>
              {rule.maxDays} يوم متصلين بالكتير
              {rule.noticeDays ? ` — تتطلب قبلها بـ ${rule.noticeDays} يوم على الأقل` : rule.retroDays ? ` — ينفع لحد ${rule.retroDays} يوم بأثر رجعي` : ''}
              {rule.fileAfterDays !== null && rule.fileAfterDays !== undefined && ` — لو أكتر من ${rule.fileAfterDays} يوم لازم ترفق صورة (زي الكشف)`}
            </small></p>
          )}
          <label className="field"><span>من</span><input type="date" min={rule?.earliest} value={leave.from} onChange={(e) => setLeave({ ...leave, from: e.target.value })} /></label>
          <label className="field"><span>لحد (سيبه فاضي لو يوم واحد)</span><input type="date" min={leave.from} value={leave.to} onChange={(e) => setLeave({ ...leave, to: e.target.value })} /></label>
          <label className="field"><span>السبب</span><input value={leave.reason} onChange={(e) => setLeave({ ...leave, reason: e.target.value })} /></label>
          <label className={`shoot${leave.attachment ? '' : needsFile ? '' : ' off'}`}>
            📎 {leave.attachment ? 'المرفق جاهز ✔ (دوس تغيّره)' : needsFile ? 'صوّر الكشف الطبي (مطلوب)' : 'إرفاق صورة (اختياري)'}
            <input type="file" accept="image/*" onChange={attach} />
          </label>
          <div className="row">
            <button type="button" onClick={() => setView('home')}>رجوع</button>
            <button className="primary big" disabled={busy || (needsFile && !leave.attachment)}>إرسال الطلب</button>
          </div>
        </form>
      )}

      {me && view === 'approvals' && (
        <div className="card">
          <h2>طلبات فريقك</h2>
          {me.approvals.map((l) => (
            <div className="card" key={l.id}>
              <b>{l.name}</b> — {l.type} {l.days} يوم ({l.from}{l.to !== l.from && ` لـ ${l.to}`})
              {l.reason && <p>{l.reason}</p>}
              <div className="row">
                {l.hasFile && <button onClick={() => showFile(l)}>📎 المرفق</button>}
                <button className="primary" disabled={busy} onClick={() => decide(l, true)}>موافقة</button>
                <button className="danger" disabled={busy} onClick={() => decide(l, false)}>رفض</button>
              </div>
            </div>
          ))}
          {!me.approvals.length && <p>مفيش طلبات مستنياك</p>}
          <button onClick={() => setView('home')}>رجوع</button>
        </div>
      )}

      {file !== undefined && (
        <div className="overlay" onClick={() => setFile(undefined)}>
          <div className="modal">{file ? <img className="photo" src={file} alt="" /> : <p>المرفق مش موجود</p>}<button onClick={() => setFile(undefined)}>إغلاق</button></div>
        </div>
      )}
    </div>
  );
}
