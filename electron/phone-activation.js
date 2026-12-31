// طلب التفعيل من موبايل صاحب البرنامج، عن طريق الوسيط (relay/activation.mjs)
const refuse = (message) => { throw Object.assign(new Error(message), { userMessage: message }); };

// بيرجع { state: none | waiting | rejected | approved, key }
async function askPhone({ relay, machine, name = '', fetch = globalThis.fetch }) {
  let r;
  try {
    r = await fetch(`${relay.replace(/\/+$/, '')}/a/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ machine, name }), signal: AbortSignal.timeout(20000) });
  } catch { refuse('مفيش نت على الجهاز ده دلوقتي — اتأكد من النت وجرّب تاني'); }
  if (r.status === 429) refuse('طلبات كتير — جرّب كمان ساعة');
  if (!r.ok) refuse('طلب التفعيل موصلش — جرّب تاني، أو ابعت كود الجهاز بنفسك');
  try { return await r.json(); } catch { return refuse('طلب التفعيل موصلش — جرّب تاني، أو ابعت كود الجهاز بنفسك'); }
}
module.exports = { askPhone };
