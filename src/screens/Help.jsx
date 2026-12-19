// دليل الاستخدام: كل واحد بيشوف أقسام الشاشات المفتوحة له بس، وصاحب البيزنس بيشوف كله ويطبعه
import { useState } from 'react';
import { can, useUi } from '../ui';
import { lang } from '../i18n';

// feature: الصلاحية اللي القسم بيظهر بيها. null = للكل. owner = صاحب البيزنس بس
const GUIDE = [
  {
    feature: null,
    ar: 'البداية',
    en: 'Getting started',
    steps: [
      ['ادخل باسمك والرقم السري. كل واحد بيشوف الشاشات المسموح له بيها بس — صاحب البيزنس بيحددها من "الصلاحيات".', 'Log in with your name and PIN. Everyone sees only the screens they are allowed — the business owner sets this in "Permissions".'],
      ['الجرس فوق بيرن لما يحصل حاجة محتاجة انتباه: خامة خلصت، سداد مورد قرب، إجازة مستنية موافقة، سعر شراء غريب.', 'The bell at the top rings when something needs attention: an ingredient ran out, a supplier payment is due, a leave request is waiting, an unusual purchase price.'],
      ['زرار English / عربي تحت بيغيّر لغة البرنامج.', 'The English / عربي button at the bottom switches the language.'],
      ['من الموبايل أو التابلت: صوّر كود "دخول الفريق" وادخل باسمك ورقمك السري. ده مش بيعطّل الكاشير.', 'From a phone or tablet: scan the "Team login" code and log in with your name and PIN. It does not block the cashier.'],
      ['اقفل بـ "خروج" لما تخلّص، علشان محدش يشتغل باسمك.', 'Press "Log out" when you finish so nobody works under your name.'],
    ],
  },
  {
    feature: 'pos',
    ar: 'البيع والأوردرات',
    en: 'Selling and orders',
    steps: [
      ['اختار ترابيزة من "الصالة" أو دوس "+ تيك أواي".', 'Pick a table under "Floor" or press "+ Takeaway".'],
      ['دوس على الأصناف من المنيو. تقدر تختار نوع اللبن والتحلية وتكتب ملاحظة.', 'Tap items on the menu. You can choose milk, sweetener and add a note.'],
      ['"إرسال للمطبخ" بيطبع تيكت المطبخ. الأصناف اللي اتبعتت مش بتتشال غير بصلاحية الإلغاء.', '"Send to kitchen" prints the kitchen ticket. Items already sent can only be removed with the void permission.'],
      ['"طباعة الحساب للعميل" بتطبع الحساب والأوردر بيبقى "مستني الدفع".', '"Print bill" prints the bill and the order becomes "Awaiting payment".'],
      ['طلبات الزبون من موبايله (كود الترابيزة) بتظهر بعلامة 📱 وبتتطبع في المطبخ لوحدها.', 'Customer orders from their phone (table code) show with 📱 and print in the kitchen automatically.'],
    ],
  },
  {
    feature: 'pay',
    ar: 'تحصيل الحساب',
    en: 'Taking payment',
    steps: [
      ['افتح الأوردر ودوس "تسجيل الدفع".', 'Open the order and press "Record payment".'],
      ['تقدر تقسم المبلغ على أكتر من طريقة: كاش وفيزا وإنستاباي وفودافون كاش. المجموع لازم يساوي الحساب.', 'You can split across methods: cash, card, InstaPay and Vodafone Cash. The total must equal the bill.'],
      ['"ضيافة عاملين": اختار الموظف، والمبلغ بيتخصم من رصيد ضيافته (بيتفتح على قد أيام شغله الفعلية).', '"Staff meal": pick the employee; the amount comes off their meal allowance, which opens according to days actually worked.'],
      ['الخصم والضيافة العادية محتاجين صلاحية "الخصم والضيافة".', 'Discounts and regular hospitality need the "Discounts & hospitality" permission.'],
    ],
  },
  {
    feature: 'purchases',
    ar: 'فواتير المشتريات',
    en: 'Purchase invoices',
    steps: [
      ['اختار المورد. "مورد عام" للمشتريات السريعة الكاش من أي محل.', 'Pick the supplier. "General supplier" is for quick cash purchases from any shop.'],
      ['ضيف كل الأصناف. الخامة بتفتح بوحدتها زي ما هي متكودة (مل، جرام، فتلة، قطعة) — اكتب الكمية بالوحدة دي والسعر الإجمالي للسطر.', 'Add every item. Each ingredient opens in its coded unit (ml, g, bag, piece) — enter the quantity in that unit and the line total.'],
      ['لو السعر بعيد عن آخر سعر بيظهر تحذير، والمحاسب بيراجعه.', 'If a price is far from the last price you get a warning and the accountant reviews it.'],
      ['"مراجعة الفاتورة والدفع": اكتب الإجمالي المكتوب على الفاتورة الورق — لازم يساوي مجموع الأصناف.', '"Review & pay": enter the total printed on the paper invoice — it must equal the items total.'],
      ['وزّع الدفع: كاش، إنستاباي، أو غيره، والباقي بيتسجل آجل للمورد مع ميعاد السداد.', 'Split the payment: cash, InstaPay or others; the rest is recorded as credit to the supplier with a due date.'],
      ['الفاتورة الغلط تتلغي بسبب، والمخزن والمصروفات والآجل بيرجعوا زي ما كانوا.', 'A wrong invoice can be voided with a reason; stock, expenses and credit go back as they were.'],
    ],
  },
  {
    feature: 'drawer',
    ar: 'الدرج وتقفيل اليوم',
    en: 'Drawer and day close',
    steps: [
      ['أول اليوم اكتب العهدة (الفكة اللي في الدرج).', 'At the start of the day enter the float (change in the drawer).'],
      ['أي فلوس طلعت من الدرج سجّلها في "مصروف من الدرج".', 'Record any cash taken out under "Drawer expense".'],
      ['آخر اليوم: عدّ الفلوس بالفئة في "جرد الدرج والتقفيل" ودوس "تقفيل اليوم وطباعة". الفرق (عجز أو زيادة) بيتسجل ومينفعش يتعدل بعد كده.', 'At the end of the day count the cash by note in "Drawer count & close" and press "Close day & print". Any shortage or overage is recorded and cannot be changed afterwards.'],
      ['مينفعش تقفل اليوم وفي أوردرات مفتوحة.', 'You cannot close the day with open orders.'],
    ],
  },
  {
    feature: 'expenses',
    ar: 'المصروفات',
    en: 'Expenses',
    steps: [
      ['سجّل أي مصروف بالبند والمبلغ وطريقة الدفع. لو اتدفع آجل بيتسجل على حساب المورد.', 'Record any expense with its category, amount and payment method. Credit is recorded on the supplier account.'],
      ['هنا كمان بتراجع أسعار المشتريات الغريبة وتلغي المصروف الغلط.', 'Here you also review unusual purchase prices and void wrong expenses.'],
    ],
  },
  {
    feature: 'suppliers',
    ar: 'الموردين',
    en: 'Suppliers',
    steps: [
      ['كل مورد ليه كشف حساب: اللي اشتريته منه، واللي دفعته، والباقي عليك ومواعيد السداد.', 'Each supplier has a statement: what you bought, what you paid, and what you still owe with due dates.'],
      ['سجّل السداد من شاشة المورد. الجرس بينبهك قبل ميعاد السداد بأيام (بتتحدد من الإعدادات).', 'Record payments from the supplier screen. The bell warns you a few days before a due date (set in Settings).'],
    ],
  },
  {
    feature: 'employees',
    ar: 'شؤون العاملين',
    en: 'HR',
    steps: [
      ['"الموظفين والهيكل": ضيف كل موظف بوظيفته ومرتبه وميعاد شغله وضيافته الشهرية ورقمه السري للموبايل، واختار مديره المباشر — هو اللي هيوافق على إجازاته.', '"Employees & org chart": add each employee with job, salary, hours, monthly meal allowance and phone PIN, and choose their direct manager — who approves their leave.'],
      ['"الإجازات": تشوف كل الطلبات وتوافق أو ترفض، وتسجّل إجازة لموظف مباشرة.', '"Leaves": see all requests, approve or reject, and record leave for an employee directly.'],
      ['"تقرير العاملين": حضور وغياب وتأخير ونسب الالتزام والإجازات والسلف والمرتبات لأي فترة، وبيتطبع A4.', '"Staff report": attendance, absences, lateness, rates, leave, advances and salaries for any period, printable on A4.'],
      ['"القواعد": أنواع الإجازات وحدودها (أقصى أيام، الإخطار، المرفقات)، وأيام الراحة، وأيام السلفة المتعلقة، ونسبة السعر الغريب. كله بيتعدل.', '"Rules": leave types and limits (max days, notice, attachments), rest days, held advance days, and the unusual price %. All editable.'],
    ],
  },
  {
    feature: 'payroll_view',
    ar: 'المرتبات والسلف',
    en: 'Payroll and advances',
    steps: [
      ['"قبض الشهر" بيحسب لكل موظف: الأساسي + الإضافي − الخصومات − الغياب بعد أيام الراحة − السلف.', '"Monthly pay" calculates for each employee: base + extras − deductions − absences beyond rest days − advances.'],
      ['السلفة مش بتعدي اللي الموظف استحقه عن أيامه الفعلية، ودايماً بيفضل يوم متعلق لآخر الشهر.', 'An advance cannot exceed what the employee earned for days actually worked, and one day is always held until month end.'],
      ['الإجازات الموافق عليها مش بتتحسب غياب.', 'Approved leave is not counted as absence.'],
    ],
  },
  {
    feature: 'attendance',
    ar: 'الحضور والإجازات من الموبايل',
    en: 'Attendance and leave from the phone',
    steps: [
      ['الموظف بيصوّر كود "الحضور والإجازات" ويختار اسمه ويكتب رقمه السري.', 'The employee scans the "Attendance & leave" code, picks their name and enters their PIN.'],
      ['"تسجيل دخول" و"تسجيل خروج" بصورة، والوقت بيتسجل بالدقيقة.', '"Check in" and "Check out" with a photo; the time is recorded to the minute.'],
      ['"طلب إجازة": يختار النوع والأيام. البرنامج بيطبّق القواعد (العارضة 3 أيام بالكتير، الاعتيادي قبلها بيومين، المرضي أكتر من يومين محتاج صورة الكشف).', '"Request leave": pick the type and days. The rules apply (casual max 3 days, annual 2 days ahead, sick over 2 days needs a medical report photo).'],
      ['المدير بيلاقي طلبات فريقه في "موافقات الإجازات" ويوافق أو يرفض من موبايله.', 'Managers find their team\'s requests under "Leave approvals" and decide from their phone.'],
      ['شاشة "الحضور" في البرنامج بتعرض السجل بالصور.', 'The "Attendance" screen shows the log with photos.'],
    ],
  },
  {
    feature: 'sales',
    ar: 'المبيعات والفريق',
    en: 'Sales and team',
    steps: [
      ['مبيعات النهارده والشهر، والأصناف الأكتر بيعاً، ومبيعات كل ويتر، والتقفيلات وفروق الكاش.', 'Today\'s and this month\'s sales, best sellers, sales per waiter, day closes and cash differences.'],
      ['هنا كمان بتضيف أسماء الويترز.', 'You also add waiter names here.'],
    ],
  },
  {
    feature: 'reports',
    ar: 'التقارير',
    en: 'Reports',
    steps: [
      ['اختار الفترة وشوف الملخص والأرباح والتكلفة وتحليل الصرف والمنتجات والخامات والأصول.', 'Choose a period to see the summary, profit, cost, spending analysis, products, ingredients and assets.'],
      ['كل تقرير بيتطبع A4 أو على ورق الإيصال، وبيتصدّر Excel.', 'Every report prints on A4 or receipt paper and exports to Excel.'],
      ['"سجل العمليات" فيه كل حاجة اتعملت: مين عملها وامتى.', '"Activity log" lists everything done: who and when.'],
    ],
  },
  {
    feature: 'recipes',
    ar: 'الوصفات والمخزن',
    en: 'Recipes and stock',
    steps: [
      ['كل منتج ليه وصفة بالخامات والكميات، فالبيع بيخصم من المخزن أوتوماتيك والتكلفة بتتحسب.', 'Each product has a recipe of ingredients and quantities, so sales deduct stock automatically and cost is calculated.'],
      ['"التحضيرات": الحاجات اللي بتتعمل في المحل من خامات تانية (صوص، خلطة). سجّل الطبخة والمخزن بيتظبط.', '"Preps": things made in-house from other ingredients (sauce, mix). Record a batch and stock adjusts.'],
    ],
  },
  {
    feature: 'settings',
    ar: 'الإعدادات',
    en: 'Settings',
    steps: [
      ['"الإيصال والطابعات": اسم المحل والشعار والتليفون والعنوان، وطابعة الكاشير والمطبخ والتقارير.', '"Receipt & printers": shop name, logo, phone and address, plus cashier, kitchen and report printers.'],
      ['"المنتجات" و"المخزن": الأسعار والأصناف الظاهرة، وتعديل الرصيد بعد الجرد.', '"Products" and "Stock": prices and visible items, and correcting balances after a count.'],
      ['"المستخدمين": حسابات البرنامج وأدوارها.', '"Users": program accounts and their roles.'],
      ['"الموبايل والتابلت" و"أكواد QR": تشغيل الدخول من الموبايل وطباعة أكواد الترابيزات والفريق.', '"Phones & tablets" and "QR codes": enable phone access and print table and team codes.'],
      ['"البيانات": نزّل القالب واملاه بالمنيو واستورده. وفيه نسخة احتياطية كل يوم، وزرار "استرجاع نسخة…" لو حصلت مشكلة.', '"Data": download the template, fill in the menu and import it. There is a backup every day, and a "Restore a backup…" button if something goes wrong.'],
    ],
  },
  {
    feature: 'owner',
    ar: 'صاحب البيزنس',
    en: 'Business owner',
    steps: [
      ['"الصلاحيات": علّم على اللي كل دور يفتحه ويعمله. ولو شخص معين يختلف عن دوره فعّل له "خاص".', '"Permissions": tick what each role can open and do. For a person who differs from their role, turn on "Custom".'],
      ['الترخيص والإصدار في الإعدادات ← البيانات. البرنامج متفعّل على الجهاز ده بس؛ لو غيّرت الجهاز كلّم صاحب البرنامج بكود الجهاز الجديد.', 'License and version are in Settings → Data. The program is activated for this computer only; if you change computers, contact the vendor with the new machine code.'],
      ['التحديث: سطّب الـ Setup الجديد فوق القديم. البيانات والتفعيل بيفضلوا، وبيتحفظ نسخة احتياطية قبل التحديث.', 'Updating: install the new Setup over the old one. Data and activation stay, and a backup is saved before the update.'],
      ['خد نسخة احتياطية على فلاشة كل أسبوع من الإعدادات ← البيانات ← "حفظ نسخة الآن".', 'Every week save a backup to a USB drive from Settings → Data → "Back up now".'],
    ],
  },
];

const show = (section, user) => section.feature === null
  || (section.feature === 'owner' ? user?.role === 'owner' : can(user, section.feature));

export default function Help() {
  const { user } = useUi();
  const en = lang === 'en';
  const sections = GUIDE.filter((s) => show(s, user));
  const [open, setOpen] = useState(sections[0]?.ar);
  const print = () => {
    document.body.classList.add('print-guide');
    window.print();
    document.body.classList.remove('print-guide');
  };
  return (
    <div className="guide" data-keep="1" dir={en ? 'ltr' : 'rtl'}>
      <div className="card no-print guide-head">
        <p>{en ? 'Each section explains one screen. You see the sections for the screens you can open.' : 'كل قسم بيشرح شاشة. انت شايف أقسام الشاشات المفتوحة لك.'}</p>
        <button onClick={print}>{en ? 'Print the guide' : 'طباعة الدليل'}</button>
      </div>
      {sections.map((s) => (
        <section key={s.ar} className={`card guide-section${open === s.ar ? ' open' : ''}`}>
          <h3><button className="ghost" onClick={() => setOpen(open === s.ar ? null : s.ar)}>{en ? s.en : s.ar}</button></h3>
          <ol>{s.steps.map(([ar, english]) => <li key={ar}>{en ? english : ar}</li>)}</ol>
        </section>
      ))}
    </div>
  );
}
