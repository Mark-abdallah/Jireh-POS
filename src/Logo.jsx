import { VIEW, art } from './logo-art';

export function Logo({ animate = false, tagline = true, className = '' }) {
  return (
    <svg className={`logo${animate ? ' animate' : ''} ${className}`} viewBox={VIEW} role="img" aria-label="Jireh" data-keep="1"
      dangerouslySetInnerHTML={{ __html: art(tagline) }} />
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
