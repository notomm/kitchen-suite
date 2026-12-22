# Diffuser renders: why the window froze, what changed, and what a partial rewrite would buy

## What froze

A final render (Render ▸ Image or Video, Path tracing) sent path-tracing samples to the GPU as fast as the page could call
`renderSample()`, with only `setTimeout(0)` between them. The page sends work much faster than the GPU finishes it, so the GPU's
queue filled up. Everything else that needs the GPU waits behind that queue: Diffuser's own window, the Chromium compositor and,
on Windows, the desktop. A long enough wait makes Windows reset the driver (TDR, "display driver stopped responding").

Measured (960 × 540, Preview quality, 128 samples, the Campfire test scene; software GPU in CI, so only the ratios matter):

| | Window frames during the render | Longest freeze |
|---|---|---|
| Before | 81 frames in 61 s (≈ 1 fps; most of the render had none at all) | the whole render |
| After | ≈ 60 fps throughout | under 1 s |

On a software GPU the render itself takes longer now, because the window's own drawing shares the same CPU. On a real GPU the
window costs almost nothing, and the batches grow until the GPU is fully busy (see below).

## What changed (render.js, minimal)

- **Samples go out in batches, one batch per window frame.** The batch doubles while frames arrive on time (under 30 ms) and
  halves when they come late (over 60 ms), from 1 to 64 samples. The GPU stays busy, but its queue never gets longer than about one
  frame, so the window, the timeline and the progress bar keep drawing. A minimised window gets no frames: a 100 ms timer stands in,
  so a render never stops.
- **Read-backs are asynchronous.** `readRenderTargetPixels` (which stops the page until the GPU has finished everything) became
  `readRenderTargetPixelsAsync` for the path tracer's result and for every finished frame. A video no longer stalls the page once
  per frame.

## A partial rewrite: options, ranked by gain for effort

1. **Final renders in a worker with an OffscreenCanvas.** Move `FrameRenderer` (path tracer, OIDN, post) into a Web Worker that
   owns its own WebGL context. The page never waits on render work, and the worker can send samples without any pacing. This is
   the biggest win and touches only the render path. Cost: the scene has to be serialised to the worker (`buildTraceScene` already
   builds a separate scene; three.js's `ObjectLoader`/`toJSON` covers meshes and materials, while particles and gas need their
   current frame copied in). Estimate: 2–3 days. Recommended next.
2. **Particles and gas simulation in workers.** Gas already has `gasworker.js`; particles still step on the main thread during
   video renders (`prepareFrame`). Moving `particles.js`'s stepping into a worker frees the page during long videos. Estimate: 1–2 days.
3. **WebGPU path tracer.** A compute-shader path tracer would be faster and could not freeze the window the same way, but
   three-gpu-pathtracer is WebGL2-only. Electron 33's WebGPU works on most Windows drivers but not all Linux ones. Not worth it
   yet: revisit with Electron 35+ and three.js's WebGPU path-tracing work.
4. **Heavy jobs to native renderers.** This exists already: LuxCoreRender (bundled) and Cycles (your Blender) run in their own
   processes and cannot freeze the window. For huge scenes, pointing users there is the cheapest "rewrite".

Visual quality is unchanged by everything above: the same tracer, samples, bounces and denoiser.
