// نسخة التجربة (release.yml من أي فرع غير main): برنامج لوحده باسم وأيقونة وفولدر بيانات لوحدهم، وبيتحدث من إصدار dev بس.
// بيغيّر package.json على جهاز البناء، ومبيتعملهوش commit
const fs = require('node:fs');
const path = require('node:path');

function devPackage(pkg) {
  const { owner, repo } = pkg.build.publish;
  // الاسم مش بادئ باسم البرنامج الأصلي: المسطّب بيقفل أي برنامج مكانه بيبدأ بنفس المسار
  return { ...pkg, name: 'dev-jireh-pos', productName: 'Jireh POS Dev', channel: 'dev',
    build: { ...pkg.build, appId: `${pkg.build.appId}.dev`, productName: 'Jireh POS Dev',
      publish: { provider: 'generic', url: `https://github.com/${owner}/${repo}/releases/download/dev` },
      nsis: { ...pkg.build.nsis, artifactName: 'JirehPOS-Dev-Setup-${version}.exe', shortcutName: 'Jireh POS Dev' } } };
}
module.exports = { devPackage };

if (require.main === module) {
  const file = path.join(__dirname, '..', 'package.json');
  fs.writeFileSync(file, `${JSON.stringify(devPackage(JSON.parse(fs.readFileSync(file, 'utf8'))), null, 2)}\n`);
}
