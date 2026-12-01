import test from "node:test";
import assert from "node:assert/strict";
import { alphaBBox, coverage, placeProduct, FORMATS, brightnessFactor, textOn, wrap, scenePrompt, meanLuma } from "../public/compose.js";

test("alphaBBox finds the opaque rectangle", () => {
  const w = 10, h = 8, a = new Uint8Array(w * h);
  for (let y = 2; y <= 5; y++) for (let x = 3; x <= 7; x++) a[y * w + x] = 255;
  assert.deepEqual(alphaBBox(a, w, h), { x: 3, y: 2, w: 5, h: 4 });
  assert.equal(alphaBBox(new Uint8Array(w * h), w, h), null);
});

test("coverage is the opaque share", () => {
  const a = new Uint8Array(100); a.fill(255, 0, 25);
  assert.equal(coverage(a), 0.25);
});

for (const fmt of Object.keys(FORMATS)) {
  test(`placeProduct keeps the product inside the ${fmt} canvas and under the text`, () => {
    const F = FORMATS[fmt];
    for (const box of [{ w: 100, h: 900 }, { w: 900, h: 100 }, { w: 400, h: 400 }]) {
      const top = F.h * 0.3;
      const p = placeProduct(box, fmt, top);
      assert.ok(p.x >= 0 && p.x + p.w <= F.w + 1e-6, "inside horizontally");
      assert.ok(p.y >= top - 1e-6, "below the text");
      assert.ok(Math.abs(p.y + p.h - F.product.baseY * F.h) < 1e-6, "sits on the base line");
      assert.ok(Math.abs(p.w / p.h - box.w / box.h) < 1e-9, "aspect ratio kept");
    }
  });
}

test("brightness match is gentle and bounded", () => {
  assert.equal(brightnessFactor(0.5, 0.5), 1);
  assert.equal(brightnessFactor(0.2, 1), 1.12);
  assert.equal(brightnessFactor(0.9, 0.0), 0.88);
  assert.ok(Math.abs(brightnessFactor(0.6, 0.66) - 0.62 / 0.6) < 1e-9);
});

test("meanLuma respects the mask", () => {
  const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]);
  assert.ok(Math.abs(meanLuma(rgba) - 0.5) < 1e-9);
  assert.ok(Math.abs(meanLuma(rgba, new Uint8Array([255, 0])) - 1) < 1e-9);
});

test("text colour on brand colour is readable", () => {
  assert.equal(textOn("#000000"), "#ffffff");
  assert.equal(textOn("#ffffff"), "#111111");
  assert.equal(textOn("#c2410c"), "#ffffff");
  assert.equal(textOn("#fde047"), "#111111");
});

test("wrap splits on width and never drops words", () => {
  const m = (t) => t.length * 10;
  assert.deepEqual(wrap("Made for slow mornings", 100, m), ["Made for", "slow", "mornings"]);
  assert.deepEqual(wrap("Supercalifragilistic", 50, m), ["Supercalifragilistic"]);
});

test("scene prompt asks for an empty surface and no text", () => {
  const p = scenePrompt("on a beach");
  assert.match(p, /on a beach/); assert.match(p, /no text/); assert.match(p, /nothing on the surface/);
});
