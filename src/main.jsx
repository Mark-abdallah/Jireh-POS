import { createRoot } from 'react-dom/client';
import './transport';
import App from './App';
import { startI18n } from './i18n';
import Guest from './public/Guest';
import Attendance from './public/Attendance';
import Snap from './public/Snap';
import './styles.css';

// موبايل الزبون والموظف بيفتحوا نفس الصفحة بباراميتر مختلف
const query = new URLSearchParams(location.search);
const screen = query.has('t') ? <Guest table={Number(query.get('t'))} tableKey={query.get('k') || ''} />
  : query.get('page') === 'attendance' ? <Attendance />
  : query.get('page') === 'snap' ? <Snap token={query.get('s') || ''} /> : <App />;

createRoot(document.getElementById('root')).render(screen);
startI18n({ floating: !!(query.has('t') || query.get('page')) });
