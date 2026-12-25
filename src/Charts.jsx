import { fmt } from './ui';

// أعمدة أفقية لسلسلة واحدة، القيمة مكتوبة جنب كل عمود
// row.best = الأعلى: بلون البراند والباقي أهدى، وrow.note كلام صغير تحت الاسم
export function BarList({ title, rows, note }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  const ranked = rows.some((r) => r.best);
  return (
    <div className="card">
      <h2>{title}</h2>
      {note && <p className="note">{note}</p>}
      {rows.map((r) => (
        <div className="bar-row" key={r.label} title={`${r.label}: ${fmt(r.value)}`}>
          <span className="bar-label">{r.label}{r.note && <small> {r.note}</small>}</span>
          <span className="bar-track"><span className={`bar-fill${r.value < 0 ? ' neg' : ''}${ranked && !r.best ? ' soft' : ''}`} style={{ width: `${(Math.abs(r.value) / max) * 100}%` }} /></span>
          <b dir="ltr">{fmt(r.value)}</b>
        </div>
      ))}
      {!rows.length && <p>لسه مفيش بيانات</p>}
    </div>
  );
}

// أعمدة رأسية (سلسلة أو أكتر) على محور واحد، والقيم السالبة تحت الصفر
// subs: سطر تاني تحت كل عمود، وbest: أماكن الأعمدة الأعلى (الباقي بلون أهدى والأعلى قيمته مكتوبة فوقه)
export function Columns({ title, labels, series, subs, best, note }) {
  const values = series.flatMap((s) => s.values);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const zero = (-min / span) * 100;
  return (
    <div className="card chart-wide">
      <h2>{title}</h2>
      {note && <p className="note">{note}</p>}
      {series.length > 1 && (
        <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
      )}
      {!labels.length ? <p>لسه مفيش بيانات</p> : (
        <>
          <small>أعلى: {fmt(max)}{min < 0 && ` · أقل: ${fmt(min)}`}</small>
          <div className="cols" dir="ltr">
            {labels.map((label, i) => (
              <div className={`col${best?.includes(i) ? ' best' : ''}`} key={label}>
                <div className="plot">
                  <div className="zero" style={{ bottom: `${zero}%` }} />
                  {best?.includes(i) && <b className="peak" style={{ bottom: `${zero + (series[0].values[i] / span) * 100}%` }}>{fmt(series[0].values[i])}</b>}
                  {series.map((s) => {
                    const v = s.values[i];
                    const height = (Math.abs(v) / span) * 100;
                    return (
                      <div className="slot" key={s.name} title={`${label} — ${s.name}: ${fmt(v)}`}>
                        <div className={v < 0 ? 'mark down' : 'mark'} style={{ background: best && !best.includes(i) ? `color-mix(in srgb, ${s.color} 38%, white)` : s.color, height: `${height}%`, bottom: `${v < 0 ? zero - height : zero}%` }} />
                      </div>
                    );
                  })}
                </div>
                <small>{label}</small>{subs && <small className="sub">{subs[i]}</small>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
