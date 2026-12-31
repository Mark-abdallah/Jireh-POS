// اللوجو اللي في index.html: بيفضل لحد ما يترسم كامل والصفحة تبقى جاهزة، وبعدين يختفي
const box = document.getElementById('hello');
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
let closing = null;

export function opened() {
  if (!box) return Promise.resolve();
  closing = closing || (async () => {
    const logo = box.querySelector('svg');
    const drawing = logo.getAnimations ? logo.getAnimations({ subtree: true }) : [];
    // الحد الأقصى للانتظار لو الموبايل وقّف الحركة
    await Promise.race([drawing.length ? Promise.all(drawing.map((a) => a.finished.catch(() => {}))) : wait(1400), wait(2600)]);
    await wait(380); // اللوجو كامل قدام العين لحظة
    box.classList.add('bye');
    await wait(300);
    box.remove();
  })();
  return closing;
}
