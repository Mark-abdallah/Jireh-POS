// تجهيز التفعيل من الموبايل، مرة واحدة على جهاز صاحب البرنامج: «تجهيز التفعيل من الموبايل.cmd» أو npm run phone-setup
// أو من GitHub وقت الإصدار (release.yml) بالأسرار: TELEGRAM_BOT_TOKEN، TELEGRAM_OWNER_ID، LICENSE_PRIVATE_KEY، CLOUDFLARE_API_TOKEN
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
function readKey(pem, publicKey) {
  // النسخ من Notepad ممكن يضيّع سطر البداية أو النهاية أو يلزق السطور في بعض: المهم الحروف اللي بينهم
  const text = String(pem);
  if (/BEGIN PUBLIC KEY/.test(text)) throw new Error('ده المفتاح العام، المطلوب private.pem (this is the public key, private.pem is needed)');
  const body = text.replace(/-+\s*(BEGIN|END)[A-Z ]*-+/g, '').replace(/\\r|\\n|[^A-Za-z0-9+/=]/g, '');
  let key;
  try { key = crypto.createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' }); } catch {
    throw new Error(`المفتاح الخاص ناقص أو غلط — انسخ ملف private.pem كله (private key is not readable: ${body.length} characters, a full key has 64)`);
  }
  const test = sign({ v: 1, shop: 'test', machine: 'AAAA-1111-BBBB-2222' }, key);
  if (!verify(test, { hw: 'AAAA1111', mg: 'BBBB2222' }, { publicKey }).ok) throw new Error('المفتاح الخاص مش بتاع النسخة دي (private key does not match the program)');
  return key.export({ type: 'pkcs8', format: 'der' }).toString('base64');
}

// ممكن يتنسخ معاه كلام من رسالة BotFather
function readToken(text) {
  const [token] = String(text).match(/\d{6,}:[\w-]{30,}/) || [];
  if (!token) throw new Error('الـ token ناقص أو غلط، شكله 123456789:AAH... (TELEGRAM_BOT_TOKEN is not a bot token; it looks like 123456789:AAH...)');
  return token;
}

// الكود العشوائي بيأكد إن اللي داس Start هو انت
async function pair(telegram, bot, { say, open, tries }) {
  await telegram('deleteWebhook');
  const code = crypto.randomBytes(12).toString('hex');
  const link = `https://t.me/${bot.username}?start=${code}`;
  say(`افتح اللينك ده ودوس Start (open this link and press Start):\n${link}`);
  open(link);
  let offset = 0;
  for (let i = 0; i < tries; i += 1) {
    for (const u of await telegram('getUpdates', { offset, timeout: 25 })) {
      offset = u.update_id + 1;
      if (u.message?.text === `/start ${code}` && u.message.chat.type === 'private') return u.message.from.id;
    }
  }
  throw new Error('محدش داس Start — شغّل الأداة تاني (nobody pressed Start)');
}

async function setup({ token, owner, licenseKey, relay, fetch, say, open, publish, secret, tries = 12 }) {
  const telegram = async (method, values = {}) => {
    let r;
    try {
      r = await (await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) })).json();
    } catch { throw new Error('مش قادر يوصل لـ Telegram (cannot reach Telegram)'); } // من غير العنوان، علشان فيه الـ token
    if (!r.ok && method === 'getMe') throw new Error(`Telegram رفض الـ token — انسخ آخر واحد من BotFather (Telegram refused the bot token, copy the latest one from BotFather): ${r.description}`);
    if (!r.ok) throw new Error(`Telegram: ${r.description}`);
    return r.result;
  };
  const bot = await telegram('getMe');
  // رقم الحساب معروف: بنتأكد إنه داس Start قبل ما ننشر حاجة
  if (owner) await telegram('getChat', { chat_id: owner }).catch(() => { throw new Error(`افتح البوت من حسابك ودوس Start الأول، واتأكد من TELEGRAM_OWNER_ID (press Start in the bot, and check TELEGRAM_OWNER_ID)`); });
  else owner = await pair(telegram, bot, { say, open, tries });
  const hook = crypto.randomBytes(32).toString('hex');
  say('بينشر الوسيط على Cloudflare (publishing the relay)...');
  publish();
  for (const [name, value] of Object.entries({ BOT_TOKEN: token, OWNER_ID: String(owner), HOOK_SECRET: hook, LICENSE_KEY: licenseKey })) secret(name, value);
  await telegram('setWebhook', { url: `${relay}/a/telegram`, secret_token: hook, allowed_updates: ['callback_query'], drop_pending_updates: true });
  await telegram('sendMessage', { chat_id: owner, text: '✅ التفعيل من الموبايل جاهز. أي طلب تفعيل جديد هيوصلك هنا.' });
}
module.exports = { setup, readKey, readToken };

if (require.main === module) {
  (async () => {
    const run = (command, input) => {
      // shell: npm وnpx على ويندوز ملفات cmd. الأوامر ثابتة، والسر بيدخل من stdin
      const r = spawnSync(command, { cwd: root, shell: true, input, stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'] });
      if (r.status !== 0) throw new Error(`الأمر وقف (command failed): ${command}`);
    };
    const { GITHUB_ACTIONS, TELEGRAM_BOT_TOKEN, TELEGRAM_OWNER_ID, LICENSE_PRIVATE_KEY, CLOUDFLARE_API_TOKEN } = process.env;
    const common = { relay: RELAY, fetch, say: console.log };
    const publish = () => { run('npm run guest'); run('npx --yes wrangler@4 deploy --config relay/wrangler.toml'); };
    const secret = (name, value) => run(`npx --yes wrangler@4 secret put ${name} --config relay/wrangler.toml`, value);
    if (GITHUB_ACTIONS) {
      const missing = Object.entries({ TELEGRAM_BOT_TOKEN, TELEGRAM_OWNER_ID, LICENSE_PRIVATE_KEY, CLOUDFLARE_API_TOKEN }).filter(([, v]) => !v?.trim()).map(([k]) => k);
      if (missing.length) throw new Error(`ناقص في GitHub Secrets (missing GitHub secrets): ${missing.join(', ')}`);
      if (!/^\d+$/.test(TELEGRAM_OWNER_ID.trim())) throw new Error('TELEGRAM_OWNER_ID لازم يكون رقم حسابك (must be your numeric Telegram ID)');
      await setup({ ...common, token: readToken(TELEGRAM_BOT_TOKEN), owner: TELEGRAM_OWNER_ID.trim(), licenseKey: readKey(LICENSE_PRIVATE_KEY.trim()), publish, secret });
      return;
    }
    const file = path.join(root, 'license-keys', 'private.pem');
    if (!fs.existsSync(file)) throw new Error('license-keys/private.pem مش موجود (private key not found)');
    const licenseKey = readKey(fs.readFileSync(file));
    const ask = readline.createInterface({ input: process.stdin, output: process.stdout });
    const token = readToken(await ask.question('الصق الـ token بتاع BotFather ودوس Enter (paste the BotFather token):\n'));
    ask.close();
    await setup({
      ...common,
      token,
      licenseKey,
      open: (link) => { if (process.platform === 'win32') spawnSync(`start "" "${link}"`, { shell: true }); },
      publish,
      secret,
    });
    console.log('\n✔ تمام، جاهز (done)');
  })().catch((e) => { console.error(`\n✖ ${e.message}`); process.exitCode = 1; });
}
