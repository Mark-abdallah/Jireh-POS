// الجديد في النسخة من CHANGELOG.md، بيتكتب في صفحة الإصدار. نسخة ملهاش كلام بتقف قبل ما تنزل
const fs = require('node:fs');
const path = require('node:path');

function notesOf(text, version) {
  const part = text.split(/^## /m).find((p) => p.split('\n')[0].trim() === version);
  const body = part?.split('\n').slice(1).join('\n').trim();
  if (!body) throw new Error(`CHANGELOG.md has no section for ${version}`);
  return body;
}
module.exports = { notesOf };

if (require.main === module) console.log(notesOf(fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8'), process.argv[2] || ''));
