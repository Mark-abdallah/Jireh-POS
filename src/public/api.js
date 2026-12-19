export async function ask(name, args) {
  let reply;
  try {
    const response = await fetch('/api/public', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) });
    reply = await response.json();
  } catch {
    throw new Error('مفيش اتصال — اتأكد إنك على واي فاي المحل');
  }
  if (reply.error) throw new Error(reply.error);
  return reply.data;
}
