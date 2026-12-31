// تقييم العميل: اختيارات على كل منتج طلبه وعلى الخدمة والمكان، وخانة يكتب فيها
import { useEffect, useState } from 'react';
import { Modal } from '../ui';
import { lang } from '../i18n';
import { ask } from './api';

const CHOICES = [[4, '😍', 'ممتاز', 'Great'], [3, '🙂', 'كويس', 'Good'], [2, '😐', 'مقبول', 'Fair'], [1, '🙁', 'وحش', 'Bad']];

export default function Review({ table, tableKey, ticket, Bi, onDone, onClose }) {
  const [form, setForm] = useState(null);
  const [items, setItems] = useState({});
  const [topics, setTopics] = useState({});
  const [itemNotes, setItemNotes] = useState({}); // سبب أي اختيار أقل من ممتاز
  const [topicNotes, setTopicNotes] = useState({});
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const base = { table, key: tableKey, ...ticket };
  useEffect(() => { ask('reviewForm', base).then(setForm).catch((e) => setError(e.message)); }, []);
  const send = async () => {
    setBusy(true);
    setError('');
    try { await ask('sendReview', { ...base, items, topics, itemNotes, topicNotes, comment }); onDone(); } catch (e) { setError(e.message); setBusy(false); }
  };
  const row = (x, value, set, notes, setNotes) => (
    <div className="review-row" key={x.id}>
      <b><Bi ar={x.name} en={x.nameEn} /></b>
      <div role="group" aria-label={x.name}>
        {CHOICES.map(([score, face, ar, en]) => <button type="button" key={score} className={value[x.id] === score ? 'on' : ''} aria-pressed={value[x.id] === score} onClick={() => set({ ...value, [x.id]: score })}><i>{face}</i><small><Bi ar={ar} en={en} /></small></button>)}
      </div>
      {value[x.id] < 4 && <input className="review-why" maxLength={200} aria-label={`السبب: ${x.name}`} placeholder={lang === 'en' ? 'What went wrong? (optional)' : 'إيه السبب؟ (اختياري) / Why? (optional)'} value={notes[x.id] || ''} onChange={(e) => setNotes({ ...notes, [x.id]: e.target.value })} />}
    </div>
  );
  return (
    <Modal title="رأيك يهمنا / Rate your visit" onClose={onClose}>
      {form && (
        <>
          {!!form.items.length && <h3>طلبك / Your order</h3>}
          {form.items.map((x) => row(x, items, setItems, itemNotes, setItemNotes))}
          {!!form.topics.length && <h3>الخدمة والمكان / Service &amp; place</h3>}
          {form.topics.map((x) => row(x, topics, setTopics, topicNotes, setTopicNotes))}
          <label className="field"><span>اكتب رأيك / Your comment</span><textarea rows="3" maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
          <button className="primary big" disabled={busy || (!Object.keys(items).length && !Object.keys(topics).length && !comment.trim())} onClick={send}>ابعت التقييم / Send</button>
        </>
      )}
      {error && <div className="notice">{error}</div>}
    </Modal>
  );
}
