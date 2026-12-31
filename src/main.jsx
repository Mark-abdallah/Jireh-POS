import { Component } from 'react';
import { createRoot } from 'react-dom/client';
import './transport';
import App from './App';
import { startI18n } from './i18n';
import Guest from './public/Guest';
import Attendance from './public/Attendance';
import Snap from './public/Snap';
import Activate from './Activate';
import { arabicError, arabicValidation, numbersOnly } from './ui';
import './styles.css';

// لو شاشة وقعت: رسالة عربي وزرار يفتحها تاني بدل صفحة بيضا
class Guard extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error }; }

  render() {
    if (!this.state.error) return this.props.children;
    return <div className="crash" dir="rtl"><h2>الشاشة دي وقفت</h2><p>{arabicError(this.state.error)}</p><p>اللي اتسجل قبل كده محفوظ.</p><button className="primary big" onClick={() => location.reload()}>افتح البرنامج تاني</button></div>;
  }
}
arabicValidation();
numbersOnly();

// موبايل الزبون والموظف بيفتحوا نفس الصفحة بباراميتر مختلف
const query = new URLSearchParams(location.search);
const screen = query.has('activate') ? <Activate />
  : query.has('t') ? <Guest table={Number(query.get('t'))} tableKey={query.get('k') || ''} />
  : query.get('page') === 'attendance' ? <Attendance />
  : query.get('page') === 'snap' ? <Snap token={query.get('s') || ''} /> : <App />;

createRoot(document.getElementById('root')).render(<Guard>{screen}</Guard>);
startI18n({ floating: !!(query.has('t') || query.get('page')) });
