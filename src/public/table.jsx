// صفحة منيو الزبون لوحدها: دي اللي بتترفع على الوسيط، من غير أي شاشة من البرنامج
import { createRoot } from 'react-dom/client';
import { startI18n } from '../i18n';
import { arabicValidation, numbersOnly } from '../ui';
import Guest from './Guest';
import '../styles.css';

const query = new URLSearchParams(location.search);
arabicValidation();
numbersOnly();
createRoot(document.getElementById('root')).render(query.has('t') && query.has('c')
  ? <Guest table={Number(query.get('t'))} tableKey={query.get('k') || ''} />
  : <div className="public"><p>صوّر الكود اللي على الترابيزة / Please scan the code on your table</p></div>);
startI18n({ floating: true });
