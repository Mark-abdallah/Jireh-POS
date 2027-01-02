// بعد كل إصدار (release.yml): لينك التحميل في README يشاور على الملف اللي فيه رقم النسخة، والرقم يبان عليه.
// node scripts/readme-link.js 1.0.2 [README.md]  أو  --dev 1.0.3 [README.md] لنسخة التجربة
const fs = require('node:fs');
const path = require('node:path');

const MAIN = /^(### \[⬇ Download for Windows)[^\]/]*( \/ تحميل البرنامج)[^\]]*\]\((https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases)\/[^)]*\)/m;
const checked = (text, version) => {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`bad version: ${version}`);
  const found = text.match(MAIN);
  if (!found) throw new Error('download link not found in README.md');
  return found;
};

function linkTo(text, version) {
  checked(text, version);
  return text.replace(MAIN, `$1 ${version}$2 ${version}]($3/download/v${version}/JirehPOS-Setup-${version}.exe)`)
    .replace(/`JirehPOS-Setup[^`]*\.exe`/g, `\`JirehPOS-Setup-${version}.exe\``);
}
function devLinkTo(text, version) {
  const [main, , , releases] = checked(text, version);
  const line = `🧪 [Development ${version} / نسخة التجربة ${version}](${releases}/download/dev/JirehPOS-Dev-Setup-${version}.exe) · [What's new / الجديد](${releases}/tag/dev)`;
  const old = /^🧪 \[Development .*$/m;
  return old.test(text) ? text.replace(old, () => line) : text.replace(main, () => `${main}\n\n${line}\n\nFor testing only, not for the shop / للتجربة بس، مش لشغل الكافيه`);
}
module.exports = { linkTo, devLinkTo };

if (require.main === module) {
  const dev = process.argv[2] === '--dev';
  const [version = '', file = path.join(__dirname, '..', 'README.md')] = process.argv.slice(dev ? 3 : 2);
  fs.writeFileSync(file, (dev ? devLinkTo : linkTo)(fs.readFileSync(file, 'utf8'), version));
}
