// تجهيز التفعيل من الموبايل، مرة واحدة على جهاز صاحب البرنامج: «تجهيز التفعيل من الموبايل.cmd» أو npm run phone-setup
// بينشر الوسيط، ويربط بوت Telegram بحسابك انت بس، ويحط الأسرار على Cloudflare. مفيش سر بيتكتب في ملف
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');
const { spawnSync } = require('node:child_process');
const { sign, verify } = require('../electron/license');
const { RELAY } = require('../electron/connection');

const root = path.join(__dirname, '..');

// المفتاح الخاص لازم يكون بتاع المفتاح العام اللي جوه البرنامج
function readKey(file, publicKey) {
  if (!fs.existsSync(file)) throw new Error('license-keys/private.pem مش موجود (private key not found)');
  const key = crypto.createPrivateKey(fs.readFileSync(file));
  const test = sign({ v: 1, shop: 'test', machine: 'AAAA-1111-BBBB-2222' }, key);
  if (!verify(test, { hw: 'AAAA1111', mg: 'BBBB2222' }, { publicKey }).ok) throw new Error('المفتاح الخاص مش بتاع النسخة دي (private key does not match the program)');
  return key.export({ type: 'pkcs8', format: 'der' }).toString('base64');
}

async function setup({ token, licenseKey, relay, fetch, say, open, publish, secret, tries = 12 }) {
  const telegram = async (method, values = {}) => {
    let r;
    try {
      r = await (await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) })).json();
    } catch { throw new Error('مش قادر يوصل لـ Telegram (cannot reach Telegram)'); } // من غير العنوان، علشان فيه الـ token
    if (!r.ok) throw new Error(`Telegram: ${r.description}`);
    return r.result;
  };
  const bot = await telegram('getMe');
  await telegram('deleteWebhook');
  // الكود العشوائي بيأكد إن اللي داس Start هو انت
  const code = crypto.randomBytes(12).toString('hex');
  const link = `https://t.me/${bot.username}?start=${code}`;
  say(`افتح اللينك ده ودوس Start (open this link and press Start):\n${link}`);
  open(link);
  let owner;
  let offset = 0;
  for (let i = 0; i < tries && !owner; i += 1) {
    for (const u of await telegram('getUpdates', { offset, timeout: 25 })) {
      offset = u.update_id + 1;
      if (u.message?.text === `/start ${code}` && u.message.chat.type === 'private') owner = u.message.from.id;
    }
  }
  if (!owner) throw new Error('محدش داس Start — شغّل الأداة تاني (nobody pressed Start)');
  const hook = crypto.randomBytes(32).toString('hex');
  say('بينشر الوسيط على Cloudflare (publishing the relay)...');
  publish();
  for (const [name, value] of Object.entries({ BOT_TOKEN: token, OWNER_ID: String(owner), HOOK_SECRET: hook, LICENSE_KEY: licenseKey })) secret(name, value);
  await telegram('setWebhook', { url: `${relay}/a/telegram`, secret_token: hook, allowed_updates: ['callback_query'], drop_pending_updates: true });
  await telegram('sendMessage', { chat_id: owner, text: '✅ التفعيل من الموبايل جاهز. أي طلب تفعيل جديد هيوصلك هنا.' });
}
module.exports = { setup, readKey };

if (require.main === module) {
  (async () => {
    const run = (command, input) => {
      // shell: npm وnpx على ويندوز ملفات cmd. الأوامر ثابتة، والسر بيدخل من stdin
      const r = spawnSync(command, { cwd: root, shell: true, input, stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'] });
      if (r.status !== 0) throw new Error(`الأمر وقف (command failed): ${command}`);
    };
    const licenseKey = readKey(path.join(root, 'license-keys', 'private.pem'));
    const ask = readline.createInterface({ input: process.stdin, output: process.stdout });
    const token = (await ask.question('الصق الـ token بتاع BotFather ودوس Enter (paste the BotFather token):\n')).trim();
    ask.close();
    if (!/^\d+:[\w-]{30,}$/.test(token)) throw new Error('الـ token ناقص أو غلط (wrong token)');
    await setup({
      token,
      licenseKey,
      relay: RELAY,
      fetch,
      say: console.log,
      open: (link) => { if (process.platform === 'win32') spawnSync(`start "" "${link}"`, { shell: true }); },
      publish: () => { run('npm run guest'); run('npx --yes wrangler@4 deploy --config relay/wrangler.toml'); },
      secret: (name, value) => run(`npx --yes wrangler@4 secret put ${name} --config relay/wrangler.toml`, value),
    });
    console.log('\n✔ تمام، جاهز (done)');
  })().catch((e) => { console.error(`\n✖ ${e.message}`); process.exitCode = 1; });
}
