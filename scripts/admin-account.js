// وقت الإصدار (release.yml): بصمة حساب الأدمن من ADMIN_USERNAME وADMIN_PASSWORD. ‏--check: فحص بس من غير كتابة
// البرنامج بينزل لأي حد، فالباسورد القصير ممكن يتخمن من البصمة. علشان كده 14 حرف على الأقل
const fs = require('node:fs');
const path = require('node:path');
const { makeAdmin } = require('../electron/admin');
const { problems } = require('../electron/passwords');

function adminFrom({ ADMIN_USERNAME, ADMIN_PASSWORD }) {
  const name = String(ADMIN_USERNAME || '').trim();
  const password = String(ADMIN_PASSWORD || '').trim().normalize('NFC');
  const missing = [!name && 'ADMIN_USERNAME', !password && 'ADMIN_PASSWORD'].filter(Boolean);
  if (missing.length) throw new Error(`ناقص في GitHub Secrets (missing GitHub secrets): ${missing.join(', ')}`);
  if (name.length > 40 || /[\p{C}]/u.test(name)) throw new Error('ADMIN_USERNAME: 40 حرف بالكتير، في سطر واحد (one line, up to 40 characters)');
  if (password.length < 14 || problems(password, name).length) throw new Error('ADMIN_PASSWORD: 14 حرف على الأقل، فيه حرف ورقم ورمز، من غير مسافات ومن غير الاسم (at least 14 characters with a letter, a number and a symbol, no spaces, not containing the username)');
  return makeAdmin(name, password);
}
module.exports = { adminFrom };

if (require.main === module) {
  try {
    const admin = adminFrom(process.env);
    if (!process.argv.includes('--check')) fs.writeFileSync(path.join(__dirname, '..', 'electron', 'admin.json'), JSON.stringify(admin));
    console.log('✔ admin account ready');
  } catch (e) { console.error(`✖ ${e.message}`); process.exitCode = 1; }
}
