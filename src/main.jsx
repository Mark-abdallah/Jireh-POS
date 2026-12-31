import { Component, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { isFar } from './transport';
import { startI18n } from './i18n';
import { opened } from './hello';
import { arabicError, arabicValidation, numbersOnly } from './ui';
import './styles.css';

function Crash({ error }) {
  useEffect(() => { opened(); }, []);
  return <div className="crash" dir="rtl"><h2>الشاشة دي وقفت</h2><p>{arabicError(error)}</p><p>اللي اتسجل قبل كده محفوظ.</p><button className="primary big" onClick={() => location.reload()}>افتح البرنامج تاني</button></div>;
}
// لو شاشة وقعت: رسالة عربي وزرار يفتحها تاني بدل صفحة بيضا
class Guard extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error }; }

  render() { return this.state.error ? <Crash error={this.state.error} /> : this.props.children; }
}
arabicValidation();
numbersOnly();

// كل صفحة بتنزل لوحدها: موبايل الزبون والموظف مبيحملوش البرنامج كله
const query = new URLSearchParams(location.search);
const kind = isFar ? 'app' : query.has('activate') ? 'activate' : query.has('t') ? 'guest' : query.get('page') || 'app';
const PAGES = {
  activate: () => import('./Activate'),
  guest: () => import('./public/Guest'),
  attendance: () => import('./public/Attendance'),
  snap: () => import('./public/Snap'),
  app: () => import('./App'),
};
const props = kind === 'guest' ? { table: Number(query.get('t')), tableKey: query.get('k') || '' } : kind === 'snap' ? { token: query.get('s') || '' } : {};
const root = createRoot(document.getElementById('root'));
const words = startI18n({ floating: !!(query.has('t') || query.get('page')) });
(PAGES[kind] || PAGES.app)().then(async ({ default: Screen }) => {
  await words;
  root.render(<Guard><Screen {...props} /></Guard>);
  if (['activate', 'attendance', 'snap'].includes(kind)) opened();
}).catch((error) => root.render(<Crash error={error} />));
