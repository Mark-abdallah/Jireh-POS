// الهوية: شعار المحل هو اللي بيظهر في كل حتة. علامة البرنامج بتظهر بس قبل ما المحل يحط شعاره (التفعيل وأول تشغيل)
import { useEffect, useState } from 'react';
import { productName } from '../package.json';
import { applyTheme } from './theme';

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

export const Logo = ({ className = '' }) => <Brand className={className} />;

export function Loader({ full = false, text }) {
  return (
    <div className={full ? 'loader full' : 'loader'} data-keep="1">
      <Brand className="loader-brand" />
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
