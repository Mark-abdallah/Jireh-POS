// تحويل صورة الشعار لخطوط (حدود الأشكال اللي فيها) علشان تترسم قدامك في الشاشة الافتتاحية.
// الطريقة: نفصل الشعار عن الخلفية، ونمشي على حدود كل شكل (marching squares)، ونبسّط الخطوط.
// لو الصورة صورة فوتوغرافية أو مفيهاش أشكال واضحة بنرجّع null وبتظهر حركة بسيطة بدالها.

const SIZE = 240;
const cache = new Map();

function load(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

// تبسيط الخط (Ramer–Douglas–Peucker)
function simplify(points, epsilon) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  // الشكل المقفول أوله هو آخره: المسافة بتتقاس من النقطة نفسها
  const len = Math.hypot(bx - ax, by - ay);
  let far = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = len < 1e-9 ? Math.hypot(px - ax, py - ay) : Math.abs((by - ay) * px - (bx - ax) * py + bx * ay - by * ax) / len;
    if (d > far) { far = d; index = i; }
  }
  if (far <= epsilon) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, index + 1), epsilon).slice(0, -1), ...simplify(points.slice(index), epsilon)];
}

// كل حالة من الـ 16 بتدي أنهي حروف الخلية اللي الحد بيعدي بيها: t r b l
const CASES = [[], [['l', 'b']], [['b', 'r']], [['l', 'r']], [['t', 'r']], [['l', 't'], ['b', 'r']], [['t', 'b']], [['l', 't']],
  [['l', 't']], [['t', 'b']], [['t', 'r'], ['l', 'b']], [['t', 'r']], [['l', 'r']], [['b', 'r']], [['l', 'b']], []];

export async function traceLogo(src) {
  if (!src) return null;
  if (cache.has(src)) return cache.get(src);
  let result = null;
  try {
    const image = await load(src);
    const scale = SIZE / Math.max(image.width, image.height);
    const w = Math.max(8, Math.round(image.width * scale));
    const h = Math.max(8, Math.round(image.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const at = (x, y) => (y * w + x) * 4;

    // الخلفية: لون الأركان (أو شفافة)
    const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)];
    const transparent = corners.filter((i) => px[i + 3] < 128).length >= 2;
    const bg = [0, 1, 2].map((c) => corners.reduce((s, i) => s + px[i + c], 0) / 4);
    const fg = (x, y) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return false;
      const i = at(x, y);
      if (px[i + 3] < 128) return false;
      if (transparent) return true;
      return Math.hypot(px[i] - bg[0], px[i + 1] - bg[1], px[i + 2] - bg[2]) > 70;
    };

    // marching squares: الإحداثيات مضروبة في 2 علشان نصّ الخلية يبقى رقم صحيح
    const edge = (x, y, side) => ({ t: [2 * x + 1, 2 * y], r: [2 * x + 2, 2 * y + 1], b: [2 * x + 1, 2 * y + 2], l: [2 * x, 2 * y + 1] }[side]);
    const links = new Map();
    const key = (p) => `${p[0]},${p[1]}`;
    const link = (a, b) => {
      for (const [p, q] of [[a, b], [b, a]]) {
        if (!links.has(key(p))) links.set(key(p), { p, next: [] });
        links.get(key(p)).next.push(q);
      }
    };
    for (let y = -1; y < h; y++) {
      for (let x = -1; x < w; x++) {
        const code = (fg(x, y) ? 8 : 0) | (fg(x + 1, y) ? 4 : 0) | (fg(x + 1, y + 1) ? 2 : 0) | (fg(x, y + 1) ? 1 : 0);
        for (const [a, b] of CASES[code]) link(edge(x, y, a), edge(x, y, b));
      }
    }

    // نوصّل القطع ببعض لخطوط متصلة
    const used = new Set();
    const lines = [];
    for (const start of links.values()) {
      for (const first of start.next) {
        const id = `${key(start.p)}>${key(first)}`;
        if (used.has(id)) continue;
        const line = [start.p];
        let prev = start.p;
        let cur = first;
        used.add(id); used.add(`${key(first)}>${key(start.p)}`);
        for (let guard = 0; guard < 20000; guard++) {
          line.push(cur);
          const node = links.get(key(cur));
          const nxt = node.next.find((q) => !used.has(`${key(cur)}>${key(q)}`) && key(q) !== key(prev)) || node.next.find((q) => !used.has(`${key(cur)}>${key(q)}`));
          if (!nxt) break;
          used.add(`${key(cur)}>${key(nxt)}`); used.add(`${key(nxt)}>${key(cur)}`);
          prev = cur; cur = nxt;
        }
        lines.push(line);
      }
    }

    // نشيل النقط الصغيرة (دوشة) ونبسّط
    const paths = lines
      .map((line) => simplify(line.map(([x, y]) => [x / 2, y / 2]), 0.6))
      .filter((line) => {
        let len = 0;
        for (let i = 1; i < line.length; i++) len += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
        line.len = len;
        return len > 6;
      });
    // صورة فوتوغرافية أو مفيهاش شكل واضح: مش مناسبة للرسم
    const total = paths.reduce((s, l) => s + l.len, 0);
    if (!paths.length || paths.length > 350 || total > w * h * 0.5) {
      result = null;
    } else {
      // لون كل خط من لون الشكل نفسه
      // أقوى لون حوالين الخط (جوه الشكل مش على حافته الباهتة)
      const colorAt = ([x, y]) => {
        let best = null; let far = -1;
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const xx = Math.floor(x) + dx; const yy = Math.floor(y) + dy;
            if (!fg(xx, yy)) continue;
            const i = at(xx, yy);
            const d = transparent ? 255 - (px[i] + px[i + 1] + px[i + 2]) / 3 + px[i + 3] : Math.hypot(px[i] - bg[0], px[i + 1] - bg[1], px[i + 2] - bg[2]);
            if (d > far) { far = d; best = i; }
          }
        }
        return best === null ? 'currentColor' : `rgb(${px[best]} ${px[best + 1]} ${px[best + 2]})`;
      };
      result = {
        w,
        h,
        paths: paths
          .sort((a, b) => a[0][0] - b[0][0])
          .map((line) => ({ d: `M${line.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`, color: colorAt(line[Math.floor(line.length / 2)]) })),
      };
    }
  } catch {
    result = null;
  }
  cache.set(src, result);
  return result;
}

// تقسيم الشعار لأجزائه المنفصلة، وكل جزء بياخد حركة زي لوجو Jireh القديم:
// الخطوط الرفيعة (أشعة، أقواس) بتترسم وتعيد، الأجزاء الطويلة الرفيعة (فرع) بتتهز، والباقي (الكلام) بيطلع لفوق
const splitCache = new Map();
export async function splitLogo(src) {
  if (!src) return null;
  if (splitCache.has(src)) return splitCache.get(src);
  let result = null;
  try {
    const image = await load(src);
    const w = image.width; const h = image.height;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const px = ctx.getImageData(0, 0, w, h).data;
    const corners = [0, w - 1, (h - 1) * w, h * w - 1];
    const transparent = corners.some((c) => px[c * 4 + 3] < 128);
    const bg = [0, 1, 2].map((k) => corners.reduce((s, c) => s + px[c * 4 + k], 0) / 4);
    const fg = (p) => px[p * 4 + 3] >= 60 && (transparent || Math.hypot(px[p * 4] - bg[0], px[p * 4 + 1] - bg[1], px[p * 4 + 2] - bg[2]) > 40);
    const label = new Int32Array(w * h).fill(-1);
    const comps = [];
    const cx = w / 2; const cy = h / 2;
    for (let start = 0; start < w * h; start++) {
      if (label[start] !== -1 || !fg(start)) continue;
      const id = comps.length;
      const c = { pixels: [], x0: w, y0: h, x1: 0, y1: 0, near: start, nearD: Infinity };
      const stack = [start]; label[start] = id;
      while (stack.length) {
        const p = stack.pop();
        c.pixels.push(p);
        const x = p % w; const y = (p - x) / w;
        if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        const d = Math.hypot(x - cx, y - h);
        if (d < c.nearD) { c.nearD = d; c.near = p; }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (label[q] === -1 && fg(q)) { label[q] = id; stack.push(q); }
        }
      }
      comps.push(c);
    }
    const total = comps.reduce((s, c) => s + c.pixels.length, 0);
    const big = comps.filter((c) => c.pixels.length >= total * 0.004);
    // صورة فوتوغرافية (جزء واحد بيغطي كل حاجة) أو مفتتة جداً: مش مناسبة
    if (!big.length || big.length > 90 || (big.length === 1 && big[0].pixels.length > w * h * 0.6)) throw new Error('unsuitable');
    const cut = (list, x0, y0, x1, y1) => {
      const cw = x1 - x0 + 1; const ch = y1 - y0 + 1;
      const out = document.createElement('canvas');
      out.width = cw; out.height = ch;
      const octx = out.getContext('2d');
      const data = octx.createImageData(cw, ch);
      for (const c of list) for (const p of c.pixels) {
        const x = p % w; const y = (p - x) / w;
        const o = ((y - y0) * cw + (x - x0)) * 4;
        data.data.set(px.subarray(p * 4, p * 4 + 4), o);
      }
      octx.putImageData(data, 0, 0);
      return out.toDataURL('image/png');
    };
    const pct = (v, of) => +(v / of * 100).toFixed(3);
    const parts = big.map((c) => {
      const bw = c.x1 - c.x0 + 1; const bh = c.y1 - c.y0 + 1;
      const fill = c.pixels.length / (bw * bh);
      let kind = 'rise';
      if (bh > h * 0.4 && bw < w * 0.3 && fill < 0.5) kind = 'sway';
      else if (fill < 0.35 && c.pixels.length < total * 0.06) kind = 'draw';
      const nx = c.near % w; const ny = (c.near - nx) / w;
      return { kind, src: cut([c], c.x0, c.y0, c.x1, c.y1), left: pct(c.x0, w), top: pct(c.y0, h), width: pct(bw, w), height: pct(bh, h), ox: pct(nx - c.x0, bw), oy: pct(ny - c.y0, bh), cy: (c.y0 + c.y1) / 2 / h, cx: (c.x0 + c.x1) / 2 / w };
    });
    const small = comps.filter((c) => c.pixels.length < total * 0.004);
    if (small.length) parts.push({ kind: 'rise', src: cut(small, 0, 0, w - 1, h - 1), left: 0, top: 0, width: 100, height: 100, ox: 50, oy: 50, cy: 0.9, cx: 0.5 });
    // ترتيب الرسم: الخطوط من الشمال لليمين حوالين المركز، والطلوع من فوق لتحت
    let draw = 0;
    parts.filter((p) => p.kind === 'draw').sort((a, b) => a.cx - b.cx).forEach((p) => { p.i = draw++; });
    let leaf = 0;
    parts.filter((p) => p.kind === 'sway').forEach((p) => { p.i = leaf++; });
    parts.filter((p) => p.kind === 'rise').forEach((p) => { p.delay = +(0.25 + p.cy * 0.4).toFixed(2); });
    result = { w, h, parts };
  } catch {
    result = null;
  }
  splitCache.set(src, result);
  return result;
}
