// سياسة الباسوردات: عربي وإنجليزي مقبولين. القوي = 8 حروف على الأقل وفيه حرف ورقم ورمز
const letter = /\p{L}/u;
const digit = /\p{N}/u;
const symbol = /[^\p{L}\p{N}\s]/u;

function problems(pw, name = '') {
  const p = String(pw ?? '');
  const out = [];
  if (p.length < 8) out.push('8 حروف على الأقل');
  if (!letter.test(p)) out.push('حرف (عربي أو إنجليزي)');
  if (!digit.test(p)) out.push('رقم');
  if (!symbol.test(p)) out.push('رمز زي ! @ # $ %');
  if (/\s/.test(p)) out.push('من غير مسافات');
  if (name && p.length >= 3 && p.toLowerCase().includes(String(name).trim().toLowerCase())) out.push('مايكونش فيه اسم المستخدم');
  return out;
}

// قوة الباسورد وقت ما اتحدد (الباسورد نفسه مبيتخزنش غير مشفر)
function strength(pw) {
  const p = String(pw ?? '');
  if (problems(p).length) return 'ضعيف';
  return p.length >= 12 ? 'قوي جداً' : 'قوي';
}

// مفعّلة دايماً إلا لو الإعداد strongPasswords اتقفل (للاختبارات)
function check(pw, { get, fail }, name) {
  if (get("SELECT value FROM settings WHERE key='strongPasswords'")?.value === '0') {
    if (String(pw ?? '').length < 4) fail('الباسورد 4 حروف على الأقل');
    return;
  }
  const bad = problems(pw, name);
  if (bad.length) fail(`الباسورد لازم يكون: ${bad.join('، ')}`);
}

module.exports = { problems, strength, check };
