// عربي / English: الواجهة مكتوبة عربي، وفي الإنجليزي بنترجم النصوص اللي على الشاشة
import { endpoint } from './public/api';

const ARABIC = /[\u0621-\u064A]/;
// الكلام على الشاشة بألف من غير همزة ومن غير تشكيل. الداتا المتسجلة بتفضل زي ما هي
export const simple = (text) => String(text ?? '').replace(/[أإآ]/g, 'ا').replace(/[\u064B-\u0652]/g, '');
let current = null;
// ترجمة نص لوحده (للطباعة): في العربي بيرجع زي ما هو
export const tr = (text) => (current && typeof text === 'string' ? current(text) : text);
export const lang = localStorage.getItem('lang') === 'en' ? 'en' : 'ar';

async function productNames() {
  try {
    if (location.protocol === 'file:') return await window.pos.call('names');
    const r = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'names', args: {} }) });
    return (await r.json()).data || {};
  } catch {
    return {};
  }
}

// رسايل فيها أرقام وأسماء (التنبيهات والأخطاء): الأسماء العربي بتفضل زي ما هي
const PATTERNS = [
  [/^(\d+) من (\d+)$/, (m) => `${m[1]} of ${m[2]}`],
  [/^المصروف من الدرج أكتر من اللي فيه \((.+) ج\) — اتأكد من العهدة$/, (m) => `Drawer spending is more than it holds (${m[1]} EGP) — check the float`],
  [/^أوردرات مفتوحة من أكتر من 3 ساعات: (.+)$/, (m, l) => `Orders open for over 3 hours: ${l(m[1])}`],
  [/^خامات خلصت أو قربت \((\d+)\): (.+)$/, (m, l) => `Ingredients out or running low (${m[1]}): ${l(m[2])}`],
  [/^راجع مشتريات (.+?): (.+) ج على (.+) — سعر غير معتاد$/, (m, l) => `Check purchase of ${l(m[1])}: ${m[2]} EGP for ${l(m[3])} — unusual price`],
  [/^تقفيل (\S+) فيه (عجز|زيادة) (.+) ج \((.+)\)$/, (m) => `Closing of ${m[1]} is ${m[2] === 'عجز' ? 'short' : 'over'} by ${m[3]} EGP (${m[4]})`],
  [/^حساب اتطبع من أكتر من نص ساعة ولسه متسجلش دفعه: (.+)$/, (m, l) => `Bill printed over 30 minutes ago and still unpaid: ${l(m[1])}`],
  [/^تيكت المطبخ متطبعش — أوردر #(\d+)(?: ترابيزة (\d+))?$/, (m) => `Kitchen ticket did not print — order #${m[1]}${m[2] ? ` table ${m[2]}` : ''}`],
  [/^اتسجل دفع أوردر #(\d+)$/, (m) => `Payment recorded for order #${m[1]}`],
  [/^الباقي للمورد (.+) ج بس$/, (m) => `Only ${m[1]} EGP is owed to this supplier`],
  [/^المدفوع لازم يساوي (.+)$/, (m) => `Paid must equal ${m[1]}`],
  [/^في (\d+) أوردر لسه مفتوح$/, (m) => `${m[1]} orders are still open`],
  [/^"(.+)" ملوش سعر — .+$/, (m, l) => `"${l(m[1])}" has no price — set it in Settings`],
  [/^(.+) لازم يكون رقم صحيح$/, (m, l) => `${l(m[1])} must be a valid number`],
  [/^سداد متأخر للمورد (.+): (.+) ج — كان ميعاده (.+)$/, (m, l) => `Overdue payment to ${l(m[1])}: ${m[2]} EGP — was due ${m[3]}`],
  [/^النهارده ميعاد سداد (.+) ج للمورد (.+)$/, (m, l) => `${m[1]} EGP is due today to ${l(m[2])}`],
  [/^فاضل (\d+) يوم على سداد (.+) ج للمورد (.+) \((.+)\)$/, (m, l) => `${m[2]} EGP due to ${l(m[3])} in ${m[1]} days (${m[4]})`],
  [/^متأخر (\d+) يوم$/, (m) => `${m[1]} days overdue`],
  [/^فاضل (\d+) يوم$/, (m) => `${m[1]} days left`],
  [/^من (\S+) لـ (\S+)$/, (m) => `From ${m[1]} to ${m[2]}`],
  [/^تقرير (.+)$/, (m, l) => `${l(m[1])} report`],
  [/^وصفة (.+)$/, (m, l) => `Recipe: ${l(m[1])}`],
  [/^مسح "(.+)"؟$/, (m, l) => `Delete "${l(m[1])}"?`],
  [/^اتسجلت فاتورة #(\d+)(?: — آجل (.+) ج)?$/, (m) => `Invoice #${m[1]} saved${m[2] ? ` — ${m[2]} EGP on credit` : ''}`],
  [/^سعر غير معتاد: (.+) — المحاسب هيراجعه$/, (m, l) => `Unusual price: ${l(m[1]).replace(/ ج\//g, ' EGP/').replace(/ بدل /g, ' instead of ')} — the accountant will review it`],
  [/^سبب إلغاء فاتورة #(\d+) \((.+) ج\)$/, (m) => `Reason for voiding invoice #${m[1]} (${m[2]} EGP)`],
  [/^المدفوع أكبر من الفاتورة بـ (.+) ج$/, (m) => `Paid is more than the invoice by ${m[1]} EGP`],
  [/^آجل للمورد: (.+) ج$/, (m) => `On credit to supplier: ${m[1]} EGP`],
  [/^راجع فاتورة مشتريات #(\d+): (.+) (\S+) ج على (\S+) (.+) — سعر غير معتاد$/, (m, l) => `Check purchase invoice #${m[1]}: ${l(m[2])} ${m[3]} EGP for ${m[4]} ${l(m[5])} — unusual price`],
  [/^في (\d+) طلب إجازة مستني موافقتك — من شؤون العاملين$/, (m) => `${m[1]} leave request(s) waiting for your approval — in HR`],
  [/^مش مسموح لك بـ "(.+)" — صاحب البيزنس يقدر يفتحها من الصلاحيات$/, (m, l) => `You're not allowed to use "${l(m[1])}" — the business owner can enable it in Permissions`],
  [/^رصيد ضيافة (.+) (\S+) ج بس والأوردر (\S+) ج$/, (m) => `${m[1]}'s meal allowance is only ${m[2]} EGP and the order is ${m[3]} EGP`],
  [/^أقصى سلفة لـ (.+) دلوقتي (\S+) ج \(اشتغل (\d+) يوم، وبيفضل (\d+) يوم متعلق(?:، وخد (\S+) ج قبل كده)?\)$/, (m) => `Max advance for ${m[1]} now is ${m[2]} EGP (worked ${m[3]} days, ${m[4]} day(s) held${m[5] ? `, already took ${m[5]} EGP` : ''})`],
  [/^انت مسجل دخول من (\S+) — سجّل خروج الأول$/, (m) => `You're checked in since ${m[1]} — check out first`],
  [/^✔ مسجل دخول من (\S+)$/, (m) => `✔ Checked in since ${m[1]}`],
  [/^✔ وافقت على إجازة (.+)$/, (m) => `✔ You approved ${m[1]}'s leave`],
  [/^اترفضت إجازة (.+)$/, (m) => `${m[1]}'s leave was rejected`],
  [/^اختار نوع الإجازة: (.+)$/, (m, l) => `Choose the leave type: ${l(m[1].replace(/ أو /g, ' / '))}`],
  [/^(\S+) (\d+) يوم متصلين بالكتير$/, (m, l) => `${l(m[1])}: ${m[2]} consecutive days at most`],
  [/^(\S+) لازم تتطلب قبلها بـ (\d+) يوم على الأقل — أقرب يوم ينفع (\S+)$/, (m, l) => `${l(m[1])} must be requested at least ${m[2]} days ahead — earliest allowed day ${m[3]}`],
  [/^(\S+) يتطلب في خلال (\d+) يوم من أول يوم$/, (m, l) => `${l(m[1])} must be requested within ${m[2]} days of its first day`],
  [/^(\S+) من النهارده أو بعد كده$/, (m, l) => `${l(m[1])} must start today or later`],
  [/^(\S+) أكتر من (\d+) يوم لازم ترفق صورة \(زي الكشف الطبي\)$/, (m, l) => `${l(m[1])} over ${m[2]} days needs a photo attached (e.g. medical report)`],
  [/^(\S+) لازم ترفق صورة$/, (m, l) => `${l(m[1])} needs a photo attached`],
  [/^في إجازة متسجلة بالفعل من (\S+) لـ (\S+)$/, (m) => `There is already a leave from ${m[1]} to ${m[2]}`],
  [/^(.+) لازم يكون رقم صحيح من 0 لـ (\d+)$/, (m, l) => `${l(m[1])} must be a whole number from 0 to ${m[2]}`],
  [/^نوع الإجازة "(.+)" متكرر$/, (m, l) => `Leave type "${l(m[1])}" is repeated`],
  [/^إجمالي الفاتورة \((.+)\) مش زي مجموع الأصناف \((.+)\) — راجع الأسعار$/, (m) => `Invoice total (${m[1]}) doesn't match the items total (${m[2]}) — check the prices`],
  [/^المدفوع \((.+)\) أكبر من الفاتورة \((.+)\)$/, (m) => `Paid (${m[1]}) is more than the invoice (${m[2]})`],
  [/^اكتب سعر (.+)$/, (m, l) => `Enter a price for ${l(m[1])}`],
  [/^اكتب كمية (.+) بالـ(.+)$/, (m, l) => `Enter the quantity of ${l(m[1])} in ${l(m[2])}`],
  [/^الخامة في (.+) مش موجودة$/, (m, l) => `The ingredient in ${l(m[1])} doesn't exist`],
  [/^اكتب اسم الصنف في (.+)$/, (m, l) => `Enter the item name in ${l(m[1])}`],
  [/^السطر (\d+)$/, (m) => `line ${m[1]}`],
  [/^فاتورة #(\d+) \((\d+) صنف\)$/, (m) => `Invoice #${m[1]} (${m[2]} items)`],
  [/^فاتورة مشتريات #(\d+)$/, (m) => `Purchase invoice #${m[1]}`],
  [/^(\d+) يوم متصلين بالكتير$/, (m) => `${m[1]} consecutive days at most`],
  [/^— تتطلب قبلها بـ (\d+) يوم على الأقل$/, (m) => `— request at least ${m[1]} days ahead`],
  [/^— ينفع لحد (\d+) يوم بأثر رجعي$/, (m) => `— up to ${m[1]} days retroactive`],
  [/^— لو أكتر من (\d+) يوم لازم ترفق صورة \(زي الكشف\)$/, (m) => `— over ${m[1]} days needs a photo (e.g. medical report)`],
  [/^تقفيل اليوم؟ الفرق (.+) ج — مش هينفع يتعدل بعد كده$/, (m) => `Close the day? Difference ${m[1]} EGP — it can't be changed afterwards`],
  [/^في (\d+) أوردر مفتوح — لازم يتدفعوا الأول$/, (m) => `${m[1]} open orders — they must be paid first`],
  [/^مش متطابقين: (.+)$/, (m) => `Not matched: ${m[1]}`],
  [/^✔ آخر جهاز وصل للبرنامج: (\S+) الساعة (.+)$/, (m) => `✔ Last device that reached the program: ${m[1]} at ${m[2]}`],
  [/^⛔ الدخول من الموبايل متوقف — شغّله من "الموبايل والتابلت"$/, () => '⛔ Phone access is off — turn it on under "Phones & tablets"'],
  [/^سبب إلغاء أوردر التيك أواي #(\d+)$/, (m) => `Reason for voiding takeaway order #${m[1]}`],
  [/^سبب إلغاء الأوردر #(\d+)(.*)$/, (m) => `Reason for voiding order #${m[1]}${m[2]}`],
  [/^قيمة المخزون: (.+) ج — .+$/, (m) => `Stock value: ${m[1]} EGP — adjust stock from Settings → Stock`],
];

function translator(dict) {
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isTemplate = (k) => /\{\d\}/.test(k);
  const words = (k) => k.replace(/\{\d\}/g, '').length;
  const keys = Object.keys(dict).filter((k) => !isTemplate(k)).sort((a, b) => b.length - a.length);
  // «في {0} أوردر»: جملة فيها أرقام أو أسماء. الأطول كلاماً ثابتاً بتتجرّب الأول
  const templates = Object.keys(dict).filter(isTemplate).sort((a, b) => words(b) - words(a)).map((k) => ({
    re: new RegExp(`^${escape(k).replace(/\\\{(\d)\\\}/g, '([\\s\\S]*?)')}$`), order: k.match(/\{\d\}/g), to: dict[k],
  }));
  // من غير lookbehind: الآيفون القديم (قبل iOS 16.4) مبيفهموش
  const pattern = new RegExp(`(^|[^\\u0621-\\u0652])(${keys.map(escape).join('|')})(?![\\u0621-\\u0652])`, 'g');
  const translate = (text) => {
    const core = text.trim();
    if (!core || (!ARABIC.test(core) && core !== '،')) return text;
    const loose = (x) => x.replace(pattern, (m, before, word) => before + dict[word]);
    if (dict[core] === undefined) {
      for (const [re, fn] of PATTERNS) {
        const m = core.match(re);
        if (m) return text.replace(core, () => fn(m, translate));
      }
      for (const { re, order, to } of templates) {
        const m = core.match(re);
        if (m) return text.replace(core, () => to.replace(/\{\d\}/g, (p) => translate(m[order.indexOf(p) + 1])));
      }
    }
    const out = dict[core] ?? loose(core);
    if (!ARABIC.test(out) || dict[core] !== undefined) return text.replace(core, () => out);
    // لو فضل عربي يبقى فيه كلام المستخدم (اسم أو ملاحظة): نترجم اللي حواليه ونسيبه زي ما هو
    const sep = [' — ', '، ', ' · ', ': '].find((x) => core.includes(x));
    return sep ? text.replace(core, () => core.split(sep).map(translate).join(sep === '، ' ? ', ' : sep)) : text;
  };
  return translate;
}

export function toggleLang() {
  localStorage.setItem('lang', lang === 'en' ? 'ar' : 'en');
  location.reload();
}

function addSwitch() {
  const button = document.createElement('button');
  button.className = 'lang';
  button.dataset.keep = '1';
  button.textContent = lang === 'en' ? 'عربي' : 'English';
  button.onclick = toggleLang;
  document.body.append(button);
}

// بترجع لما الكلام يبقى جاهز: الصفحة بتترسم بعدها فمبيظهرش كلام عربي وبعدين يتقلب
export async function startI18n({ floating = false } = {}) {
  if (floating) addSwitch();
  let t = simple;
  if (lang === 'en') {
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    // القاموس بينزل للإنجليزي بس. والأسماء لو اتأخرت الصفحة متستناهاش
    const names = productNames();
    const { default: ui } = await import('./en.json');
    const late = Symbol('late');
    const quick = await Promise.race([names, new Promise((done) => { setTimeout(() => done(late), 2500); })]);
    current = translator({ ...ui, ...(quick === late ? {} : quick) });
    if (quick === late) names.then((more) => { current = translator({ ...ui, ...more }); apply(document.body); });
    // السهم «قديم ← جديد» بيتقلب مع اتجاه الكتابة
    t = (text) => simple(current(text)).replace(/(\S) ← /g, '$1 → ').replace('◂', '▸');
  }
  function apply(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const parent = node.parentElement;
      if (!parent) return;
      // data-keep: أسماء بتفضل من غير ترجمة
      const next = parent.dataset.keep ? simple(node.nodeValue) : t(node.nodeValue);
      if (next === node.nodeValue) return;
      // الاختيار من غير value قيمته هي نصه، فنثبّت العربي قبل الترجمة
      if (parent.tagName === 'OPTION' && !parent.hasAttribute('value')) parent.setAttribute('value', node.nodeValue);
      node.nodeValue = next;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    for (const name of ['placeholder', 'title', 'label']) {
      const value = node.getAttribute(name);
      if (value && t(value) !== value) node.setAttribute(name, t(value));
    }
    node.childNodes.forEach(apply);
  }
  apply(document.body);
  new MutationObserver((changes) => changes.forEach((c) => (c.type === 'childList' ? c.addedNodes.forEach(apply) : apply(c.target))))
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title', 'label'] });
}
