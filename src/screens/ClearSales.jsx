// مسح عمليات البيع: للأدمن بس. يشوف هيتمسح إيه، ويكتب كلمة التأكيد، وبتتاخد نسخة قبلها
import { useState } from 'react';
import { simple } from '../i18n';
import { Field, Modal, call, fmt, useUi } from '../ui';

const WORD = 'امسح';

export default function ClearSales() {
  const { run, toast } = useUi();
  const [info, setInfo] = useState(null);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const clear = () => run(async () => {
    setBusy(true);
    try {
      const r = await call('clearSales', { word: simple(word).trim() });
      setInfo(null);
      toast(`اتمسح ${r.orders} أوردر. النسخة اللي قبل المسح محفوظة باسم ${r.backup}`);
    } finally { setBusy(false); }
  });
  return (
    <>
      <h3>مسح عمليات البيع</h3>
      <p>بيمسح كل الأوردرات بخصوماتها وضيافتها والمرتجع منها، ويرجّع خاماتها للمخزن. للأدمن بس.</p>
      <button type="button" className="danger" onClick={() => run(async () => { setWord(''); setInfo(await call('salesToClear')); })}>مسح عمليات البيع…</button>
      {info && (
        <Modal title="مسح عمليات البيع" onClose={() => setInfo(null)}>
          {!info.orders ? <p>مفيش عمليات بيع تتمسح</p> : (
            <>
              <table><tbody>
                <tr><td>كل الأوردرات</td><td><b>{info.orders}</b></td></tr>
                <tr><td>الفترة</td><td>{`${String(info.from).slice(0, 10)} — ${String(info.to).slice(0, 10)}`}</td></tr>
                <tr><td>المدفوع منها</td><td>{info.paid}</td></tr>
                <tr><td>الملغي والمرتجع</td><td>{info.cancelled}</td></tr>
                <tr><td>إجمالي البيع</td><td>{fmt(info.total)} ج</td></tr>
                <tr><td>الخصومات</td><td>{fmt(info.discount)} ج</td></tr>
                <tr><td>الباقي على العملاء (آجل)</td><td>{fmt(info.owed)} ج</td></tr>
                <tr><td>تقييمات العملاء</td><td>{info.reviews}</td></tr>
              </tbody></table>
              {info.open > 0 && <p className="warn-line">{`في ${info.open} أوردر لسه مفتوح أو معلق، وهيتمسح هو كمان`}</p>}
              <p>كل ده هيتمسح، والخامات ترجع للمخزن، وأرقام الأوردرات تبدأ من 1. المنيو والوصفات والمشتريات والمصروفات والمرتبات والحضور والهالك والجرد والحجوزات وسجل العمليات هيفضلوا زي ما هم.</p>
              <p className="warn-line">وقّف البيع على كل الأجهزة الأول. قبل المسح بتتحفظ نسخة، وتقدر ترجع فيها من «استرجاع نسخة احتياطية».</p>
              <Field label={`اكتب كلمة ${WORD} للتأكيد`} value={word} onChange={(e) => setWord(e.target.value)} />
              <div className="row"><button type="button" className="danger" disabled={busy || simple(word).trim() !== WORD} onClick={clear}>امسح عمليات البيع</button><button type="button" onClick={() => setInfo(null)}>رجوع</button></div>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
