// المكونات اللي الزبون يشوفها في المنيو: يظهر إيه وبأي اسم
import { useEffect, useState } from 'react';
import { Modal, call, matches, useUi } from './ui';

export default function GuestParts({ onClose }) {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { run(async () => setData(await call('guestParts'))); }, []);
  if (!data) return null;
  const change = (id, next) => setData({ ...data, rows: data.rows.map((r) => (r.id === id ? { ...r, ...next, dirty: true } : r)) });
  return (
    <Modal title="المكونات في منيو الزبون" wide onClose={onClose}>
      <label className="check"><input type="checkbox" checked={data.on} onChange={(e) => setData({ ...data, on: e.target.checked })} /> اعرض مكونات كل صنف للزبون</label>
      <p className="muted-line">بتيجي من الوصفات، بالأسماء بس من غير كميات. شيل العلامة من أي مكوّن مش عايزه يظهر، أو اكتب له اسم تاني للزبون.</p>
      {data.on && (
        <>
          <input type="search" placeholder="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="parts-table">
            <table>
              <thead><tr><th>يظهر</th><th>الخامة</th><th>الاسم للزبون</th><th>الاسم بالإنجليزي</th></tr></thead>
              <tbody>
                {data.rows.filter((r) => matches(`${r.name} ${r.guestName} ${r.autoEn}`, search)).map((r) => (
                  <tr key={r.id}>
                    <td><input type="checkbox" aria-label="يظهر" checked={r.show} onChange={(e) => change(r.id, { show: e.target.checked })} /></td>
                    <td>{r.name}</td>
                    <td><input value={r.guestName} placeholder={r.name} disabled={!r.show} onChange={(e) => change(r.id, { guestName: e.target.value })} /></td>
                    <td><input dir="ltr" value={r.guestNameEn} placeholder={r.autoEn} disabled={!r.show} onChange={(e) => change(r.id, { guestNameEn: e.target.value })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <button className="primary" disabled={busy} onClick={() => run(async () => {
        setBusy(true);
        try { await call('saveGuestParts', { on: data.on, rows: data.rows.filter((r) => r.dirty) }); toast('اتحفظ'); onClose(); } finally { setBusy(false); }
      })}>حفظ</button>
    </Modal>
  );
}
