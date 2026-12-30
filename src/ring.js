// رنة أوردر الترابيزة: أطول وأعلى من بيب التنبيهات ونغمتها مختلفة، علشان الكاشير يعرفها من غير ما يبص
export const RINGS = { 1: 'جرس باب', 2: 'رنة تليفون', 3: 'نغمة صاعدة', 0: 'من غير رنة' };
// [التردد، يبدأ بعد كام ثانية، المدة]
const TUNES = {
  1: { wave: 'sine', gap: 1.1, times: 3, notes: [[988, 0, 0.5], [784, 0.35, 0.7]] },
  2: { wave: 'triangle', gap: 1.2, times: 3, notes: Array.from({ length: 12 }, (_, i) => [i % 2 ? 1175 : 1480, i * 0.06, 0.07]) },
  // نداء الويتر: دقتين قصيرين، مختلفة عن رنة الأوردر
  waiter: { wave: 'square', gap: 0.8, times: 3, notes: [[1319, 0, 0.09], [1319, 0.16, 0.09], [1760, 0.32, 0.18]] },
  3: { wave: 'triangle', gap: 0.9, times: 3, notes: [[523, 0, 0.2], [659, 0.15, 0.2], [784, 0.3, 0.2], [1047, 0.45, 0.4]] },
};
// المتصفح على الموبايل بيسمح بالصوت بعد أول لمسة، فبنستخدم نفس القناة ونفتحها مع اللمس
let audio = null;
const phone = !window.pos || window.pos.remote;
const channel = () => { audio ??= new AudioContext(); audio.resume(); return audio; };
// جهاز الكاشير: القناة بتنام أول ما الرنة تخلص، علشان نظام الصوت ميفضلش شغال على الفاضي طول اليوم
let sleep = null;
const sleepAfter = (seconds) => {
  if (phone) return;
  clearTimeout(sleep);
  sleep = setTimeout(() => audio.suspend(), seconds * 1000);
};
if (phone) window.addEventListener('pointerdown', () => { try { channel(); } catch { /* مفيش صوت */ } });

export function playRing(kind = '1') {
  const tune = TUNES[kind];
  if (!tune) return;
  try {
    channel();
    sleepAfter(tune.times * tune.gap + 2);
    for (let n = 0; n < tune.times; n += 1) {
      for (const [frequency, at, length] of tune.notes) {
        const start = audio.currentTime + 0.05 + n * tune.gap + at;
        const tone = audio.createOscillator();
        const volume = audio.createGain();
        tone.type = tune.wave;
        tone.frequency.value = frequency;
        volume.gain.setValueAtTime(0.0001, start);
        volume.gain.exponentialRampToValueAtTime(0.6, start + 0.015);
        volume.gain.exponentialRampToValueAtTime(0.0001, start + length);
        tone.connect(volume).connect(audio.destination);
        tone.start(start);
        tone.stop(start + length + 0.02);
      }
    }
  } catch { /* مفيش صوت */ }
}
