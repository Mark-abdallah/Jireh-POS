import { fmt } from './ui';

// أعمدة أفقية لسلسلة واحدة، القيمة مكتوبة جنب كل عمود
export function BarList({ title, rows }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <div className="card">
      <h2>{title}</h2>
      {rows.map((r) => (
        <div className="bar-row" key={r.label} title={`${r.label}: ${fmt(r.value)}`}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track"><span className={`bar-fill${r.value < 0 ? ' neg' : ''}`} style={{ width: `${(Math.abs(r.value) / max) * 100}%` }} /></span>
          <b dir="ltr">{fmt(r.value)}</b>
        </div>
      ))}
      {!rows.length && <p>لسه مفيش بيانات</p>}
    </div>
  );
}

// أعمدة رأسية (سلسلة أو أكتر) على محور واحد، والقيم السالبة تحت الصفر
export function Columns({ title, labels, series }) {
  const values = series.flatMap((s) => s.values);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const zero = (-min / span) * 100;
  return (
    <div className="card chart-wide">
      <h2>{title}</h2>
      {series.length > 1 && (
        <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
      )}
      {!labels.length ? <p>لسه مفيش بيانات</p> : (
        <>
          <small>أعلى: {fmt(max)}{min < 0 && ` · أقل: ${fmt(min)}`}</small>
          <div className="cols" dir="ltr">
            {labels.map((label, i) => (
              <div className="col" key={label}>
                <div className="plot">
                  <div className="zero" style={{ bottom: `${zero}%` }} />
                  {series.map((s) => {
                    const v = s.values[i];
                    const height = (Math.abs(v) / span) * 100;
                    return (
                      <div className="slot" key={s.name} title={`${label} — ${s.name}: ${fmt(v)}`}>
                        <div className={v < 0 ? 'mark down' : 'mark'} style={{ background: s.color, height: `${height}%`, bottom: `${v < 0 ? zero - height : zero}%` }} />
                      </div>
                    );
                  })}
                </div>
                <small>{label}</small>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
