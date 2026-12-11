// The translation model for Demo 4.2 (demo4-attention/2-translation.html), loaded in the background.
//
// index.html loads this as the talk starts, so the model downloads (about 340 MB the first time; the
// browser keeps it after that) and gets ready, long before the translation slide. The demo, in its
// iframe, borrows it from here: window.parent.TranslatorHost. On its own, the demo page loads the
// model itself (demo4-attention/transformer-mt.js).
//
//   TranslatorHost.status   "loading 37%", "ready", or "error: ..."
//   TranslatorHost.ready    a promise of the TransformerMT.Translator (rejected if it can't load)
//   TranslatorHost.onStatus(f)  calls f(status) on every change; returns a function that stops it
(function () {
  "use strict";
  const here = document.currentScript.src;
  const url = (p) => new URL(p, here).href;
  const listeners = new Set();
  let resolveReady, rejectReady;
  const ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
  ready.catch(() => {});
  const host = {
    status: "waiting",
    ready,
    onStatus(f) { listeners.add(f); f(host.status); return () => listeners.delete(f); },
  };
  const set = (s) => { host.status = s; for (const f of listeners) f(s); };
  const script = (src) => new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = () => rej(new Error("can't load " + src));
    document.head.appendChild(s);
  });
  window.TranslatorHost = host;
  // a few seconds after the deck opens, so that the first slides draw first
  setTimeout(async () => {
    try {
      set("loading 0%");
      await script(url("../lib/onnxruntime-web/ort.wasm.min.js"));
      window.ort.env.wasm.wasmPaths = url("../lib/onnxruntime-web/");
      await script(url("../demo4-attention/transformer-mt.js"));
      const base = new URLSearchParams(location.search).get("model");   // for testing: another place for the model files
      const tr = await window.TransformerMT.Translator.load(base, (f) => set(`loading ${Math.floor(100 * f)}%`));
      set("ready");
      resolveReady(tr);
    } catch (e) {
      set("error: " + (e && e.message || e));
      rejectReady(e);
    }
  }, 3000);
})();
