// أي خطأ تقني بيتحول لجملة عربي: إيه اللي حصل، وفين، وتعمل إيه
const { labelOf } = require('./audit');

const RULES = [
  [/EBUSY|EPERM|resource busy|locked by|being used by another/i, 'الملف مفتوح في برنامج تاني (غالباً Excel). اقفله وجرّب تاني'],
  [/EACCES|permission denied/i, 'الويندوز مش سامح بالحفظ في المكان ده. اختار مكان تاني زي سطح المكتب'],
  [/ENOSPC|disk is full|no space/i, 'الهارد مليان. فضّي مساحة على الجهاز وجرّب تاني'],
  [/EROFS|readonly database|read-?only/i, 'الملف أو الفولدر للقراءة بس، فالبرنامج مش قادر يحفظ. اتأكد من صلاحيات الفولدر'],
  [/database is locked|SQLITE_BUSY/i, 'الداتا مشغولة لحظة، غالباً البرنامج مفتوح مرتين. اقفل النسخة التانية وجرّب تاني'],
  [/malformed|not a database|SQLITE_CORRUPT/i, 'ملف الداتا فيه مشكلة. متكملش شغل، وارجع لآخر نسخة احتياطي من فولدر backups'],
  [/end of central directory|corrupted zip|not a zip|zip file|invalid signature/i, 'الملف ده مش ملف Excel سليم. افتحه في Excel واحفظه بصيغة ‎.xlsx وجرّب تاني'],
  [/UNIQUE constraint failed/i, 'الاسم ده متسجل قبل كده. اكتب اسم مختلف'],
  [/NOT NULL constraint failed|cannot be bound|Provided value/i, 'في خانة ناقصة أو مكتوبة غلط. راجع الخانات وجرّب تاني'],
  [/FOREIGN KEY constraint/i, 'العنصر ده مربوط بعمليات تانية ومينفعش يتمسح'],
  [/no kitchen printer/i, 'طابعة المطبخ مش متحددة. اختارها من الإعدادات ← الإيصال والطابعات'],
  [/Invalid printer|printer settings|No printers|deviceName/i, 'الطابعة المختارة مش موجودة على الجهاز. اختار طابعة من الإعدادات ← الإيصال والطابعات'],
  [/Print job failed|print/i, 'الطابعة مطبعتش. اتأكد إنها شغالة ومتوصلة وفيها ورق، وجرّب تاني'],
  [/EADDRINUSE/i, 'رقم المنفذ مستخدم من برنامج تاني. غيّره من الإعدادات ← الموبايل والتابلت'],
  [/ENOENT|no such file/i, 'الملف أو الفولدر مش موجود. ممكن يكون اتنقل أو اتمسح'],
  [/ECONN|ENETUNREACH|ENOTFOUND|ETIMEDOUT|network/i, 'مفيش اتصال بالشبكة. اتأكد من الواي فاي وجرّب تاني'],
  [/Cannot read propert|undefined|is not a function|is not iterable/i, 'في بيانات ناقصة في العملية. حدّث الصفحة وجرّب تاني، ولو اتكررت ابعت صورة الرسالة للدعم'],
];

function explain(e, name) {
  if (e?.userMessage) return e.userMessage;
  const text = `${e?.code || ''} ${e?.message || e || ''}`.trim();
  const rule = RULES.find(([re]) => re.test(text));
  const where = name ? `«${labelOf(name)}» مكملتش: ` : '';
  if (rule) return `${where}${rule[1]}`;
  return `${where}حصلت مشكلة غير متوقعة. اتأكد العملية اتسجلت ولا لأ وجرّب تاني، ولو اتكررت ابعت صورة الرسالة للدعم${text ? ` (كود: ${text.slice(0, 120)})` : ''}`;
}
module.exports = { explain };
