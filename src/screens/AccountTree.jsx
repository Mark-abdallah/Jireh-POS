import { useEffect, useState } from 'react';
import { Modal, call, fmt, useUi } from '../ui';
import { Loader } from '../Logo';

// الشجرة المحاسبية: 4 فروع، كل حساب برصيده في الفترة، والضغط عليه بيفتح قيوده.
// حسابات المصروفات بتتضاف وتتغير أسماءها وتتنقل بين ثابت ومتغير وتتدمج من هنا
export default function AccountTree({ range }) {
  const { run, toast, prompt } = useUi();
  const [tree, setTree] = useState(null);
  const [open, setOpen] = useState({ revenue: true, cost: true, fixed: true, variable: true });
  const [entries, setEntries] = useState(null);
  const [edit, setEdit] = useState(null); // { oldName, name, kind }
  const [merge, setMerge] = useState(null); // { from, into }
  const load = () => run(async () => setTree(await call('accountTree', range)));
  useEffect(() => { setTree(null); load(); }, [range.from, range.to]);
  if (!tree) return <Loader />;
  const expenseNames = tree.branches.filter((b) => b.key === 'fixed' || b.key === 'variable').flatMap((b) => b.accounts.filter((a) => !a.orphan).map((a) => a.name));
  const show = (a) => run(async () => setEntries({ title: a.name, ...(await call('accountEntries', { key: a.key, ...range })) }));
  const save = () => run(async () => { await call('saveAccount', edit); toast(edit.oldName ? 'اتعدل الحساب وكل قيوده' : 'اتضاف الحساب'); setEdit(null); load(); });
  const doMerge = () => run(async () => { const r = await call('mergeAccount', merge); toast(`اتدمج — ${r.moved} قيد اتنقل لـ ${merge.into}`); setMerge(null); load(); });
  const remove = async (a) => { if (await prompt(`تشيل حساب «${a.name}»؟`, false)) run(async () => { await call('deleteAccount', { name: a.name }); toast('اتشال'); load(); }); };
  return (
    <div className="account-tree">
      <div className="card">
        <p className="muted-line">الأرصدة من {range.from} لـ {range.to}، وهي نفس أرقام قائمة الدخل. اضغط على أي حساب تشوف قيوده. حسابات المصروفات تقدر تضيف وتعدّل فيها وتنقلها وتدمجها، وأي تعديل بيمشي على القيود القديمة كمان.</p>
        {tree.branches.map((b) => (
          <div className="branch" key={b.key}>
            <div className="branch-head" onClick={() => setOpen({ ...open, [b.key]: !open[b.key] })}>
              <span>{open[b.key] ? '▾' : '◂'} {b.name}</span>
              <b className={b.sign < 0 && b.total ? 'minus' : ''}>{b.sign < 0 && b.total ? '−' : ''}{fmt(b.total)} ج</b>
            </div>
            {open[b.key] && (
              <div className="leaves">
                {b.accounts.map((a) => (
                  <div className={`leaf${a.balance ? '' : ' empty'}`} key={a.key}>
                    <button className="link" onClick={() => show(a)}>{a.name}</button>
                    {a.locked && <small> (مربوط بالمرتبات والسلف والإيجارات)</small>}
                    {a.orphan && <small className="warn"> (بند قديم — انقله أو ادمجه)</small>}
                    {a.system && <small> · تلقائي</small>}
                    <span className="grow" />
                    {(b.key === 'fixed' || b.key === 'variable') && (
                      <span className="tools">
                        <button onClick={() => setEdit({ oldName: a.name, name: a.name, kind: a.kind === 'ثابت' ? 'ثابت' : 'متغير' })}>تعديل / نقل</button>
                        {!a.locked && !a.orphan && <button onClick={() => setMerge({ from: a.name, into: '' })}>دمج</button>}
                        {!a.locked && !a.orphan && !a.count && <button className="danger" onClick={() => remove(a)}>حذف</button>}
                      </span>
                    )}
                    <b>{fmt(a.balance)} ج</b>
                  </div>
                ))}
                {(b.key === 'fixed' || b.key === 'variable') && <button className="add" onClick={() => setEdit({ oldName: '', name: '', kind: b.key === 'fixed' ? 'ثابت' : 'متغير' })}>+ حساب جديد في {b.name}</button>}
              </div>
            )}
          </div>
        ))}
        <div className="branch-head total"><span>صافي الربح</span><b className={tree.profit < 0 ? 'minus' : ''}>{fmt(tree.profit)} ج</b></div>
        {tree.check !== 0 && <p className="warn-line">في فرق {fmt(tree.check)} ج بين الشجرة وقائمة الدخل</p>}
      </div>
      {entries && (
        <Modal title={`قيود: ${entries.title}`} wide onClose={() => setEntries(null)}>
          {entries.rows.length ? (
            <table>
              <thead><tr>{entries.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>{entries.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{typeof c === 'number' ? fmt(c) : c}</td>)}</tr>)}</tbody>
            </table>
          ) : <p>مفيش قيود في الفترة دي</p>}
        </Modal>
      )}
      {edit && (
        <Modal title={edit.oldName ? `تعديل حساب: ${edit.oldName}` : 'حساب جديد'} onClose={() => setEdit(null)}>
          <label className="field"><span>اسم الحساب</span><input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
          <div className="field"><span>الفرع</span>
            <div className="chips">{['ثابت', 'متغير'].map((k) => <button key={k} className={edit.kind === k ? 'on' : ''} onClick={() => setEdit({ ...edit, kind: k })}>مصروفات {k}ة</button>)}</div>
          </div>
          <button className="primary big" onClick={save}>حفظ</button>
        </Modal>
      )}
      {merge && (
        <Modal title={`دمج «${merge.from}» في حساب تاني`} onClose={() => setMerge(null)}>
          <p>كل قيود «{merge.from}» هتتنقل للحساب اللي هتختاره، و«{merge.from}» هيتشال.</p>
          <label className="field"><span>ادمج في</span>
            <select value={merge.into} onChange={(e) => setMerge({ ...merge, into: e.target.value })}>
              <option value="">اختار</option>
              {expenseNames.filter((n) => n !== merge.from).map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <button className="primary big" disabled={!merge.into} onClick={doMerge}>دمج</button>
        </Modal>
      )}
    </div>
  );
}

// نسخة الطباعة A4
export const treeDoc = (tree) => ({
  title: 'الشجرة المحاسبية',
  kpis: tree.branches.map((b) => [b.name, b.total]).concat([['صافي الربح', tree.profit]]),
  tables: tree.branches.map((b) => ({ title: b.name, headers: ['الحساب', 'الرصيد'], nums: [1], rows: b.accounts.map((a) => [a.name, a.balance]), totals: ['الإجمالي', b.total], half: true })),
});
