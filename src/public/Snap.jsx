// الموبايل بيصوّر الريسيت (إنستاباي / فودافون كاش / فاتورة) ويبعته لجهاز الكاشير على الكود اللي اتفتح
import { useState } from 'react';
import { ask } from './api';
import { shrinkImage } from '../ui';

export default function Snap({ token }) {
  const [photo, setPhoto] = useState('');
  const [state, setState] = useState(''); // '' | busy | sent
  const [message, setMessage] = useState('');
  const pick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMessage('');
    try { setPhoto(await shrinkImage(file, 1100)); } catch { setMessage('الصورة مش صالحة — صوّرها تاني'); }
  };
  const send = async () => {
    setState('busy');
    try { await ask('uploadSlot', { token, photo }); setState('sent'); } catch (e) { setMessage(e.message); setState(''); }
  };
  return (
    <div className="public snap">
      <h1>صورة الريسيت</h1>
      {state === 'sent' ? <p className="ok">✔ الصورة اتبعتت لجهاز الكاشير — تقدر تقفل الصفحة</p> : (
        <>
          <label className="big-camera">📷 صوّر الريسيت
            <input type="file" accept="image/*" capture="environment" onChange={pick} hidden />
          </label>
          <label className="big-camera second">🖼️ اختار من صور الموبايل
            <input type="file" accept="image/*" onChange={pick} hidden />
          </label>
          {photo && <img className="proof-full" src={photo} alt="" />}
          {photo && <button className="primary big" disabled={state === 'busy'} onClick={send}>{state === 'busy' ? 'بيتبعت…' : 'ابعت الصورة'}</button>}
        </>
      )}
      {message && <p className="warn">{message}</p>}
    </div>
  );
}
