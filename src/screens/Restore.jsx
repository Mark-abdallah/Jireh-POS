// استرجاع نسخة احتياطية: يختار النسخة، يشوف فيها إيه قدام الموجود، وبعدين يأكد
import { useEffect, useState } from 'react';
import { Modal, PasswordInput, call, useUi } from '../ui';

const day = (v) => (v ? String(v).slice(0, 16).replace('T', ' ') : '—');
const stampOf = (ms) => { const d = new Date(ms); const two = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
const ROWS = [['آخر أوردر', (s) => day(s.lastOrder)], ['آخر عملية متسجلة', (s) => day(s.lastWork)], ['عدد الأوردرات المدفوعة', (s) => s.orders], ['المنتجات', (s) => s.products], ['الموظفين', (s) => s.employees], ['الحسابات', (s) => s.users.join('، ')]];

export default function Restore() {
  const { run } = useUi();
  const [list, setList] = useState([]);
  const [all, setAll] = useState(false);
  const [ask, setAsk] = useState(null); // ملف مشفر مستني كلمة السر
  const [pass, setPass] = useState('');
  const [found, setFound] = useState(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { run(async () => setList(await call('backups'))); }, []);
  const work = (fn) => run(async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } });
  const check = (args) => work(async () => {
    const r = await call('checkBackup', args);
    if (!r) return;
    if (r.locked) { setPass(''); setAsk(r.name); return; }
    setAsk(null); setSure(false); setFound(r);
  });
  const close = () => { setFound(null); call('dropBackup').catch(() => {}); };
  if (!list) return <><h3>استرجاع نسخة احتياطية</h3><p>استرجاع النسخ لصاحب البيزنس أو المبرمج بس</p></>;
  return (
    <>
      <h3>استرجاع نسخة احتياطية</h3>
      <p>بترجّع البرنامج كله زي ما كان وقت النسخة. قبل الاسترجاع بتتحفظ نسخة من الموجود دلوقتي، فتقدر ترجع فيها. الصور المحفوظة على الجهاز بتفضل زي ما هي.</p>
      {list.length > 0 && (
        <table>
          <thead><tr><th>وقت النسخة</th><th>النوع</th><th /></tr></thead>
          <tbody>
            {(all ? list : list.slice(0, 7)).map((b) => <tr key={b.name}><td>{stampOf(b.at)}</td><td>{b.kind}</td><td><button type="button" disabled={busy} onClick={() => check({ name: b.name })}>استرجاع…</button></td></tr>)}
          </tbody>
        </table>
      )}
      <div className="row">
        {!all && list.length > 7 && <button type="button" onClick={() => setAll(true)}>{`كل النسخ (${list.length})`}</button>}
        <button type="button" disabled={busy} onClick={() => check({ pick: true })}>اختار ملف من فلاشة أو Google Drive…</button>
      </div>
      {ask && (
        <Modal title="نسخة مشفرة" onClose={() => setAsk(null)}>
          <form onSubmit={(e) => { e.preventDefault(); check({ again: true, pass }); }}>
            <p>{ask}</p>
            <PasswordInput label="كلمة سر النسخة" value={pass} onChange={(e) => setPass(e.target.value)} />
            <button className="primary" disabled={!pass || busy}>افتح النسخة</button>
          </form>
        </Modal>
      )}
      {found && (
        <Modal title="استرجاع نسخة احتياطية" onClose={close}>
          <table>
            <thead><tr><th /><th>دلوقتي</th><th>النسخة</th></tr></thead>
            <tbody>{ROWS.map(([label, get]) => <tr key={label}><td>{label}</td><td>{get(found.now)}</td><td><b>{get(found.backup)}</b></td></tr>)}</tbody>
          </table>
          <p className="warn-line">أي حاجة اتسجلت بعد وقت النسخة هتختفي من البرنامج، والباسوردات هترجع زي ما كانت يومها. وقّف البيع على كل الأجهزة الأول.</p>
          <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> فاهم، ورجّع النسخة دي مكان الموجود</label>
          <div className="row"><button type="button" className="danger" disabled={!sure || busy} onClick={() => work(() => call('restoreBackup'))}>استرجع النسخة</button><button type="button" onClick={close}>رجوع</button></div>
        </Modal>
      )}
    </>
  );
}
