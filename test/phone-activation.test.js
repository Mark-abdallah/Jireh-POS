const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const license = require('../electron/license');
const { askPhone } = require('../electron/phone-activation');
const { setup, readKey, readToken } = require('../tools/phone-setup');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pub = publicKey.export({ type: 'spki', format: 'pem' });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const machine = 'AAAA-1111-BBBB-2222';
const ids = { hw: 'AAAA1111', mg: 'BBBB2222' };

// الوسيط الحقيقي، وTelegram متقلد
async function start(t, extra = {}) {
  const { default: worker, Activation } = await import('../relay/worker.mjs');
  const data = new Map();
  const storage = { get: async (k) => data.get(k), put: async (o) => { for (const [k, v] of Object.entries(o)) data.set(k, v); }, delete: async (k) => data.delete(k) };
  const env = { BOT_TOKEN: 'T', OWNER_ID: '7', HOOK_SECRET: 'hook', LICENSE_KEY: pem, ...extra };
  const room = new Activation({ storage }, env);
  env.ACTIVATION = { idFromName: (n) => n, get: () => room };
  const sent = [];
  const phone = { down: false };
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => {
    if (phone.down) throw new Error('down');
    sent.push({ method: String(url).split('/').at(-1), ...JSON.parse(o.body) });
    return new Response('{"ok":true}');
  };
  t.after(() => { globalThis.fetch = real; });
  let ip = '1.1.1.1';
  const relayFetch = (url, o) => worker.fetch(new Request(url, { ...o, headers: { ...o.headers, 'CF-Connecting-IP': ip } }), env);
  const ask = (name, m = machine) => askPhone({ relay: 'https://relay.test', machine: m, name, fetch: relayFetch });
  const press = (choice, { from = 7, secret = 'hook', m = machine } = {}) => worker.fetch(new Request('https://relay.test/a/telegram', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify({ callback_query: { id: 'q', from: { id: from }, data: `${choice}:${m}`, message: { message_id: 3, chat: { id: 7 }, text: 'طلب' } } }) }), env);
  return { ask, press, sent, phone, data, setIp: (v) => { ip = v; } };
}

test('phone: the request reaches the owner once, and approving it activates only that computer', async (t) => {
  const { ask, press, sent } = await start(t);
  assert.equal((await ask('')).state, 'none'); // فتح الشاشة لوحده مبيبعتش حاجة
  assert.equal(sent.length, 0);
  assert.equal((await ask(' كافيه\nجيره ')).state, 'waiting');
  assert.equal((await ask('كافيه جيره')).state, 'waiting');
  const messages = sent.filter((s) => s.method === 'sendMessage');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].chat_id, '7');
  assert.match(messages[0].text, /كافيه جيره[\s\S]*AAAA-1111-BBBB-2222/);
  await press('y');
  const { state, key } = await ask('');
  assert.equal(state, 'approved');
  const ok = license.verify(key, ids, { publicKey: pub });
  assert.ok(ok.ok);
  assert.equal(ok.shop, 'كافيه جيره');
  assert.equal(ok.expires, null);
  assert.ok(!license.verify(key, { hw: 'CCCC3333', mg: 'x' }, { publicKey: pub }).ok);
  await press('n'); // زرار قديم مبيلغيش الموافقة
  assert.equal((await ask('')).state, 'approved');
});

test('phone: nobody but the owner can approve', async (t) => {
  const { ask, press } = await start(t);
  await ask('x');
  assert.equal((await press('y', { secret: 'wrong' })).status, 403);
  await press('y', { from: 8 });
  assert.equal((await ask('')).state, 'waiting');
  await press('y', { m: 'CCCC-3333-DDDD-4444' }); // جهاز مطلبش
  assert.equal((await ask('', 'CCCC-3333-DDDD-4444')).state, 'none');
});

test('phone: rejected, limits, Telegram down and a relay that is not set up', async (t) => {
  const { ask, press, sent, phone, data, setIp } = await start(t);
  phone.down = true;
  await assert.rejects(ask('x'), /موصلش/);
  phone.down = false;
  assert.equal((await ask('')).state, 'none'); // ممكن يتبعت تاني
  await ask('x');
  await press('n');
  assert.equal((await ask('x')).state, 'rejected');
  data.get(`m:${machine}`).at -= 6 * 60000;
  assert.equal((await ask('x')).state, 'waiting');
  assert.equal(sent.filter((s) => s.method === 'sendMessage').length, 2);
  for (const n of [1, 2]) await ask('x', `AAAA-1111-BBBB-000${n}`);
  await assert.rejects(ask('x', 'AAAA-1111-BBBB-0009'), /طلبات كتير/);
  setIp('2.2.2.2');
  assert.equal((await ask('x', 'AAAA-1111-BBBB-0009')).state, 'waiting');
  await assert.rejects(ask('x', '0000-0000-0000-0000'), /موصلش/);
  const bare = await start(t, { LICENSE_KEY: '' });
  await assert.rejects(bare.ask('x'), /موصلش/);
  await assert.rejects(askPhone({ relay: 'https://relay.test', machine, fetch: async () => { throw new Error('net'); } }), /مفيش نت/);
});

test('phone setup: links only the person holding the code, then publishes, saves secrets and connects the bot', async () => {
  assert.throws(() => readKey('كلام', pub), /ناقص أو غلط/);
  const licenseKey = readKey(pem, pub);
  // نسخ ناقص سطر البداية والنهاية، أو في سطر واحد، أو بعلامات تنصيص، أو من ويندوز
  const bare = pem.split('\n')[1];
  for (const pasted of [bare, pem.replace(/\n/g, ' '), `"${pem.replace(/\n/g, '\\n')}"`, `\ufeff${pem.replace(/\n/g, '\r\n')}`, `${bare}\n-----END PRIVATE KEY-----`]) assert.equal(readKey(pasted, pub), licenseKey);
  assert.throws(() => readKey(bare.slice(0, 40), pub), /40 characters/);
  assert.throws(() => readKey(publicKey.export({ type: 'spki', format: 'pem' }), pub), /المفتاح العام/);
  assert.throws(() => readKey(pem), /مش بتاع/); // مفتاح تاني غير بتاع البرنامج
  const steps = [];
  let link = '';
  const fetch = async (url, o) => {
    const method = url.split('/').at(-1);
    const values = JSON.parse(o.body);
    steps.push([method, values]);
    const from = (id, text) => ({ update_id: id, message: { text, chat: { type: 'private' }, from: { id } } });
    const result = method === 'getMe' ? { username: 'jireh_bot' } : method === 'getUpdates' ? [from(1, '/start'), from(2, '/start wrong'), from(9, `/start ${link.split('=')[1]}`)] : true;
    return new Response(JSON.stringify({ ok: true, result }));
  };
  const secrets = {};
  await setup({ token: 'T', licenseKey, relay: 'https://relay.test', fetch, say() {}, open: (l) => { link = l; }, publish: () => steps.push(['publish']), secret: (k, v) => { secrets[k] = v; } });
  assert.equal(secrets.OWNER_ID, '9');
  assert.equal(secrets.LICENSE_KEY, licenseKey);
  const names = steps.map((s) => s[0]);
  assert.ok(names.indexOf('publish') < names.indexOf('setWebhook'));
  const hook = steps.find((s) => s[0] === 'setWebhook')[1];
  assert.equal(hook.url, 'https://relay.test/a/telegram');
  assert.equal(hook.secret_token, secrets.HOOK_SECRET);
  const { signLicense } = await import('../relay/activation.mjs');
  assert.ok(license.verify(await signLicense({ v: 1, shop: 'x', machine }, secrets.LICENSE_KEY), ids, { publicKey: pub }).ok);
});

test('phone setup from GitHub: a known owner needs no link, and nothing is published until they have pressed Start', async () => {
  const run = async (started) => {
    const steps = [];
    const fetch = async (url) => {
      const method = url.split('/').at(-1);
      steps.push(method);
      return new Response(JSON.stringify(method === 'getChat' && !started ? { ok: false, description: 'chat not found' } : { ok: true, result: {} }));
    };
    const done = setup({ token: 'T', owner: '7', licenseKey: 'K', relay: 'https://relay.test', fetch, say() {}, publish: () => steps.push('publish'), secret: (k, v) => steps.push(`${k}=${k === 'HOOK_SECRET' ? '' : v}`) });
    return { steps, done };
  };
  const bad = await run(false);
  await assert.rejects(bad.done, /Start/);
  assert.ok(!bad.steps.includes('publish'));
  const good = await run(true);
  await good.done;
  assert.deepEqual(good.steps, ['getMe', 'getChat', 'publish', 'BOT_TOKEN=T', 'OWNER_ID=7', 'HOOK_SECRET=', 'LICENSE_KEY=K', 'setWebhook', 'sendMessage']);
});

test('phone setup: the bot token is found inside a pasted BotFather message, and anything else is refused', () => {
  const token = `123456789:AAH${'x'.repeat(32)}`;
  for (const pasted of [token, ` ${token}\n`, `bot${token}`, `Use this token to access the HTTP API:\n${token}\nKeep your token secure`]) assert.equal(readToken(pasted), token);
  for (const wrong of ['', '@jireh_bot', '123456789', token.slice(0, 20)]) assert.throws(() => readToken(wrong), /not a bot token/);
});
