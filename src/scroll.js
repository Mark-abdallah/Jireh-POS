// السكرول بيمشي في أي حتة الماوس واقف عليها، من غير دوسة.
// المتصفح بيعمل ده لوحده لو تحت الماوس حاجة بتتسكرول. هنا الباقي: لو الماوس على حتة ثابتة (العنوان، حساب الأوردر، حوالين النافذة)
// أقرب منطقة بتتسكرول هي اللي بتتحرك
const canScroll = (el) => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY);

function areaOf(target) {
  for (let el = target; el && el !== document.body; el = el.parentElement) if (canScroll(el)) return null; // المتصفح هيسكرول لوحده
  for (const zone of ['.overlay', '.floating', '.ticket', '.side', '.content', '#root']) {
    const box = target.closest(zone);
    const inside = box && [...box.querySelectorAll('*')].filter((el) => el.clientHeight > 80 && canScroll(el));
    if (inside?.length) return inside.reduce((a, b) => (b.clientWidth * b.clientHeight > a.clientWidth * a.clientHeight ? b : a));
    if (zone === '.overlay' && box) return null; // نافذة مفتوحة: اللي وراها ميتحركش
  }
  return null;
}

export function scrollAnywhere() {
  document.addEventListener('wheel', (event) => {
    if (event.ctrlKey || event.shiftKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY) || !(event.target instanceof Element)) return;
    const area = areaOf(event.target);
    if (area) area.scrollTop += event.deltaY * [1, 40, area.clientHeight][event.deltaMode];
  }, { capture: true, passive: true });
}
