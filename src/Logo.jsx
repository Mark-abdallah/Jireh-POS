import { useEffect, useState } from 'react';
// لوجو Jireh مرسوم SVG علشان يتحرك في شاشة التحميل
const RAYS = [-150, -120, -90, -60, -30];
const LEAVES = [[0, 150], [1, 138], [0, 126], [1, 114], [0, 102], [1, 90]];

export function Logo({ animate = false, tagline = true, className = '' }) {
  const cx = 128;
  const cy = 118;
  return (
    <svg className={`logo${animate ? ' animate' : ''} ${className}`} viewBox="20 30 260 170" role="img" aria-label="Jireh" data-keep="1">
      <g className="rays" stroke="#97432a" strokeWidth="3.2" strokeLinecap="round">
        {RAYS.map((a, i) => {
          const r = (a * Math.PI) / 180;
          return <line key={a} style={{ '--i': i }} x1={cx + Math.cos(r) * 52} y1={cy + Math.sin(r) * 52} x2={cx + Math.cos(r) * 80} y2={cy + Math.sin(r) * 80} />;
        })}
      </g>
      <path className="arc" d={`M${cx - 44},${cy} A44,44 0 0 1 ${cx + 44},${cy}`} fill="none" stroke="#97432a" strokeWidth="3.5" strokeLinecap="round" />
      <g className="sprig" stroke="#5d6b3a" fill="#5d6b3a">
        <path d="M62 172 C60 140 58 112 62 84" fill="none" strokeWidth="2.4" strokeLinecap="round" />
        {LEAVES.map(([side, y], i) => (
          <ellipse key={y} style={{ '--i': i }} cx={side ? 70 : 53} cy={y} rx="8" ry="3.4" transform={`rotate(${side ? -35 : 35} ${side ? 70 : 53} ${y})`} stroke="none" />
        ))}
      </g>
      <text className="word" x="160" y="168" textAnchor="middle" fill="#97432a" fontFamily="Didot, 'Bodoni MT', Georgia, serif" fontSize="66" fontWeight="500">Jireh</text>
      {tagline && <text className="tag" x="160" y="192" textAnchor="middle" fill="#3a2a1f" fontFamily="'Segoe UI', sans-serif" fontSize="10.5" letterSpacing="3.2">PURE . FRESH . HONEST</text>}
    </svg>
  );
}

export function Loader({ full = false, text }) {
  return (
    <div className={full ? 'loader full' : 'loader'} data-keep="1">
      <Logo animate tagline={full} />
      <div className="loader-bar"><i /></div>
      {text && <p>{text}</p>}
    </div>
  );
}

// شعار المحل لو اترفع، وإلا اسمه، وإلا شعار البرنامج
export function Brand({ brand, className = '' }) {
  if (brand?.logo) return <img className={`brand-logo ${className}`} src={brand.logo} alt={brand.name} data-keep="1" />;
  if (brand?.name) return <span className={`brand-name ${className}`} data-keep="1">{brand.name}</span>;
  return <Logo tagline={false} className={className} />;
}

// صفحات الموبايل بتجيب شعار المحل من السيرفر
export function useBrand(ask) {
  const [brand, setBrand] = useState(null);
  useEffect(() => { ask('brand').then(setBrand, () => {}); }, []);
  return brand;
}
