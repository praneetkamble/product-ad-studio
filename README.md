# Product Ad Studio

**Live demo:** https://product-ad-studio-kohl.vercel.app

Small sellers often have a plain photo of their product and no budget for a shoot. This page turns that photo into an Instagram ad (a 1080×1080 post or a 1080×1920 story). It cuts the product out, has an AI model paint a new scene, places the product in it with a shadow, and adds your brand, headline, offer and button. It runs in the browser and uses only free tools.

| Marble (AI scene) | Diwali (AI scene) | Beach story (AI scene) | Studio backdrop (no AI) |
|---|---|---|---|
| ![](examples/perfume-marble-post.jpg) | ![](examples/mug-diwali-post.jpg) | ![](examples/sneakers-beach-story.jpg) | ![](examples/mug-cafe-post-studio.jpg) |

The sample product photos are AI-generated as well, so no one's real product shots are used here.

## How it works

1. **Cut-out, in your browser.** [BiRefNet-lite](https://github.com/ZhengPeng7/BiRefNet) (MIT), in a 512×512 ONNX export ([`studioludens/birefnet-lite-512`](https://huggingface.co/studioludens/birefnet-lite-512), MIT), runs through [Transformers.js](https://github.com/huggingface/transformers.js) on WebGPU, or on WASM when there's no GPU. The photo never leaves the device. The model is about 94 MB, and the browser caches it after the first run.
2. **Scene, from a text prompt.** The page sends only a text prompt to [Pollinations](https://pollinations.ai), a free text-to-image service with no key. The prompt asks for an *empty* surface with space for a product, and the bottom strip where the free tier puts its logo is cropped off. If the service refuses or times out, the page draws a plain studio backdrop in your brand colour instead.
3. **Compose, plain canvas code** ([`public/compose.js`](public/compose.js), [`public/app.js`](public/app.js)):
   - trims the cut-out to the product's edges and fits it under the text block without changing its shape;
   - adds a blurred contact shadow and a soft drop shadow;
   - nudges the product's brightness a third of the way towards the scene's, capped at ±12%;
   - sets the text in Poppins and picks black or white for the offer pill by contrast.

## What I measured

Measured on 2026-12-01 in headless Chromium on a CPU-only Linux box (WASM, no GPU):

| Step | Time |
|---|---|
| Cut-out | 8.5–17.1 s per photo (6 runs). The first run also took about 6 s to download and load the model. |
| AI scene | 4.3–5.4 s per new image (3 requests). A repeated prompt and seed came back cached in 0.5 s. |
| Compose | 52–94 ms |

The per-run numbers for the examples above are in [`examples/runs.json`](examples/runs.json).

**Limits, honestly:**
- **Cut-out quality isn't benchmarked.** I only checked it by eye on the three samples. See-through products (the perfume bottle) keep their old grey background inside them.
- **The free image service allows about one image every 45 seconds per visitor.** When I sent requests faster than that, it refused them with "free limit reached".
- **The AI doesn't always follow "empty surface"**: the marble scene still has a jar and a bottle on it. The page also doesn't know where the table top is in the generated scene, so a product can look like it's floating slightly.
- **Not tested:** WebGPU speed, Safari, phones, and real sellers' photos.

## Run it

```bash
cd public && python -m http.server 8000   # open http://localhost:8000
npm test                                   # layout and colour helpers (9 tests)
```

There's no build step and no server code. `public/` is the whole site.

## Credits and licences

- BiRefNet by Peng Zheng et al. (MIT). The 512×512 ONNX export is by studioludens (MIT). BiRefNet-lite's training data includes DIS5K, which has its own terms for commercial use.
- Transformers.js by Hugging Face (Apache 2.0). Scenes come from Pollinations' free API. The font is Poppins (SIL Open Font License).
- Code: MIT.
