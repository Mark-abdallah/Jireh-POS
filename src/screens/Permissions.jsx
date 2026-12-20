// صاحب البيزنس بيختار لكل دور، أو لكل مستخدم لوحده، يفتح إيه ويعمل إيه
import { Loader } from '../Logo';
import { useEffect, useState } from 'react';
import { call, useUi } from '../ui';

const ROLES = ['accountant', 'hr', 'manager', 'cashier', 'waiter'];

export default function Permissions() {
  const { run, toast } = useUi();
  const [data, setData] = useState(null);
  const [roles, setRoles] = useState({});
  const [custom, setCustom] = useState({});
  const load = () => run(async () => {
    const d = await call('permissions');
    setData(d);
    setRoles(d.roles);
    setCustom(d.custom || {});
  });
  useEffect(() => { load(); }, []);
  if (!data) return <Loader />;

  const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const people = data.users.filter((u) => !['owner', 'programmer'].includes(u.role));
  const save = () => run(async () => { await call('savePermissions', { roles, users: custom }); toast('اتحفظت الصلاحيات — بتتطبق من أول عملية جاية'); load(); });

  return (
    <div className="page">
      <div className="card">
        <h2>صلاحيات كل دور</h2>
        <p><small>علّم على اللي الدور ده يفتحه ويعمله. صاحب البيزنس مفتوح له كل حاجة دايماً.</small></p>
        <table className="data perms">
          <thead><tr><th>الصلاحيات</th>{ROLES.map((r) => <th key={r}>{data.roles_labels[r]}</th>)}</tr></thead>
          <tbody>
            {data.features.map((f) => (
              <tr key={f.id}>
                <td>{f.label}</td>
                {ROLES.map((r) => (
                  <td key={r}><input type="checkbox" checked={(roles[r] || []).includes(f.id)} onChange={() => setRoles({ ...roles, [r]: toggle(roles[r] || [], f.id) })} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>صلاحيات خاصة لشخص معين</h2>
        <p><small>لو عايز حد بالذات يختلف عن باقي دوره، فعّل "خاص" واختار له. من غير كده بياخد صلاحيات دوره.</small></p>
        <table className="data perms">
          <thead><tr><th>الصلاحيات</th>{people.map((u) => (
            <th key={u.name}>
              {u.name}<br /><small>{data.roles_labels[u.role]}</small><br />
              <label className="check inline"><input type="checkbox" checked={!!custom[u.name]}
                onChange={(e) => setCustom({ ...custom, [u.name]: e.target.checked ? [...(roles[u.role] || [])] : undefined })} /> خاص</label>
            </th>
          ))}</tr></thead>
          <tbody>
            {data.features.map((f) => (
              <tr key={f.id}>
                <td>{f.label}</td>
                {people.map((u) => {
                  const list = custom[u.name] || roles[u.role] || [];
                  return <td key={u.name}><input type="checkbox" disabled={!custom[u.name]} checked={list.includes(f.id)} onChange={() => setCustom({ ...custom, [u.name]: toggle(list, f.id) })} /></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!people.length && <p>مفيش مستخدمين غيرك — ضيفهم من الإعدادات ← المستخدمين</p>}
      </div>
      <button className="primary big" onClick={save}>حفظ الصلاحيات</button>
    </div>
  );
}
