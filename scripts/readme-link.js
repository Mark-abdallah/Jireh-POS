// بعد كل إصدار (release.yml): زرار التحميل في README يشاور على الملف اللي فيه رقم النسخة، والرقم يبان على الزرار
const fs = require('node:fs');
const path = require('node:path');

function linkTo(text, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`bad version: ${version}`);
  const link = /^(### \[⬇ Download for Windows)[^\]/]*( \/ تحميل البرنامج)[^\]]*\]\((https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases)\/[^)]*\)/m;
  if (!link.test(text)) throw new Error('download link not found in README.md');
  return text.replace(link, `$1 ${version}$2 ${version}]($3/download/v${version}/JirehPOS-Setup-${version}.exe)`)
    .replace(/`JirehPOS-Setup[^`]*\.exe`/g, `\`JirehPOS-Setup-${version}.exe\``);
}
module.exports = { linkTo };

if (require.main === module) {
  const file = path.join(__dirname, '..', 'README.md');
  fs.writeFileSync(file, linkTo(fs.readFileSync(file, 'utf8'), process.argv[2] || ''));
}
