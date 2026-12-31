// تقييمات العملاء: بتتفتح على موبايل العميل لما يطلب الحساب، ومربوطة بالأوردر نفسه
// الدرجات: 4 ممتاز، 3 كويس، 2 مقبول، 1 وحش
const DAYS = 2 * 24 * 60 * 60 * 1000;

module.exports = ({ db, all, get, run, log, fail, tx, stamp, sign, isOpen, names }) => {
  const on = () => isOpen('reviews') && get("SELECT value FROM settings WHERE key='guestReviews'")?.value !== '0';
  const topics = () => all('SELECT id, name, name_en AS nameEn FROM review_topics WHERE active=1 ORDER BY sort, id');
  // إذن التقييم: برقم الأوردر وتوقيعه، فمحدش يقيّم أوردر غيره
  const ticket = (orderId) => (on() ? { order: orderId, sign: sign(`review:${orderId}`) } : null);
  function orderOf({ order: id, sign: given }) {
    if (!on()) fail('التقييم مقفول دلوقتي');
    const order = get('SELECT * FROM orders WHERE id=?', Number(id));
    if (!order || sign(`review:${order.id}`) !== given || order.status === 'cancelled') fail('التقييم ده مش متاح');
    if (Date.now() - new Date(order.created_at.replace(' ', 'T')).getTime() > DAYS) fail('وقت التقييم خلص');
    return order;
  }
  const itemsOf = (orderId) => all('SELECT product_id AS id, name FROM order_items WHERE order_id=? AND special=0 AND pack_id IS NULL AND for_item IS NULL AND product_id>0 AND product_id NOT IN (SELECT product_id FROM addons) GROUP BY product_id ORDER BY MIN(id)', orderId);

  function form(args) {
    const order = orderOf(args);
    const en = names();
    return { items: itemsOf(order.id).map((i) => ({ ...i, nameEn: get('SELECT name_en FROM products WHERE id=?', i.id)?.name_en || en[i.name] || '' })), topics: topics() };
  }

  const send = (args) => tx(db, () => {
    const order = orderOf(args);
    if (get('SELECT COUNT(*) AS n FROM reviews WHERE order_id=?', order.id).n >= 10) fail('وصلنا تقييمات كفاية على الأوردر ده، شكراً');
    const comment = String(args.comment || '').trim().slice(0, 500) || null;
    // notes: سبب اختياري لأي اختيار أقل من ممتاز
    const pick = (kind, list, given, notes) => list.filter((x) => given && Object.hasOwn(given, x.id)).map((x) => {
      const score = Number(given[x.id]);
      if (!Number.isInteger(score) || score < 1 || score > 4) fail('اختار من الاختيارات اللي قدامك');
      const note = score < 4 && notes && Object.hasOwn(notes, x.id) ? String(notes[x.id] || '').trim().slice(0, 200) || null : null;
      return { kind, id: x.id, name: x.name, score, note };
    });
    const scores = [...pick('item', itemsOf(order.id), args.items, args.itemNotes), ...pick('topic', topics(), args.topics, args.topicNotes)];
    if (!scores.length && !comment) fail('اختار تقييم واحد على الأقل أو اكتب رأيك');
    const id = Number(run('INSERT INTO reviews (order_id, table_no, waiter, comment, at) VALUES (?,?,?,?,?)', order.id, order.table_no, order.waiter, comment, stamp()).lastInsertRowid);
    for (const s of scores) run('INSERT INTO review_scores (review_id, kind, ref_id, name, score, note) VALUES (?,?,?,?,?,?)', id, s.kind, s.id, s.name, s.score, s.note);
    log('تقييم عميل', `أوردر ${order.id}${comment ? `: ${comment.slice(0, 80)}` : ''}`);
    return { ok: true };
  });

  function report({ from, to } = {}) {
    const range = [from || '2000-01-01', to || '2999-12-31'];
    const W = 'FROM review_scores s JOIN reviews r ON r.id=s.review_id';
    const rate = 'COUNT(*) AS n, SUM(s.score=4) AS great, SUM(s.score=3) AS good, SUM(s.score=2) AS fair, SUM(s.score=1) AS bad, ROUND(100.0*SUM(s.score>=3)/COUNT(*)) AS happy';
    return {
      on: on(),
      topics: topics(),
      total: get('SELECT COUNT(*) AS n FROM reviews WHERE substr(at,1,10) BETWEEN ? AND ?', ...range).n,
      happy: get(`SELECT ${rate} ${W} WHERE substr(r.at,1,10) BETWEEN ? AND ?`, ...range).happy,
      byTopic: all(`SELECT COALESCE(t.name, s.name) AS name, ${rate} ${W} LEFT JOIN review_topics t ON t.id=s.ref_id WHERE s.kind='topic' AND substr(r.at,1,10) BETWEEN ? AND ? GROUP BY s.ref_id ORDER BY happy, n DESC`, ...range),
      byItem: all(`SELECT COALESCE(p.name, s.name) AS name, ${rate} ${W} LEFT JOIN products p ON p.id=s.ref_id WHERE s.kind='item' AND substr(r.at,1,10) BETWEEN ? AND ? GROUP BY s.ref_id ORDER BY happy, n DESC`, ...range),
      rows: all('SELECT id, order_id AS orderId, table_no AS tableNo, waiter, comment, at FROM reviews WHERE substr(at,1,10) BETWEEN ? AND ? ORDER BY id DESC LIMIT 300', ...range)
        .map((r) => ({ ...r, scores: all('SELECT kind, name, score, note FROM review_scores WHERE review_id=? ORDER BY rowid', r.id) })),
    };
  }

  const saveTopics = ({ on: active, topics: list = [] }) => tx(db, () => {
    const clean = list.map((t) => ({ id: Number(t.id) || null, name: String(t.name || '').trim().slice(0, 60), nameEn: String(t.nameEn || '').trim().slice(0, 60) }));
    if (clean.some((t) => !t.name)) fail('اكتب كل الأسئلة أو شيل الفاضي');
    if (new Set(clean.map((t) => t.name)).size !== clean.length) fail('في سؤال مكتوب مرتين');
    run("INSERT INTO settings VALUES ('guestReviews',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", active ? '1' : '0');
    run('UPDATE review_topics SET active=0');
    clean.forEach((t, i) => {
      if (t.id && get('SELECT 1 FROM review_topics WHERE id=?', t.id)) run('UPDATE review_topics SET name=?, name_en=?, sort=?, active=1 WHERE id=?', t.name, t.nameEn, i, t.id);
      else run('INSERT INTO review_topics (name, name_en, sort) VALUES (?,?,?)', t.name, t.nameEn, i);
    });
    log('أسئلة التقييم', `${active ? 'مفتوح' : 'مقفول'} — ${clean.map((t) => t.name).join('، ')}`);
  });

  // تقييم فيه «وحش»: تنبيه لحد آخر اليوم التالي
  const badOnes = () => all("SELECT r.id, r.order_id AS orderId, r.table_no AS tableNo, GROUP_CONCAT(s.name, '، ') AS names FROM reviews r JOIN review_scores s ON s.review_id=r.id AND s.score=1 WHERE r.at >= date('now','localtime','-1 day') GROUP BY r.id ORDER BY r.id DESC LIMIT 10");

  return { on, ticket, badOnes, public: { reviewForm: form, sendReview: send }, handlers: { reviews: ['manager', report], saveReviewTopics: ['manager', saveTopics] } };
};
