// سجل الحضور والانصراف للمدير والمحاسب
import { useEffect, useState } from 'react';
import { Modal, call, today, useUi } from '../ui';

export default function Staff() {
  const { run } = useUi();
  const [month, setMonth] = useState(today().slice(0, 7));
  const [data, setData] = useState(null);
  const [photo, setPhoto] = useState(null);
  const load = () => run(async () => setData(await call('attendance', { month })));
  useEffect(() => { load(); }, [month]);
  const show = (row, which) => run(async () => setPhoto({ title: `${row.name} — ${which === 'out' ? 'انصراف' : 'حضور'}`, src: await call('attendancePhoto', { id: row.id, which }) }));

  return (
    <div className="page">
      <div className="row">
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        <button onClick={load}>تحديث</button>
      </div>
      {data && (
        <>
          <div className="card">
            <h2>ملخص الشهر</h2>
            <table>
              <thead><tr><th>الموظف</th><th>أيام الحضور</th><th>الساعات</th><th>دقايق التأخير</th><th>من غير انصراف</th></tr></thead>
              <tbody>{data.summary.map((s) => <tr key={s.name}><td>{s.name}</td><td>{s.days}</td><td>{s.hours}</td><td>{s.late}</td><td>{s.missingOut}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="card">
            <h2>التسجيلات</h2>
            <table className="data">
              <thead><tr><th>اليوم</th><th>الموظف</th><th>الشفت</th><th>الميعاد</th><th>حضور</th><th>انصراف</th><th>تأخير (دقيقة)</th><th>ساعات</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.day}</td><td>{r.name}</td><td>{r.shift}</td><td dir="ltr">{r.from} - {r.to}</td>
                    <td><button onClick={() => show(r, 'in')}>{r.inAt.slice(11, 16)} 📷</button></td>
                    <td>{r.outAt ? <button onClick={() => show(r, 'out')}>{r.outAt.slice(11, 16)} 📷</button> : '—'}</td>
                    <td className={r.late ? 'warn' : ''}>{r.late}</td><td>{r.hours === null ? '—' : `${Math.floor(r.minutes / 60)}:${String(r.minutes % 60).padStart(2, '0')}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.rows.length && <p>مفيش تسجيلات في الشهر ده</p>}
          </div>
        </>
      )}
      {photo && (
        <Modal title={photo.title} onClose={() => setPhoto(null)}>
          {photo.src ? <img className="photo" src={photo.src} alt={photo.title} /> : <p>الصورة مش موجودة</p>}
        </Modal>
      )}
    </div>
  );
}
