// رسمة لوجو Jireh (SVG) في مكان واحد: البرنامج بيرسمها، وبتتكتب في الصفحة نفسها وقت البناء (hello.config.mjs)
const RAYS = [-150, -120, -90, -60, -30];
const LEAVES = [[0, 150], [1, 138], [0, 126], [1, 114], [0, 102], [1, 90]];
const CX = 128;
const CY = 118;
const at = (angle, r) => { const a = (angle * Math.PI) / 180; return [CX + Math.cos(a) * r, CY + Math.sin(a) * r].map((n) => Math.round(n * 100) / 100); };

export const VIEW = '20 30 260 170';
export const art = (tagline = true) => [
  '<g class="rays" stroke="#97432a" stroke-width="3.2" stroke-linecap="round">',
  ...RAYS.map((a, i) => { const [x1, y1] = at(a, 52); const [x2, y2] = at(a, 80); return `<line style="--i:${i}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; }),
  '</g>',
  `<path class="arc" d="M${CX - 44},${CY} A44,44 0 0 1 ${CX + 44},${CY}" fill="none" stroke="#97432a" stroke-width="3.5" stroke-linecap="round"/>`,
  '<g class="sprig" stroke="#5d6b3a" fill="#5d6b3a"><path d="M62 172 C60 140 58 112 62 84" fill="none" stroke-width="2.4" stroke-linecap="round"/>',
  ...LEAVES.map(([side, y], i) => `<ellipse style="--i:${i}" cx="${side ? 70 : 53}" cy="${y}" rx="8" ry="3.4" transform="rotate(${side ? -35 : 35} ${side ? 70 : 53} ${y})" stroke="none"/>`),
  '</g>',
  '<text class="word" x="160" y="168" text-anchor="middle" fill="#97432a" font-family="Didot, \'Bodoni MT\', Georgia, serif" font-size="66" font-weight="500">Jireh</text>',
  tagline ? '<text class="tag" x="160" y="192" text-anchor="middle" fill="#3a2a1f" font-family="\'Segoe UI\', sans-serif" font-size="10.5" letter-spacing="3.2">PURE . FRESH . HONEST</text>' : '',
].join('');
