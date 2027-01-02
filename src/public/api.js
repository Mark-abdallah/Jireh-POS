// كود الترابيزة اللي بيفتح من الباقة فيه رقم الكافيه عند الوسيط (c)، والتاني على واي فاي الكافيه
const cafe = new URLSearchParams(location.search).get('c') || '';
export const online = /^[a-f0-9]{32}$/.test(cafe);
export const endpoint = online ? `/g/${cafe}` : '/api/public';

export async function ask(name, args) {
  let reply;
  try {
    const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) });
    reply = await response.json();
  } catch {
    throw new Error(online ? 'مفيش نت على الموبايل — جرب تاني أو نادي الويتر' : 'مفيش اتصال — اتأكد إنك على واي فاي الكافيه');
  }
  if (reply.offline || reply.closed) throw new Error('الطلب من الموبايل متوقف دلوقتي — نادي الويتر');
  if (reply.unknown) throw new Error('مش متأكدين إن الطلب وصل — اسأل الويتر قبل ما تطلب تاني');
  if (reply.error || !('data' in reply)) throw new Error(/[\u0621-\u064A]/.test(reply.error || '') ? reply.error : 'الخدمة مش متاحة دلوقتي — نادي الويتر');
  return reply.data;
}
