// شاشة التفعيل: بتظهر لو البرنامج مش متفعّل على الجهاز ده (تسطيب جديد أو اتنقل لجهاز تاني)
import { useEffect, useState } from 'react';
import { Logo } from './Logo';

export default function Activate() {
  const [status, setStatus] = useState(null);
  const [key, setKey] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { window.pos.call('licenseStatus').then(setStatus, (e) => setMessage({ text: e.message, error: true })); }, []);

  const copy = async () => {
    await navigator.clipboard.writeText(status.machineCode);
    setMessage({ text: 'اتنسخ كود الجهاز — ابعته لصاحب البرنامج' });
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await window.pos.call('activate', { key });
      setMessage({ text: '✔ البرنامج اتفعّل — هيفتح تاني دلوقتي' });
    } catch (error) {
      setMessage({ text: error.message, error: true });
      setBusy(false);
    }
  };

  return (
    <form className="login activate" onSubmit={submit}>
      <Logo animate />
      <h2>تفعيل البرنامج</h2>
      {status && <p className={status.expired ? 'warn' : ''}>{status.reason}</p>}
      <p>البرنامج بيشتغل على جهاز واحد بس. ابعت كود الجهاز ده لصاحب البرنامج، وهو هيبعتلك كود التفعيل.</p>
      {status && (
        <div className="machine">
          <b dir="ltr" data-keep="1">{status.machineCode}</b>
          <button type="button" onClick={copy}>نسخ</button>
        </div>
      )}
      <label className="field"><span>كود التفعيل</span>
        <textarea dir="ltr" rows="4" value={key} onChange={(e) => setKey(e.target.value)} placeholder="الصق كود التفعيل هنا" />
      </label>
      <button className="primary big" disabled={busy || !key.trim()}>تفعيل</button>
      {message && <p className={message.error ? 'warn' : 'ok'}>{message.text}</p>}
    </form>
  );
}
