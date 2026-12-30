// معاينة الطباعة جوه البرنامج: مفيش نافذة تانية تقفل الشاشة، والسكرول وEsc زي أي شاشة
import { useEffect, useRef, useState } from 'react';
import { Modal, arabicError } from './ui';

const LAST = 'preview-printer';
const mm = (n) => Math.round((n * 96) / 25.4);

function Sheet({ job, onClose, toast }) {
  const [height, setHeight] = useState(500);
  const [printers, setPrinters] = useState(null);
  const [printer, setPrinter] = useState(job.printer || '');
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    window.pos.preview('printers').then((r) => {
      if (!alive.current) return;
      setPrinters(r.names);
      // الطابعة المتحددة في الإعدادات، وبعدها آخر واحدة اختارها، وبعدها طابعة ويندوز الأساسية
      setPrinter((now) => [now, localStorage.getItem(LAST), r.main].find((x) => x && r.names.includes(x)) || '');
    }).catch(() => alive.current && setPrinters([]));
    return () => { alive.current = false; };
  }, []);
  const print = async () => {
    setBusy(true);
    try {
      await window.pos.preview('print', { id: job.id, printer });
      if (!job.printer) localStorage.setItem(LAST, printer);
      onClose(true);
    } catch (e) {
      toast(arabicError(e), true);
      if (alive.current) setBusy(false);
    }
  };
  const width = job.wide ? mm(job.landscape ? 281 : 194) : mm(80);
  return (
    <Modal title="معاينة الطباعة" onClose={() => onClose()} wide={job.wide ? 'sheet' : ''}>
      <div className="print-bar">
        <label className="field"><span>الطابعة</span>
          <select value={printer} disabled={!printers} onChange={(e) => setPrinter(e.target.value)}>
            <option value="">{printers ? '— اختار الطابعة —' : 'بيدور على الطابعات…'}</option>
            {(printers || []).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <button type="button" className="primary" disabled={busy || !printer} onClick={print}>{busy ? 'بيطبع…' : '🖨️ طباعة'}</button>
        <button type="button" onClick={() => onClose()}>إغلاق</button>
      </div>
      <div className="print-paper">
        {/* sandbox: الورقة للعرض بس، ومفيهاش كود يشتغل */}
        <iframe title="paper" sandbox="allow-same-origin" srcDoc={job.html} style={{ width, height }}
          onLoad={(e) => setHeight(e.target.contentDocument.documentElement.scrollHeight + 4)} />
      </div>
    </Modal>
  );
}

export default function PrintPreview({ toast }) {
  const [jobs, setJobs] = useState([]);
  useEffect(() => window.pos.onPreview?.((job) => setJobs((all) => [...all, job])), []);
  const close = (job, printed) => {
    if (!printed) window.pos.preview('close', { id: job.id }).catch(() => {});
    setJobs((all) => all.filter((j) => j.id !== job.id));
  };
  const open = jobs.find((j) => !j.quiet);
  const quiet = jobs.filter((j) => j.quiet);
  return (
    <>
      {/* تيكت طلب الموبايل من غير طابعة متحددة: سطر صغير، ميقطعش شغل الكاشير */}
      {!open && quiet.length > 0 && (
        <div className="print-waiting">
          {quiet.map((j) => (
            <div key={j.id}><span>🖨️ {j.title}</span>
              <button className="primary" onClick={() => setJobs((all) => all.map((x) => (x.id === j.id ? { ...x, quiet: false } : x)))}>طباعة</button>
              <button onClick={() => close(j)}>إغلاق</button></div>
          ))}
        </div>
      )}
      {open && <Sheet key={open.id} job={open} toast={toast} onClose={(printed) => close(open, printed)} />}
    </>
  );
}
