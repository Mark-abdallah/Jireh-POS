// أنواع التحلية اللي العميل يختار منها، وجرعة كل نوع
import { useState } from 'react';
import { Modal, call, useUi } from './ui';

export default function Sweeteners({ list, onClose, onDone }) {
  const { run, toast } = useUi();
  const [rows, setRows] = useState(list.filter((i) => i.sweetener_dose > 0).map((i) => ({ id: i.id, dose: String(i.sweetener_dose) })));
  const [busy, setBusy] = useState(false);
  const info = (id) => list.find((i) => i.id === id);
  return (
    <Modal title="أنواع التحلية" onClose={onClose}>
      <p className="muted-line">أي منتج في وصفته نوع من دول، العميل يقدر يبدله بنوع تاني. الجرعات بتقول كام من كل نوع بيدّي نفس الحلاوة.</p>
      <table>
        <thead><tr><th>النوع</th><th>الجرعة</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}><td>{info(r.id).name}</td>
              <td><span className="dose"><input type="number" min="0" step="any" aria-label="الجرعة" value={r.dose} onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, dose: e.target.value } : x)))} /> <small>{info(r.id).unit}</small></span></td>
              <td><button type="button" className="danger" onClick={() => setRows(rows.filter((x) => x.id !== r.id))}>شيل</button></td></tr>
          ))}
        </tbody>
      </table>
      <label className="field"><span>ضيف نوع تحلية</span>
        <select value="" onChange={(e) => e.target.value && setRows([...rows, { id: Number(e.target.value), dose: '' }])}>
          <option value="">— اختار خامة —</option>
          {list.filter((i) => !rows.some((r) => r.id === i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
      </label>
      <button className="primary" disabled={busy || rows.some((r) => !(Number(r.dose) > 0))} onClick={() => run(async () => {
        setBusy(true);
        try { await call('saveSweeteners', { rows }); toast('اتحفظ'); onDone(); } finally { setBusy(false); }
      })}>حفظ</button>
    </Modal>
  );
}
