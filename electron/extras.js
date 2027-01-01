// سعر اللبن البديل، وطلب الزبون بالكيو آر، وحضور وانصراف الموظفين
const crypto = require('node:crypto');

const BASE_SUGAR = 'سكر بني';
const { MILK_WHERE, BASE_WHERE } = require('./milk');

const { MENU_ORDER } = require('./menu');
module.exports = ({ db, all, get, run, log, fail, stamp, localDate, currentShift, recipeOf, tx, asUser, hashPin, photos, sizes, addons, english = () => ({}) }) => {
  // الزيادة = (تكلفة البديل − تكلفة الأساسي) × 1.5، واللبن والتحلية بيتجمعوا وبعدين نقرّب لأقرب 5
  const lineOf = (productId) => get(`SELECT r.qty, i.* FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE r.product_id=? AND ${BASE_WHERE}`, productId);

  // تحلية الوصفة: أي خامة متسجلة تحلية (سكر أو عسل أو تمر…)، والسكر الأول لو فيه أكتر من واحدة
  const SWEET_LINES = `SELECT r.product_id, r.qty, i.* FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE i.sweetener_dose > 0`;
  const SWEET_FIRST = `ORDER BY i.name='${BASE_SUGAR}' DESC, r.rowid`;
  const sweetLine = (productId) => get(`${SWEET_LINES} AND r.product_id=? ${SWEET_FIRST}`, productId);
  const sugarOf = (product) => (sweet.chooser()(product) ? sweetLine(product.id) || sweet.added() : null);
  // التحلية اللي تتسجل على الصنف: فاضية لو هي الأساسية بتاعة الوصفة، أو الصنف ملوش اختيار تحلية
  const pickSweet = (product, id) => {
    const base = id ? sugarOf(product) : null;
    if (base && base.id !== Number(id) && sweet.hiddenIn(sweet.kinds()(product)).has(Number(id))) fail('نوع التحلية ده مش متاح للمشروب ده — حدّث الصفحة');
    return !base || base.id === Number(id) ? null : get('SELECT id, name FROM ingredients WHERE id=? AND sweetener_dose > 0', Number(id)) || fail('التحلية مش موجودة');
  };

  // النوع والدرجة مع بعض. السادة ملهاش نوع
  const sweet = require('./sweet')({ db, all, get, run, log, fail, tx });
  const pickSugar = (product, typeId, levelId) => {
    const line = levelId || typeId ? sugarOf(product) : null;
    const own = line && sweet.own(product.id);
    if (own) {
      const level = levelId ? own.pick(levelId) : null;
      if (!level || level.none) return { level: line.added ? null : level, type: null };
      const want = Number(typeId) || own.first(line.id);
      if (!own.types.includes(want)) fail('نوع التحلية ده مش متاح للمشروب ده — حدّث الصفحة');
      return { level, type: want === line.id ? null : get('SELECT id, name FROM ingredients WHERE id=?', want) };
    }
    const level = levelId && line ? sweet.pick(levelId, sweet.kinds()(product)) : null;
    // مشروب من غير تحلية في وصفته و«سادة»: هو كده أصلاً، فمفيش حاجة تتكتب على التيكت
    if (line?.added && (!level || level.none)) return { level: null, type: null };
    return { level, type: level?.none ? null : pickSweet(product, typeId) };
  };

  // اللبن اللي العميل اختاره. milk_choice=0: المنتج ده لبنه مبيتبدلش
  const pickMilk = (product, id) => {
    if (!id) return null;
    if (product.milk_choice === 0) fail(`${product.name}: اللبن فيه مبيتغيرش — حدّث الصفحة`);
    const own = milk.own(product.id);
    if (own && !own.types.includes(Number(id))) fail('نوع اللبن ده مش متاح للمشروب ده — حدّث الصفحة');
    if (own?.first === Number(id)) return null;
    return get(`SELECT id, name FROM ingredients WHERE id=? AND ${MILK_WHERE}`, Number(id)) || fail('نوع اللبن مش موجود');
  };

  // مصدر الوصفات للتسعير: من الداتا مباشرة لصنف واحد، أو متحمّل مرة واحدة للمنيو كله
  const live = {
    line: lineOf,
    sweetLine,
    added: () => sweet.added(),
    own: (id) => sweet.own(id),
    ownMilk: (id) => milk.own(id),
    milk: (id) => get(`SELECT unit_cost, milk_extra FROM ingredients WHERE id=? AND ${MILK_WHERE}`, id),
    sweet: (id) => get('SELECT unit_cost, sweetener_dose FROM ingredients WHERE id=? AND sweetener_dose > 0', id),
  };
  function loaded() {
    const lines = new Map();
    for (const l of all(`SELECT r.product_id, r.qty, i.* FROM recipes r JOIN ingredients i ON i.id=r.ingredient_id WHERE ${BASE_WHERE} ORDER BY r.rowid`)) {
      if (!lines.has(l.product_id)) lines.set(l.product_id, l);
    }
    const milks = new Map(all(`SELECT id, unit_cost, milk_extra FROM ingredients WHERE ${MILK_WHERE}`).map((m) => [m.id, m]));
    const sweets = new Map(all('SELECT id, unit_cost, sweetener_dose FROM ingredients WHERE sweetener_dose > 0').map((m) => [m.id, m]));
    const sugars = new Map();
    for (const l of all(`${SWEET_LINES} ${SWEET_FIRST}`)) if (!sugars.has(l.product_id)) sugars.set(l.product_id, l);
    const extra = sweet.added();
    const mine = sweet.ownAll();
    const ownMilks = milk.ownAll();
    return { ownMilk: (id) => ownMilks.get(id) || null, own: (id) => mine.get(id) || null, added: () => extra, line: (id) => lines.get(id), sweetLine: (id) => sugars.get(id), milk: (id) => milks.get(id), sweet: (id) => sweets.get(id) };
  }

  // رفع الأسعار: شغال لو متفعل ووقتنا جوه المدة (لو متحددة). السعر الأصلي في المنتج عمره ما بيتغير
  const nowLocal = () => `${localDate()}T${new Date().toTimeString().slice(0, 5)}`;
  // كل رفع ليه قسم، والفاضي = المنيو كله. النسخ القديمة كانت بتحفظ رفع واحد للمنيو كله
  function rises() {
    let saved = null;
    try { saved = JSON.parse(get("SELECT value FROM settings WHERE key='priceRise'")?.value || 'null'); } catch { saved = null; }
    return (Array.isArray(saved) ? saved : saved ? [saved] : []).map((r) => ({ ...r, category: r.category || '' }));
  }
  function risesNow() {
    const now = nowLocal();
    return rises().filter((r) => r.active && r.percent > 0 && !((r.from && now < r.from) || (r.to && now >= r.to)));
  }
  // نسبة القسم بتمشي بدل نسبة المنيو كله، مش فوقها
  const risen = (value, category, live = risesNow()) => {
    const r = live.find((x) => x.category && x.category === category) || live.find((x) => !x.category);
    return r ? Math.round(value * (1 + r.percent / 100)) : value;
  };
  const priceFor = (product, milkId, sweetenerId) => risen(basePriceFor(product, milkId, sweetenerId), product.category);

  function basePriceFor(product, milkId, sweetenerId, from = live) {
    let extra = 0;
    let fixed = 0; // زيادة اللبن اللي صاحب الكافيه كاتبها بإيده: زي ما هي من غير تقريب
    const own_ = milkId ? from.ownMilk(product.id) : null;
    const milkLine = milkId && from.line(product.id);
    if (own_) {
      const type = Number(milkId) !== own_.first && from.milk(Number(milkId));
      const cost = (id) => (own_.qty(id) || 0) * (from.milk(id)?.unit_cost || 0);
      if (type && type.milk_extra !== null) fixed = type.milk_extra;
      else if (type) extra += Math.max(0, (cost(Number(milkId)) - cost(own_.first)) * 1.5);
    } else if (milkLine && Number(milkId) !== milkLine.id) {
      const milk = from.milk(milkId) || fail('نوع اللبن مش موجود');
      if (milk.milk_extra !== null) fixed = milk.milk_extra;
      else extra += Math.max(0, milkLine.qty * (milk.unit_cost - milkLine.unit_cost) * 1.5);
    }
    const sugarLine = sweetenerId && (from.sweetLine(product.id) || from.added());
    const own = sugarLine && from.own(product.id);
    if (own) {
      const cost = (id) => own.worth(id) * (from.sweet(id)?.unit_cost || 0);
      extra += Math.max(0, (cost(Number(sweetenerId)) - cost(own.first(sugarLine.id))) * 1.5);
    } else if (sugarLine && Number(sweetenerId) !== sugarLine.id) {
      const sweet = from.sweet(sweetenerId) || fail('التحلية مش موجودة');
      // نفس عدد الجرعات اللي في الوصفة
      const qty = (sugarLine.qty / sugarLine.sweetener_dose) * sweet.sweetener_dose;
      extra += Math.max(0, (qty * sweet.unit_cost - sugarLine.qty * sugarLine.unit_cost) * 1.5);
    }
    return fixed + (extra ? Math.max(product.price, Math.round((product.price + extra) / 5) * 5) : product.price);
  }

  // الأسماء الإنجليزي: الجاهزة مع البرنامج، واللي المحاسب يكتبه بيغلب
  const names = () => ({ ...require('./names-en.json'), ...english(), ...Object.fromEntries(all("SELECT name, guest_name_en FROM ingredients WHERE guest_name_en <> ''").map((i) => [i.name, i.guest_name_en])), ...Object.fromEntries(all("SELECT name, name_en FROM menu_sections WHERE name_en <> '' UNION ALL SELECT name, name_en FROM sweet_levels WHERE name_en <> '' UNION ALL SELECT size_name, size_name_en FROM products WHERE size_name_en <> '' UNION ALL SELECT size_title, size_title_en FROM products WHERE size_title_en <> ''").map((s) => [s.name, s.name_en])), ...Object.fromEntries(all("SELECT name, name_en FROM products WHERE name_en <> ''").map((p) => [p.name, p.name_en])) });

  const milk = require('./milk')({ db, all, get, run, log, fail, tx, names });

  function menuData() {
    const main = milk.base();
    const allMilks = all(`SELECT id, name FROM ingredients WHERE ${MILK_WHERE}`);
    const milks = allMilks.filter((m) => m.id !== main?.id);
    const sweeteners = all('SELECT id, name FROM ingredients WHERE sweetener_dose > 0');
    const en = names();
    const from = loaded();
    const rise = risesNow();
    const price = (p, m, s) => risen(basePriceFor(p, m, s, from), p.category, rise);
    const plus = addons.forMenu(en);
    const chooses = sweet.chooser();
    const kindOf = sweet.kinds();
    const levels = sweet.options();
    const allowed = Object.fromEntries(['', 'turkish'].map((k) => { const no = sweet.hiddenIn(k); return [k, sweeteners.filter((s) => !no.has(s.id)).map((s) => s.id)]; }));
    const flat = all('SELECT * FROM products WHERE active=1 ORDER BY ' + MENU_ORDER).map((p) => {
      // الوصفة اللي متحدد فيها أنواع اللبن: milk فيها اللي بتبدأ بيه والباقي. نوع واحد بس = مفيش اختيار
      const mine = from.ownMilk(p.id);
      const named = (id) => { const m = allMilks.find((x) => x.id === id); return { id, name: m.name, nameEn: en[m.name] || '' }; };
      const ownMilk = mine && { ...named(mine.first), others: mine.types.filter((id) => id !== mine.first).map(named), line: mine.line?.id ?? null };
      const hasMilk = ownMilk ? ownMilk.others.length > 0 : !!from.line(p.id) && p.milk_choice !== 0;
      const line = chooses(p) ? from.sweetLine(p.id) || from.added() : null;
      const own = line && from.own(p.id);
      // الوصفة ممكن تفتح نوع غير اللي مكتوب في مكوناتها، فبتبدأ بيه
      const base = own && own.first(line.id) !== line.id ? { ...sweeteners.find((s) => s.id === own.first(line.id)), added: line.added } : line;
      const sugar = base ? { id: base.id, name: base.name, nameEn: en[base.name] || '', ...(base.added && { added: true }), kind: kindOf(p), types: own ? own.types : allowed[kindOf(p)], ...(own && { levels: own.levels }), ...(base !== line && { line: line.id }) } : null;
      // صفحة الزبون القديمة بتعرض السكر البني على إنه الأساسي، فمتظهرلهاش غير لما يكون هو فعلاً
      const hasSugar = sugar?.name === BASE_SUGAR && !sugar.added;
      // سعر كل تركيبة لبن وتحلية، المفتاح "لبن-تحلية" و0 معناها الأساسي
      const prices = {};
      if (p.price) {
        for (const m of hasMilk ? [0, ...(ownMilk?.others || milks).map((x) => x.id)] : [0]) {
          for (const s of sugar ? [0, ...(own ? own.types : sweeteners.map((x) => x.id))] : [0]) prices[`${m}-${s}`] = price(p, m, s);
        }
      }
      return { ...p, name_en: en[p.name] || '', hasMilk, ...(ownMilk && { milk: ownMilk }), hasSugar, sweet: sugar, prices, shown: p.price ? price(p, 0, 0) : 0, addons: plus.of(p) };
    });
    return { flat, products: sizes.nest(flat, en), addons: plus.list, milks, baseMilk: main ? { name: main.name, nameEn: en[main.name] || '' } : null, sweeteners, levels: levels.filter((l) => !l.kind), turkish: levels.filter((l) => l.kind), rise: rise.length ? { since: rise.map((r) => r.since || '').sort().at(-1) } : null };
  }

  // المطبخ بيقرا 18 جرام أسهل من 0.018 كيلو
  const SMALL = { كيلو: 'جرام', لتر: 'مل' };
  const kitchenQty = (qty, unit) => { const little = SMALL[unit] && qty < 1; return { unit: little ? SMALL[unit] : unit, qty: Math.round(qty * (little ? 1000 : 1) * 100) / 100 }; };
  // الخامات بكمياتها لكل صنف علشان تيكت المطبخ. الخدمات زي الواي فاي مش شغل المطبخ
  const withIngredients = (items) => items.filter((item) => !addons.quiet(item.product_id)).map((item) => ({
    ...item,
    ingredients: item.pack_id ? item.ingredients || [] : recipeOf(item).map((g) => ({ name: g.name, ...kitchenQty(g.total ?? g.qty * item.qty, g.unit) })),
  }));

  function secret() {
    const saved = get("SELECT value FROM settings WHERE key='qrSecret'");
    if (saved) return saved.value;
    const value = crypto.randomBytes(24).toString('hex');
    run("INSERT INTO settings VALUES ('qrSecret', ?)", value);
    return value;
  }
  const sign = (text) => crypto.createHmac('sha256', secret()).update(String(text)).digest('hex').slice(0, 24);
  const tableKey = (table) => crypto.createHmac('sha256', secret()).update(String(table)).digest('hex').slice(0, 12);
  const tableCount = () => Number(get("SELECT value FROM settings WHERE key='tableCount'")?.value) || 20;

  function checkTable(table, key) {
    if (get("SELECT value FROM settings WHERE key='guestOrders'")?.value !== '1') fail('الطلب من الموبايل متوقف دلوقتي — نادي الويتر');
    if (!Number.isInteger(table) || table < 0 || table > tableCount() || tableKey(table) !== key) fail('الكود مش صحيح — نادي الويتر');
  }

  // رقم صفر = كود التيك أواي اللي قدام الكاشير: كل طلب أوردر لوحده
  const spot = (table) => (table ? `ترابيزة ${table}` : 'تيك أواي');
  const openTable = (table) => get("SELECT id FROM orders WHERE status='open' AND table_no=?", table);

  // اللغة اللي الزبون فاتح بيها المنيو: فاتورة الترابيزة بتتطبع بيها.
  // لو الأوردر لسه متفتحش بتستنى نص ساعة لحد ما الويتر أو الزبون يفتحه
  const chosen = new Map();
  function noteLang(table, lang) {
    if (!table || !['ar', 'en'].includes(lang)) return;
    const order = openTable(table);
    if (order) run('UPDATE orders SET lang=? WHERE id=? AND lang IS NOT ?', lang, order.id, lang);
    else chosen.set(table, { lang, at: Date.now() });
  }
  function takeLang(table) {
    const c = chosen.get(table);
    chosen.delete(table);
    return c && Date.now() - c.at < 30 * 60000 ? c.lang : null;
  }

  // المكونات المعروضة: النوع اللي الوصفة بتبدأ بيه مكان السكر المكتوب فيها
  const inside = (ids, sugar, own) => {
    const list = sugar?.line ? ids.map((id) => (id === sugar.line ? sugar.id : id)) : ids;
    return !own ? list : own.line ? list.map((id) => (id === own.line ? own.id : id)) : [...list, own.id];
  };
  const guestParts = require('./guest-parts')({ db, all, get, run, log, fail, tx, names, baseMilk: milk.base });
  // v2: الصفحة اللي بتعرف الأحجام والإضافات. اللي قبلها بيوصلها كل حجم منتج لوحده
  function guestMenu({ table, key, lang, v }) {
    checkTable(table, key);
    noteLang(table, lang);
    const { flat, products, addons: plus, milks, baseMilk, sweeteners, levels, turkish } = menuData();
    const en = names();
    const order = openTable(table);
    const { parts, of, milkBase } = guestParts.forGuest(flat);
    const card = ({ id, name, name_en, category, shown, hasMilk, milk: own, hasSugar, sweet, prices, size, sizeEn, sizes: all, addons: with_ }) => ({ id, name, nameEn: name_en, category, price: shown, hasMilk, ...(own && { milk: own }), hasSugar, sweet, prices, parts: inside(of(id), sweet, own),
      ...(v >= 2 && { size, sizeEn, sizes: all?.map(card), addons: with_ }) });
    return {
      table,
      parts,
      milkBase,
      levels,
      turkish,
      baseMilk,
      milks: milks.map((m) => ({ ...m, nameEn: en[m.name] || '' })),
      sweeteners: sweeteners.map((s) => ({ ...s, nameEn: en[s.name] || '' })),
      notice: [['serviceOn', 'serviceRate'], ['taxOn', 'taxRate']].some(([on, rate]) => get('SELECT value FROM settings WHERE key=?', on)?.value === '1' && Number(get('SELECT value FROM settings WHERE key=?', rate)?.value) > 0),
      categoryEn: Object.fromEntries(products.map((p) => [p.category, en[p.category] || ''])),
      // الزبون يشوف الأسعار بس، من غير تكلفة ولا مكونات
      products: (v >= 2 ? products : flat).filter((p) => p.price > 0).map(card),
      ...(v >= 2 && { addons: plus }),
      // كود التيك أواي بيصوّره زباين كتير، فكل موبايل بيفتكر طلبه لوحده
      waiting: pending().filter((r) => table && r.table === table).map((r) => r.id),
      mine: order ? all('SELECT name, options, qty, price, for_item IS NOT NULL AS extra FROM order_items WHERE order_id=? AND special=0 AND pack_id IS NULL ORDER BY COALESCE(for_item, id), id', order.id) : [],
    };
  }

  // الأصناف اللي الزبون بعتها بعد المراجعة، بالسعر الحالي
  function readLines(items) {
    if (!Array.isArray(items) || !items.length || items.length > 20) fail('اختار من 1 لـ 20 صنف');
    return items.map((line) => {
      const product = get('SELECT * FROM products WHERE id=? AND active=1', Number(line?.productId));
      if (!product || !(product.price > 0)) fail('في صنف مش متاح');
      const qty = Number(line.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > 10) fail('الكمية من 1 لـ 10');
      const swap = pickMilk(product, line.milkId);
      const { type: sugar, level } = pickSugar(product, line.sweetenerId, line.sweetLevel);
      return { productId: product.id, name: product.name, milkId: swap?.id ?? null, sweetenerId: sugar?.id ?? null, sweetLevel: level?.id ?? null, qty,
        options: [sizes.label(product), swap?.name, level?.name, sugar?.name].filter(Boolean).join('، '), note: String(line.note || '').slice(0, 100) || null, price: priceFor(product, swap?.id, sugar?.id), addons: addons.pick(product, line.addons) };
    });
  }

  // ---- طلب من موبايل الزبون: بيستنى موافقة الكاشير نص ساعة ----
  const WAIT = 30 * 60000;
  const pending = () => all("SELECT * FROM guest_requests WHERE status='pending' AND ms > ? ORDER BY id", Date.now() - WAIT).map((r) => ({ id: r.id, table: r.table_no, items: JSON.parse(r.items), total: r.total, at: r.at }));
  function guestRequest({ table, key, items, lang }) {
    checkTable(table, key);
    const lines = readLines(items);
    if (pending().filter((r) => r.table === table).length >= (table ? 2 : 15)) fail(!table ? 'في طلبات كتير مستنية الكاشير — استنى دقيقة وجرّب تاني' : 'في طلب لسه مستني موافقة الكاشير — استنى الرد أو نادي الويتر');
    const total = Math.round(lines.reduce((s, l) => s + (l.price + l.addons.reduce((x, a) => x + a.price * a.n, 0)) * l.qty, 0) * 100) / 100;
    const id = Number(run('INSERT INTO guest_requests (table_no, items, total, lang, ms, at) VALUES (?,?,?,?,?,?)', table, JSON.stringify(lines), total, ['ar', 'en'].includes(lang) ? lang : null, Date.now(), stamp()).lastInsertRowid);
    asUser({ name: 'زبون', role: 'waiter' }, () => log('طلب زبون مستني موافقة', `${spot(table)} — طلب ${id}: ${total} ج`));
    return { waiting: id };
  }
  function guestStatus({ table, key, id }) {
    checkTable(table, key);
    const r = get('SELECT status, reason, ms, order_id FROM guest_requests WHERE id=? AND table_no=?', Number(id), table) || fail('الطلب مش موجود');
    return { status: r.status === 'pending' && r.ms <= Date.now() - WAIT ? 'expired' : r.status, reason: r.reason || '', ...(!table && { order: r.order_id }) };
  }
  function decideGuest({ id, ok, reason }, who, place) {
    return tx(db, () => {
      const r = get('SELECT * FROM guest_requests WHERE id=?', Number(id)) || fail('الطلب مش موجود');
      if (r.status !== 'pending') fail(`${r.decided_by} رد على الطلب ده قبلك`);
      if (r.ms <= Date.now() - WAIT) fail('الطلب ده عدى عليه نص ساعة واتلغى — الزبون يطلب تاني');
      const why = String(reason || '').trim().slice(0, 200) || null;
      const out = ok ? place({ table: r.table_no, key: tableKey(r.table_no), items: JSON.parse(r.items), lang: r.lang }) : { ok: true };
      run('UPDATE guest_requests SET status=?, reason=?, decided_by=?, decided_at=?, order_id=? WHERE id=?', ok ? 'approved' : 'rejected', ok ? null : why, who, stamp(), out.order?.id ?? null, r.id);
      log(ok ? 'موافقة على طلب زبون' : 'رفض طلب زبون', `${spot(r.table_no)} — طلب ${r.id}: ${r.total} ج${!ok && why ? ` — ${why}` : ''}`);
      return out;
    });
  }

  function guestOrder({ table, key, items, lang }) {
    checkTable(table, key);
    const lines = readLines(items);
    return asUser({ name: 'زبون', role: 'waiter' }, () => tx(db, () => {
      let id = openTable(table)?.id;
      if (!id) {
        id = Number(run("INSERT INTO orders (type, table_no, created_at, created_by, shift_id) VALUES (?,?,?,?,?)", table ? 'صالة' : 'تيك أواي', table || null, stamp(), 'زبون', currentShift().id).lastInsertRowid);
      }
      const added = [];
      for (const l of lines) {
        const r = run('INSERT INTO order_items (order_id, product_id, name, price, qty, milk_id, sweetener_id, sweet_level, options, note, sent) VALUES (?,?,?,?,?,?,?,?,?,?,1)',
          id, l.productId, l.name, l.price, l.qty, l.milkId, l.sweetenerId, l.sweetLevel ?? null, l.options, l.note);
        const itemId = Number(r.lastInsertRowid);
        addons.put(id, itemId, l.qty, l.addons, 1);
        added.push(get('SELECT * FROM order_items WHERE id=?', itemId), ...addons.kids(itemId));
      }
      run('UPDATE orders SET guest=1 WHERE id=?', id);
      if (!table && ['ar', 'en'].includes(lang)) run('UPDATE orders SET lang=? WHERE id=?', lang, id);
      noteLang(table, lang || takeLang(table));
      chosen.delete(table);
      log('طلب من الزبون', `${spot(table)} — أوردر ${id}`);
      return { order: get('SELECT * FROM orders WHERE id=?', id), items: withIngredients(added) };
    }));
  }

  // ---- الحضور والانصراف ----
  const findEmployee = ({ id, pin }) => {
    const e = get('SELECT * FROM employees WHERE id=? AND active=1', Number(id));
    if (!e || !e.pin_hash || hashPin(pin, e.pin_salt) !== e.pin_hash) fail('الرقم السري غلط');
    return e;
  };
  // وردية المسائي بتعدي نص الليل، فالمفتوح لحد 20 ساعة يعتبر نفس اليوم
  const openRecord = (employeeId) => get('SELECT * FROM attendance WHERE employee_id=? AND out_at IS NULL AND in_ms > ? ORDER BY id DESC LIMIT 1', employeeId, Date.now() - 20 * 3600000);

  const attendanceEmployees = () => all('SELECT id, name FROM employees WHERE active=1 AND pin_hash IS NOT NULL ORDER BY name');
  function attendanceState(args) {
    const e = findEmployee(args);
    const record = openRecord(e.id);
    return { name: e.name, record: record ? { shift: record.shift, from: record.from_time, to: record.to_time, in_at: record.in_at } : null };
  }

  // الحضور والانصراف بيتسجلوا بالوقت الفعلي اللي الموظف داس فيه، والميعاد من ملفه
  function punch(args) {
    const e = findEmployee(args);
    const photo = String(args.photo || '');
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 600000) fail('لازم تلتقط صورة');
    const record = openRecord(e.id);
    const action = args.action || (record ? 'out' : 'in');
    const now = stamp();
    if (action === 'out') {
      if (!record) fail('مفيش تسجيل دخول مفتوح — سجّل دخول الأول');
      if (Date.now() - record.in_ms < 60000) fail('لسه مسجل دخول دلوقتي');
      run('UPDATE attendance SET out_at=?, out_ms=?, out_photo=? WHERE id=?', now, Date.now(), photos.save(photo, { folder: 'attendance', group: e.name, label: `${e.name}_خروج` }), record.id);
      return { action: 'تسجيل خروج', name: e.name, at: now };
    }
    if (action !== 'in') fail('اختار دخول ولا خروج');
    if (record) fail(`انت مسجل دخول من ${record.in_at.slice(11, 16)} — سجّل خروج الأول`);
    const from = e.work_from || '09:00';
    const to = e.work_to || '17:00';
    run('INSERT INTO attendance (employee_id, day, shift, from_time, to_time, in_at, in_ms, in_photo) VALUES (?,?,?,?,?,?,?,?)',
      e.id, localDate(), from < '15:00' ? 'صباحي' : 'مسائي', from, to, now, Date.now(), photos.save(photo, { folder: 'attendance', group: e.name, label: `${e.name}_دخول` }));
    return { action: 'تسجيل دخول', name: e.name, at: now };
  }

  function attendanceMonth({ month }) {
    const rows = all('SELECT a.*, e.name FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE a.day LIKE ? ORDER BY a.in_ms DESC', `${month}-%`)
      .map((r) => {
        const [h, m] = r.from_time.split(':').map(Number);
        const [ih, im] = r.in_at.slice(11, 16).split(':').map(Number);
        const late = (ih * 60 + im) - (h * 60 + m);
        return { id: r.id, name: r.name, day: r.day, shift: r.shift, from: r.from_time, to: r.to_time, inAt: r.in_at, outAt: r.out_at,
          late: late > 0 && late < 720 ? late : 0, hours: r.out_ms ? Math.round((r.out_ms - r.in_ms) / 360000) / 10 : null, minutes: r.out_ms ? Math.round((r.out_ms - r.in_ms) / 60000) : null };
      });
    const summary = Object.values(rows.reduce((acc, r) => {
      const s = (acc[r.name] ??= { name: r.name, days: new Set(), hours: 0, late: 0, missingOut: 0 });
      s.days.add(r.day);
      s.hours += r.hours || 0;
      s.late += r.late;
      if (!r.outAt) s.missingOut++;
      return acc;
    }, {})).map((s) => ({ ...s, days: s.days.size, hours: Math.round(s.hours * 10) / 10 }));
    return { rows, summary };
  }

  return {
    priceFor,
    rises,
    risesNow,
    MILK_WHERE,
    milk,
    pickSugar,
    pickMilk,
    sweet,
    partsHandlers: guestParts.handlers,
    staffMenu: () => {
      const { flat, ...menu } = menuData();
      const { parts, of, milkBase } = guestParts.forGuest(flat, true);
      return { ...menu, parts, milkBase, products: menu.products.map((p) => ({ ...p, parts: inside(of(p.id), p.sweet, p.milk), ...(p.sizes && { sizes: p.sizes.map((s) => ({ ...s, parts: inside(of(s.id), s.sweet, s.milk) })) }) })) };
    },
    names,
    menuData,
    pending,
    decideGuest,
    withIngredients,
    findEmployee,
    openRecord,
    takeLang,
    checkTable,
    openTable,
    sign,
    public: { names, guestMenu, guestOrder, guestRequest, guestStatus, attendanceEmployees, attendanceState, punch },
    handlers: {
      names: ['public', names],
      attendance: [['manager', 'hr'], attendanceMonth],
      attendancePhoto: [['manager', 'hr'], ({ id, which }) => {
        const r = get('SELECT in_photo, out_photo FROM attendance WHERE id=?', id) || fail('سجل الحضور ده مش موجود — ممكن يكون اتمسح، حدّث الصفحة وجرّب تاني');
        const file = which === 'out' ? r.out_photo : r.in_photo;
        return file ? photos.read(file) : null;
      }],
      tableKeys: ['accountant', () => Array.from({ length: tableCount() }, (_, i) => ({ table: i + 1, key: tableKey(i + 1) }))],
      counterKey: ['accountant', () => tableKey(0)],

    },
  };
};
