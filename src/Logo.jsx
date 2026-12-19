// الهوية: شعار المحل هو اللي بيظهر في كل حتة. علامة البرنامج بتظهر بس قبل ما المحل يحط شعاره (التفعيل وأول تشغيل)
import { useEffect, useState } from 'react';
import { productName } from '../package.json';
import { applyTheme } from './theme';
import { traceLogo } from './trace';

// آخر شعار وألوان اتعرفوا، محفوظين على الجهاز علشان الشاشة الافتتاحية تظهر بيهم على طول
let current = (() => { try { return JSON.parse(localStorage.getItem('brand')) || null; } catch { return null; } })();
if (current) applyTheme(current.theme);

export function setBrand(brand) {
  current = brand;
  applyTheme(brand?.theme);
  try { localStorage.setItem('brand', JSON.stringify(brand)); } catch { /* الشعار كبير على التخزين: هيظهر بعد التحميل */ }
}

export function ProductMark({ className = '' }) {
  return (
    <div className={`product-mark ${className}`} data-keep="1">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 9h12v5a6 6 0 0 1-12 0zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M11 3v3M14 3v3" />
      </svg>
      <span>{productName}</span>
    </div>
  );
}

// شعار المحل لو اترفع، وإلا اسمه، وإلا علامة البرنامج
export function Brand({ brand = current, className = '' }) {
  if (brand?.logo) return <img className={`brand-logo ${className}`} src={brand.logo} alt={brand.name} data-keep="1" />;
  if (brand?.name) return <span className={`brand-name ${className}`} data-keep="1">{brand.name}</span>;
  return <ProductMark className={className} />;
}

export const hasLogo = () => !!current?.logo;

// الشعار بيترسم خطوط قدامك، وبعدين الصورة نفسها بتظهر فوقهم. لو الصورة مش مناسبة للرسم: بتظهر وتكبر بس
export function AnimatedLogo({ brand = current, className = '' }) {
  const [shape, setShape] = useState(undefined);
  useEffect(() => {
    let live = true;
    setShape(undefined);
    traceLogo(brand?.logo).then((s) => { if (live) setShape(s); });
    return () => { live = false; };
  }, [brand?.logo]);
  if (!brand?.logo) return <Brand brand={brand} className={className} />;
  if (shape === undefined) return <div className={`logo-anim ${className}`} />;
  if (!shape) return <Brand brand={brand} className={className} />;
  const step = Math.min(0.9 / shape.paths.length, 0.08);
  return (
    <div className={`logo-anim ${className}`} data-keep="1" style={{ aspectRatio: `${shape.w} / ${shape.h}` }}>
      <svg viewBox={`0 0 ${shape.w} ${shape.h}`} aria-hidden="true">
        {shape.paths.map((p, i) => <path key={i} d={p.d} stroke={p.color} pathLength="1" style={{ animationDelay: `${(i * step).toFixed(2)}s` }} />)}
      </svg>
      <img src={brand.logo} alt={brand.name} />
    </div>
  );
}

export const Logo = ({ className = '' }) => <Brand className={className} />;

export function Loader({ full = false, text }) {
  return (
    <div className={full ? 'loader full' : 'loader'} data-keep="1">
      {full ? <AnimatedLogo className="loader-brand" /> : <Brand className="loader-brand" />}
      <div className="loader-bar"><i /></div>
      {text && <p>{text}</p>}
    </div>
  );
}

// صفحات الموبايل بتجيب شعار المحل وألوانه من السيرفر
export function useBrand(ask) {
  const [brand, setState] = useState(current);
  useEffect(() => { ask('brand').then((b) => { setBrand(b); setState(b); }, () => {}); }, []);
  return brand;
}
