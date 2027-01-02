// شاشة التفعيل: بتظهر لو البرنامج مش متفعّل على الجهاز ده (تسطيب جديد، أو اتنقل لجهاز تاني، أو الترخيص خلص)
import { useEffect, useState } from 'react';
import { Logo } from './Logo';
import { lang, toggleLang } from './i18n';
import { arabicError } from './ui';

export default function Activate() {
  const [status, setStatus] = useState(null);
  const [key, setKey] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [request, setRequest] = useState('none'); // none | waiting | rejected | approved
  const opening = { text: '✔ البرنامج اتفعّل — هيفتح دلوقتي' };
  useEffect(() => { window.pos.call('licenseStatus').then(setStatus, (e) => setMessage({ text: arabicError(e), error: true })); }, []);

  // طلب اتبعت قبل ما البرنامج يتقفل: بنكمل عليه. من غير نت الكود اليدوي لسه شغال
  useEffect(() => { window.pos.call('askPhone').then((r) => { setRequest(r.state); if (r.state === 'approved') setMessage(opening); }, () => {}); }, []);
  // مستني الموافقة: بيسأل لوحده، وبيهدى بعد 10 دقايق
  useEffect(() => {
    if (request !== 'waiting') return undefined;
    const started = Date.now();
    let timer;
    let stopped = false;
    const look = async () => {
      try {
        const r = await window.pos.call('askPhone');
        if (stopped) return;
        if (r.state !== 'waiting') { setRequest(r.state); setMessage(r.state === 'approved' ? opening : null); return; }
        setMessage(null);
      } catch (error) { if (stopped) return; setMessage({ text: arabicError(error), error: true }); }
      timer = setTimeout(look, Date.now() - started < 600000 ? 4000 : 15000);
    };
    timer = setTimeout(look, 4000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [request]);
  const ask = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const { state } = await window.pos.call('askPhone', { name });
      setRequest(state);
      if (state === 'approved') setMessage(opening);
      if (state === 'rejected') setMessage({ text: 'الطلب لسه مرفوض — استنى 5 دقايق وابعت تاني', error: true });
    } catch (error) { setMessage({ text: arabicError(error), error: true }); }
    setBusy(false);
  };

  const copy = async () => {
    await navigator.clipboard.writeText(status.machineCode);
    setMessage({ text: 'اتنسخ كود الجهاز — ابعته لصاحب البرنامج' });
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await window.pos.call('activate', { key });
      setRequest('approved');
      setMessage(opening);
    } catch (error) {
      setMessage({ text: arabicError(error), error: true });
      setBusy(false);
    }
  };

  return (
    <form className="login activate" onSubmit={submit}>
      <Logo animate />
      <h2>تفعيل البرنامج</h2>
      {status && status.reason !== 'البرنامج محتاج تفعيل' && <p className="warn">{status.reason}</p>}
      {(request === 'none' || request === 'rejected') && (
        <>
          {request === 'rejected' && <p className="warn">صاحب البرنامج رفض الطلب</p>}
          <label className="field"><span>اسم الكافيه أو الجهاز</span>
            <input maxLength="60" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (name.trim() && !busy) ask(); } }} />
          </label>
          <button type="button" className="primary big" disabled={busy || !name.trim() || !status} onClick={ask}>ابعت طلب التفعيل</button>
        </>
      )}
      {request === 'waiting' && <p className="ok">الطلب وصل لصاحب البرنامج — أول ما يوافق البرنامج هيفتح لوحده</p>}
      <p>لو مفيش نت: ابعت كود الجهاز ده لصاحب البرنامج، وهو هيبعتلك كود التفعيل.</p>
      {status && (
        <div className="machine">
          <b dir="ltr" data-keep="1">{status.machineCode}</b>
          <button type="button" onClick={copy}>نسخ</button>
        </div>
      )}
      <label className="field"><span>كود التفعيل</span>
        <textarea dir="ltr" rows="4" value={key} onChange={(e) => setKey(e.target.value)} placeholder="الصق كود التفعيل هنا" />
      </label>
      <button disabled={busy || request === 'approved' || !key.trim()}>تفعيل</button>
      {message && <p className={message.error ? 'warn' : 'ok'}>{message.text}</p>}
      <button type="button" className="ghost" data-keep="1" onClick={toggleLang}>{lang === 'en' ? 'عربي' : 'English'}</button>
    </form>
  );
}
