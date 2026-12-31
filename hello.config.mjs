// اللوجو وحركته مكتوبين جوه index.html نفسها: بيظهر أول ما الصفحة تفتح وقبل ما باقي البرنامج ينزل.
// src/hello.js بيستنى رسمه يكمل وبعدين يفتح الصفحة
import { VIEW, art } from './src/logo-art.js';

// الموبايلات القديمة (آيفون iOS 13 وطالع) لازم تفتح صفحة الزبون والموظفين
export const target = { target: ['es2019', 'chrome80', 'safari13', 'firefox78'], cssTarget: ['chrome90', 'safari14.1', 'firefox90'] };

const css = `
#hello{position:fixed;top:0;left:0;right:0;bottom:0;z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#f8f4ea;transition:opacity .28s ease-out}
#hello.bye{opacity:0;pointer-events:none}
#hello svg{width:340px;max-width:76vw;height:auto;overflow:visible}
#hello .arc{stroke-dasharray:140;animation:h-arc .7s ease-out both}
#hello .rays line{stroke-dasharray:30;animation:h-ray .4s ease-out both;animation-delay:calc(.45s + var(--i) * .11s)}
#hello .sprig ellipse{animation:h-in .35s ease-out both;animation-delay:calc(.25s + var(--i) * .11s)}
#hello .word{animation:h-up .6s .2s ease-out both}
#hello .tag{animation:h-up .55s .7s ease-out both}
#hello .bar{width:140px;height:4px;margin-top:18px;border-radius:4px;background:#ede3d2;overflow:hidden;animation:h-in .3s 1.9s ease-out both}
#hello .bar i{display:block;width:40%;height:100%;border-radius:4px;background:#97432a;animation:h-bar 1.1s ease-in-out infinite}
#hello p{margin:16px 0 0;text-align:center;font:15px/1.6 'Segoe UI',Tahoma,sans-serif;color:#6b5a4d;animation:h-in .3s 12s ease-out both}
@keyframes h-arc{from{stroke-dashoffset:140}to{stroke-dashoffset:0}}
@keyframes h-ray{from{stroke-dashoffset:30;opacity:0}to{stroke-dashoffset:0;opacity:1}}
@keyframes h-in{from{opacity:0}to{opacity:1}}
@keyframes h-up{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes h-bar{from{transform:translateX(-120%)}to{transform:translateX(260%)}}
@media (prefers-reduced-motion:reduce){#hello svg *{animation:none}}`.replace(/\n/g, '');

const box = `<style>${css}</style>
    <div id="hello" dir="ltr"><svg viewBox="${VIEW}" role="img" aria-label="Jireh">${art()}</svg><div class="bar"><i></i></div><p data-keep="1">النت بطيء، ثواني ونفتح<br>Slow connection, one moment please</p></div>`;

export default () => ({
  name: 'hello',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      // ملف الشكل بعد اللوجو، علشان الصفحة متستناهوش قبل ما ترسم
      const sheets = html.match(/\s*<link rel="stylesheet"[^>]*>/g) || [];
      return sheets.reduce((page, tag) => page.replace(tag, ''), html)
        .replace(/<body>/, `<body>\n    ${box}`)
        .replace(/\s*<\/body>/, `${sheets.map((s) => `\n    ${s.trim()}`).join('')}\n  </body>`);
    },
  },
});
