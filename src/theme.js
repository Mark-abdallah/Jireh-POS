// هوية المحل: الألوان بتتاخد من الشعار، وبتتحط في متغيرات CSS فالبرنامج كله بيتلوّن بيها

const hsl = (h, s, l) => {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};

function toHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255; const g = ((n >> 8) & 255) / 255; const b = (n & 255) / 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

// من اللون الأساسي (ولون القائمة لو اتحدد) بنطلع باقي الألوان: خلفية فاتحة من نفس الدرجة، وقائمة غامقة، وخطوط وكلام هادي
export function paletteFrom(brand, side) {
  const [h, s0] = toHsl(brand);
  const s = Math.max(s0, 30);
  const [bh, bs, bl] = toHsl(brand);
  return {
    brand: hsl(bh, Math.max(bs, 35), Math.min(Math.max(bl, 28), 46)),
    side: side || hsl(h, Math.min(s * 0.45, 35), 14),
    sideInk: hsl(h, 30, 92),
    bg: hsl(h, Math.min(s * 0.5, 40), 96),
    card: hsl(h, 60, 99),
    soft: hsl(h, Math.min(s * 0.45, 35), 90),
    line: hsl(h, Math.min(s * 0.3, 25), 77),
    muted: hsl(h, 15, 44),
    ink: hsl(h, 25, 17),
    inkSoft: hsl(h, 20, 30),
  };
}

// اللون الغالب في الشعار: بنتجاهل الأبيض والأسود والرمادي والشفاف، ونجمّع الباقي بالدرجة
export function brandColorOf(dataUrl) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const size = 80;
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0, size, size);
      const px = ctx.getImageData(0, 0, size, size).data;
      const buckets = new Map();
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] < 128) continue;
        const hex = `#${[px[i], px[i + 1], px[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
        const [h, s, l] = toHsl(hex);
        if (s < 22 || l < 12 || l > 90) continue;
        const key = Math.round(h / 15);
        const b = buckets.get(key) || { weight: 0, r: 0, g: 0, bl: 0, n: 0 };
        const w = s / 100;
        b.weight += w; b.r += px[i]; b.g += px[i + 1]; b.bl += px[i + 2]; b.n += 1;
        buckets.set(key, b);
      }
      const best = [...buckets.values()].sort((a, b) => b.weight - a.weight)[0];
      if (!best) return resolve(null);
      resolve(`#${[best.r, best.g, best.bl].map((v) => Math.round(v / best.n).toString(16).padStart(2, '0')).join('')}`);
    };
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

const VARS = { brand: '--brand', side: '--side', sideInk: '--side-ink', bg: '--bg', card: '--card', soft: '--soft', line: '--line', muted: '--muted', ink: '--ink', inkSoft: '--ink-soft' };

// theme محفوظ في الإعدادات: { brand, side } — الباقي بيتحسب
export function applyTheme(theme) {
  const root = document.documentElement.style;
  if (!theme?.brand) {
    Object.values(VARS).forEach((v) => root.removeProperty(v));
    return;
  }
  const palette = paletteFrom(theme.brand, theme.side);
  for (const [key, cssVar] of Object.entries(VARS)) root.setProperty(cssVar, palette[key]);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', palette.brand);
}

export const parseTheme = (raw) => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } };

// شيل الخلفية اللي حوالين الشعار (من الأطراف لجوه، زي أداة "الممحاة السحرية")، فالشعار يقعد على ألوان البرنامج.
// الأبيض اللي جوه الشكل نفسه (مقفول عليه) بيفضل زي ما هو
export function removeBackground(dataUrl, tolerance = 42) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const w = image.width; const h = image.height;
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, w, h);
      const px = data.data;
      const corners = [0, w - 1, (h - 1) * w, h * w - 1];
      // لو الأركان شفافة أصلاً أو مختلفة عن بعض: مفيش خلفية واضحة نشيلها
      if (corners.some((c) => px[c * 4 + 3] < 200)) return resolve(dataUrl);
      const bg = [0, 1, 2].map((k) => corners.reduce((s, c) => s + px[c * 4 + k], 0) / 4);
      if (corners.some((c) => Math.hypot(px[c * 4] - bg[0], px[c * 4 + 1] - bg[1], px[c * 4 + 2] - bg[2]) > tolerance)) return resolve(dataUrl);
      const close = (p) => Math.hypot(px[p * 4] - bg[0], px[p * 4 + 1] - bg[1], px[p * 4 + 2] - bg[2]);
      const seen = new Uint8Array(w * h);
      const stack = [...corners];
      let removed = 0;
      while (stack.length) {
        const p = stack.pop();
        if (seen[p]) continue;
        seen[p] = 1;
        const d = close(p);
        if (d > tolerance) continue;
        // الحواف بتبقى شفافة بالتدريج علشان متطلعش مسننة
        px[p * 4 + 3] = Math.min(px[p * 4 + 3], Math.round(255 * Math.max(0, (d - tolerance / 2) / (tolerance / 2))));
        removed++;
        const x = p % w;
        if (x > 0) stack.push(p - 1);
        if (x < w - 1) stack.push(p + 1);
        if (p >= w) stack.push(p - w);
        if (p < w * (h - 1)) stack.push(p + w);
      }
      // لو الخلفية دي كانت أغلب الصورة (صورة فوتوغرافية مثلاً) بنسيبها زي ما هي
      if (removed > w * h * 0.97) return resolve(dataUrl);
      ctx.putImageData(data, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => resolve(dataUrl);
    image.src = dataUrl;
  });
}
