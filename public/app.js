import { STYLES, scenePrompt, FORMATS, alphaBBox, coverage, placeProduct, meanLuma, brightnessFactor, textOn, wrap } from "./compose.js";

const TF = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.1";
const MODEL_ID = "studioludens/birefnet-lite-512";
const $ = (s) => document.querySelector(s);
const SAMPLES = ["perfume", "mug", "sneakers"];

// ---------- state ----------
let photo = null;        // HTMLImageElement of the current product photo
let cut = null;          // { canvas (product with alpha, cropped), luma } for the current photo
let scene = STYLES.marble, sceneKey = "marble", seed = 1;
let lastBg = null;       // { img, prompt, seed, ai:boolean } so changing text doesn't repaint the scene
let segmenter = null;

// ---------- UI setup ----------
$("#samples").innerHTML = SAMPLES.map((s, i) => `<button type="button" data-s="${s}" class="${i ? "" : "on"}" aria-label="${s}"><img src="samples/${s}.jpg" alt="${s} sample"></button>`).join("");
$("#styles").innerHTML = Object.keys(STYLES).map((k) => `<button type="button" data-k="${k}" class="${k === sceneKey ? "on" : ""}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("");
const loadImg = (src) => new Promise((res, rej) => { const im = new Image(); im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = () => rej(new Error("image failed to load")); im.src = src; });

async function setPhoto(src) { photo = await loadImg(src); cut = null; }
$("#samples").addEventListener("click", async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  document.querySelectorAll("#samples button").forEach((x) => x.classList.toggle("on", x === b));
  await setPhoto(`samples/${b.dataset.s}.jpg`);
});
$("#file").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  document.querySelectorAll("#samples button").forEach((x) => x.classList.remove("on"));
  await setPhoto(URL.createObjectURL(f));
});
$("#styles").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  document.querySelectorAll("#styles button").forEach((x) => x.classList.toggle("on", x === b));
  sceneKey = b.dataset.k; scene = STYLES[sceneKey]; $("#custom").value = ""; lastBg = null;
});
$("#custom").addEventListener("input", () => { lastBg = null; document.querySelectorAll("#styles button").forEach((x) => x.classList.remove("on")); });
$("#useAI").addEventListener("change", () => { lastBg = null; });
$("#format").addEventListener("change", () => { lastBg = null; });
["brand", "headline", "offer", "cta", "color"].forEach((id) => $("#" + id).addEventListener("input", () => { if (cut && lastBg) compose(); }));

// ---------- step display ----------
function step(name, state, text = "") {
  const li = document.querySelector(`#steps li[data-s="${name}"]`);
  li.className = state; li.querySelector("span").textContent = text;
}
const busy = (t) => { $("#busy").textContent = t || ""; $("#busy").classList.toggle("on", !!t); };
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;

// ---------- 1. cut-out (BiRefNet-lite, in the browser) ----------
async function cutOut() {
  if (cut) return cut;
  step("cut", "run", "loading model…");
  const t0 = performance.now();
  const { AutoModel, AutoProcessor, RawImage } = await import(TF);
  if (!segmenter) {
    const device = navigator.gpu ? "webgpu" : "wasm";
    let model;
    try { model = await AutoModel.from_pretrained(MODEL_ID, { dtype: "fp16", device }); }
    catch { model = await AutoModel.from_pretrained(MODEL_ID, { dtype: "fp16", device: "wasm" }); }
    segmenter = { model, proc: await AutoProcessor.from_pretrained(MODEL_ID) };
  }
  step("cut", "run", "cutting out…");
  const t1 = performance.now();
  const c = document.createElement("canvas"); c.width = photo.naturalWidth; c.height = photo.naturalHeight;
  const cx = c.getContext("2d", { willReadFrequently: true }); cx.drawImage(photo, 0, 0);
  const raw = new RawImage(cx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, 4).rgb();
  const { pixel_values } = await segmenter.proc(raw);
  const out = await segmenter.model({ input_image: pixel_values });
  const mask = await RawImage.fromTensor(out[Object.keys(out)[0]][0].sigmoid().mul(255).to("uint8")).resize(c.width, c.height);
  const alpha = mask.data; // 1 channel
  const img = cx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < alpha.length; i++) img.data[i * 4 + 3] = alpha[i];
  cx.putImageData(img, 0, 0);
  const box = alphaBBox(alpha, c.width, c.height);
  const cov = coverage(alpha);
  if (!box || cov < 0.01) throw new Error("couldn't find a product in this photo");
  const pc = document.createElement("canvas"); pc.width = box.w; pc.height = box.h;
  pc.getContext("2d").drawImage(c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  cut = { canvas: pc, box, luma: meanLuma(img.data, alpha), coverage: cov };
  step("cut", "ok", `${secs(performance.now() - t1)}${t1 - t0 > 500 ? ` (+ ${secs(t1 - t0)} model load)` : ""}`);
  window.__timings = { ...(window.__timings || {}), cutMs: performance.now() - t1, loadMs: t1 - t0 };
  return cut;
}

// ---------- 2. scene ----------
function studioBackdrop(F) {
  const c = document.createElement("canvas"); c.width = F.w; c.height = F.h;
  const x = c.getContext("2d");
  const col = $("#color").value;
  const g = x.createLinearGradient(0, 0, 0, F.h);
  g.addColorStop(0, "#fbf7f1"); g.addColorStop(0.62, "#efe6da"); g.addColorStop(1, "#e2d6c6");
  x.fillStyle = g; x.fillRect(0, 0, F.w, F.h);
  x.globalAlpha = 0.18; x.fillStyle = col;
  x.beginPath(); x.arc(F.w * 0.5, F.h * 0.55, F.w * 0.42, 0, Math.PI * 2); x.fill();
  x.globalAlpha = 1;
  return c;
}

async function background(F) {
  const custom = $("#custom").value.trim();
  const prompt = scenePrompt(custom || scene);
  if (lastBg && lastBg.seed === seed && lastBg.prompt === prompt && lastBg.fmt === F) return lastBg;
  const t0 = performance.now();
  if ($("#useAI").checked) {
    step("bg", "run", "painting…");
    // ask for a slightly taller image and crop the bottom strip, where the free tier puts its logo
    const extra = Math.round(F.h * 0.06);
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${F.w}&height=${F.h + extra}&seed=${seed}&nologo=true`;
    try {
      const img = await Promise.race([loadImg(url), new Promise((_, rej) => setTimeout(() => rej(new Error("timed out after 90 s")), 90000))]);
      lastBg = { img, prompt, seed, fmt: F, ai: true, crop: extra * (img.naturalHeight / (F.h + extra)) };
      step("bg", "ok", secs(performance.now() - t0));
      window.__timings = { ...(window.__timings || {}), bgMs: performance.now() - t0, bgAI: true };
      return lastBg;
    } catch (e) {
      step("bg", "fail", "AI busy, used studio backdrop");
      $("#note").textContent = "The free image service didn't answer (it allows about one image every 45 seconds per visitor). Wait a bit and press New scene, or keep the studio backdrop.";
      window.__timings = { ...(window.__timings || {}), bgAI: false };
    }
  } else step("bg", "ok", "studio backdrop");
  lastBg = { img: studioBackdrop(F), prompt, seed, fmt: F, ai: false, crop: 0 };
  return lastBg;
}

// ---------- 3. compose ----------
function compose() {
  const fmt = $("#format").value, F = FORMATS[fmt];
  const out = $("#out"); out.width = F.w; out.height = F.h;
  const x = out.getContext("2d", { willReadFrequently: true });
  const t0 = performance.now();
  // background, cover-fit
  const bg = lastBg.img, bw = bg.naturalWidth || bg.width, bh = (bg.naturalHeight || bg.height) - (lastBg.crop || 0);
  const s = Math.max(F.w / bw, F.h / bh);
  x.drawImage(bg, 0, 0, bw, bh, (F.w - bw * s) / 2, (F.h - bh * s) / 2, bw * s, bh * s);
  // text layout first, so the product can be fitted under it
  const col = $("#color").value;
  x.font = "800 74px Poppins, sans-serif";
  const lines = wrap($("#headline").value, F.w * 0.84, (t) => x.measureText(t).width).slice(0, 2);
  const offer = $("#offer").value.trim();
  const oy = F.h * F.headY + 92 + lines.length * 84 - 22;
  const textBottom = offer ? oy + 56 : oy;
  // product placement + lighting match
  const p = placeProduct(cut.box, fmt, textBottom + 28);
  const sceneLuma = meanLuma(x.getImageData(Math.max(0, p.x), Math.max(0, p.y), Math.max(1, p.w | 0), Math.max(1, p.h | 0)).data);
  const k = brightnessFactor(cut.luma, sceneLuma);
  // contact shadow
  x.save(); x.filter = "blur(18px)"; x.fillStyle = "rgba(0,0,0,0.38)";
  x.beginPath(); x.ellipse(p.x + p.w / 2, p.y + p.h - 4, p.w * 0.46, Math.max(10, p.h * 0.045), 0, 0, Math.PI * 2); x.fill(); x.restore();
  // product with a soft drop shadow
  x.save(); x.shadowColor = "rgba(0,0,0,0.22)"; x.shadowBlur = 36; x.shadowOffsetY = 18;
  x.filter = `brightness(${k.toFixed(3)})`;
  x.drawImage(cut.canvas, p.x, p.y, p.w, p.h); x.restore();
  // text: soft band at the top for readability
  const top = x.createLinearGradient(0, 0, 0, textBottom + 40);
  top.addColorStop(0, "rgba(255,255,255,0.85)"); top.addColorStop(0.75, "rgba(255,255,255,0.55)"); top.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = top; x.fillRect(0, 0, F.w, textBottom + 40);
  x.textAlign = "center"; x.fillStyle = "#1c1917";
  x.font = "700 30px Poppins, sans-serif"; x.letterSpacing = "6px";
  x.fillText($("#brand").value.toUpperCase(), F.w / 2, F.h * F.headY);
  x.letterSpacing = "0px";
  x.font = "800 74px Poppins, sans-serif";
  lines.forEach((l, i) => x.fillText(l, F.w / 2, F.h * F.headY + 92 + i * 84));
  // offer pill
  if (offer) {
    x.font = "700 32px Poppins, sans-serif";
    const ow = x.measureText(offer).width + 48;
    x.fillStyle = col; roundRect(x, (F.w - ow) / 2, oy, ow, 56, 28); x.fill();
    x.fillStyle = textOn(col); x.fillText(offer, F.w / 2, oy + 39);
  }
  // CTA button
  const cta = $("#cta").value.trim();
  if (cta) {
    x.font = "700 34px Poppins, sans-serif";
    const cw = x.measureText(cta).width + 80, cy = F.h * 0.905 - 36;
    x.fillStyle = "#1c1917"; roundRect(x, (F.w - cw) / 2, cy, cw, 72, 36); x.fill();
    x.fillStyle = "#fff"; x.fillText(cta, F.w / 2, cy + 48);
  }
  step("mix", "ok", secs(performance.now() - t0));
  out.toBlob((b) => { const a = $("#download"); if (a.href) URL.revokeObjectURL(a.href); a.href = URL.createObjectURL(b); a.setAttribute("aria-disabled", "false"); });
  window.__timings = { ...(window.__timings || {}), mixMs: performance.now() - t0, brightness: k };
  window.__done = (window.__done || 0) + 1;
}
function roundRect(x, X, Y, W, H, r) { x.beginPath(); x.roundRect(X, Y, W, H, r); }

// ---------- run ----------
async function run() {
  $("#go").disabled = true; $("#again").disabled = true; $("#note").textContent = "";
  try {
    if (!photo) await setPhoto(`samples/${SAMPLES[0]}.jpg`);
    busy("Cutting out the product… (first time: downloading a 94 MB model)");
    await cutOut();
    busy("Painting the scene…");
    await document.fonts.load("800 74px Poppins");
    await background(FORMATS[$("#format").value]);
    compose();
    if (cut.coverage > 0.9) $("#note").textContent = "The cut-out kept almost the whole photo, so the background may not have been removed well. Photos with a plain background work best.";
  } catch (e) {
    $("#note").textContent = `Something went wrong: ${e.message || e}`;
    document.querySelectorAll("#steps li.run").forEach((li) => { li.className = "fail"; });
  } finally { busy(""); $("#go").disabled = false; $("#again").disabled = !cut; }
}
$("#form").addEventListener("submit", (e) => { e.preventDefault(); run(); });
$("#again").addEventListener("click", () => { seed = Math.floor(Math.random() * 1e6); lastBg = null; run(); });
setPhoto(`samples/${SAMPLES[0]}.jpg`);

// ---------- measured notes ----------
fetch("measured.json").then((r) => (r.ok ? r.json() : null)).then((m) => {
  if (!m) return;
  $("#measured").innerHTML = m.notes.map((t) => `<li>${t}</li>`).join("");
}).catch(() => {});
