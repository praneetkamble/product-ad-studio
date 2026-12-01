// Pure helpers (no DOM), shared by the page and the Node tests.

export const STYLES = {
  marble: "on a white marble countertop, soft morning window light, minimal, airy, beige tones",
  cafe: "on a rustic wooden cafe table, warm golden hour light, blurred cozy cafe in the background",
  diwali: "on a festive table with glowing diyas, marigold flowers and warm bokeh lights, Diwali celebration",
  beach: "on smooth sand at a sunny beach, turquoise sea and clear sky, bright summer light",
  studio: "on a pastel podium in a clean photo studio, soft pink and peach backdrop, soft shadows",
  nature: "on a mossy stone in a lush green forest, dappled sunlight, fresh and natural",
};

// Prompt for the background only: the product itself is pasted on top later, so ask for an empty surface.
export function scenePrompt(scene) {
  return `empty product photography background, ${scene}, nothing on the surface in the center, ` +
    `space for a product in the lower middle, professional advertising photo, high detail, no text, no people`;
}

export const FORMATS = {
  post: { w: 1080, h: 1080, product: { maxW: 0.6, maxH: 0.52, baseY: 0.83 }, headY: 0.1 },
  story: { w: 1080, h: 1920, product: { maxW: 0.7, maxH: 0.42, baseY: 0.78 }, headY: 0.1 },
};

// Bounding box of pixels whose alpha is above `thr` (alpha array is width*height, 0-255).
export function alphaBBox(alpha, width, height, thr = 128) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (alpha[row + x] > thr) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// Share of the image the product covers (used to warn when the cut-out probably failed).
export function coverage(alpha, thr = 128) {
  let n = 0;
  for (let i = 0; i < alpha.length; i++) if (alpha[i] > thr) n++;
  return n / alpha.length;
}

// Scale and position the product inside the ad, keeping its aspect ratio. `top` is where the text block
// ends: the product must fit between it and its base line, so it never covers the headline or the offer.
export function placeProduct(box, fmt, top = 0) {
  const F = FORMATS[fmt], p = F.product;
  const room = Math.min(p.maxH * F.h, p.baseY * F.h - top);
  const s = Math.min((p.maxW * F.w) / box.w, room / box.h);
  const w = box.w * s, h = box.h * s;
  return { x: (F.w - w) / 2, y: p.baseY * F.h - h, w, h, scale: s };
}

// Relative luminance (0-1) of an RGBA pixel array, optionally only where mask alpha is high.
export function meanLuma(rgba, alpha = null) {
  let sum = 0, n = 0;
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    if (alpha && alpha[j] < 128) continue;
    sum += (0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2]) / 255; n++;
  }
  return n ? sum / n : 0.5;
}

// Gentle brightness match: move the product a third of the way towards the scene, never more than ±12%.
export function brightnessFactor(productLuma, sceneLuma) {
  if (productLuma <= 0) return 1;
  const target = productLuma + (sceneLuma - productLuma) / 3;
  return Math.min(1.12, Math.max(0.88, target / productLuma));
}

// Black or white text, whichever reads better on a colour (WCAG contrast).
export function textOn(hex) {
  const c = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? "#ffffff" : "#111111";
}

// Split a headline into lines that fit `maxWidth`, using a measure(text) function.
export function wrap(text, maxWidth, measure) {
  const words = text.trim().split(/\s+/), lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (measure(t) <= maxWidth || !line) line = t; else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}
