// The base language model for Day 1, running in the browser: Llama-3.2-3B base, converted for
// WebLLM (see ../ai-in-5-demos/training/convert_to_webllm.py) and hosted on Hugging Face, run by
// WebLLM (vendored in lib/web-llm/) in a worker (common/llm-worker.js).
//
// Loading goes in phases, so that a computer that can't run the model finds out in seconds, not
// after an hour of downloading:
//   "check"     preflight (model-fetch.js): WebGPU works, enough GPU memory and storage
//   "download"  the weights into the browser's cache, in small resumable pieces (model-fetch.js)
//   "gpu"       WebLLM puts the cached weights on the GPU
//   "ready" | "error"
//
//   LLMHost.state      { phase, text, frac, done, total, rate, eta, note }
//   LLMHost.ready      a promise of the WebLLM engine (rejected if it can't load)
//   LLMHost.BOS        the start-of-text token's text, to put in front of every prompt
//   LLMHost.onState(f) calls f(state) on every change; returns a function that stops it
//   LLMHost.preload()  starts loading (once)
import * as webllm from "../lib/web-llm/web-llm.js";
import { preflight, prefetch, oneTabAtATime } from "./model-fetch.js";

const lib = (name) => new URL("../lib/web-llm/" + name, import.meta.url).href;
const MODELS = {
  f16: {
    model_id: "Llama-3.2-3B-base-q4f16_1-MLC",
    model: "https://huggingface.co/jpivarski/Llama-3.2-3B-base-q4f16_1-MLC",
    model_lib: lib("Llama-3.2-3B-Instruct-q4f16_1_cs1k-webgpu.wasm"),   // same architecture as the base model
    vram_required_MB: 2264, low_resource_required: true, required_features: ["shader-f16"],
    overrides: { context_window_size: 4096 },
  },
  f32: {
    model_id: "Llama-3.2-3B-base-q4f32_1-MLC",
    model: "https://huggingface.co/jpivarski/Llama-3.2-3B-base-q4f32_1-MLC",
    model_lib: lib("Llama-3.2-3B-Instruct-q4f32_1_cs1k-webgpu.wasm"),
    vram_required_MB: 2952, low_resource_required: true,
    overrides: { context_window_size: 4096 },
  },
};

const listeners = new Set();
let started = false, resolveReady, rejectReady;
const ready = new Promise((res, rej) => { resolveReady = res; rejectReady = rej; });
ready.catch(() => {});

const host = {
  state: { phase: "idle", text: "" },
  get status() { return this.state.phase; },
  ready,
  BOS: "<|begin_of_text|>",
  onState(f) { listeners.add(f); return () => listeners.delete(f); },
  preload,
  MODELS,
};
function set(s) {
  host.state = s;
  for (const f of listeners) { try { f(s); } catch (e) { console.error(e); } }
}

function preload() {
  if (!started) { started = true; load(); }
  return ready;
}

async function load() {
  try {
    set({ phase: "check", text: "checking this computer…" });
    // the 16-bit build if the GPU has 16-bit floats; its memory need is checked
    const { f16 } = await preflight((f16) => (f16 ? MODELS.f16 : MODELS.f32).vram_required_MB,
      (t) => set({ phase: "check", text: t }));
    const record = f16 ? MODELS.f16 : MODELS.f32;
    host.model = record.model_id;

    await oneTabAtATime(
      () => prefetch(record.model, (p) => set(Object.assign({ phase: "download", frac: p.done / p.total }, p))),
      () => set({ phase: "download", text: "downloading in another tab…", frac: 0 }));

    set({ phase: "gpu", text: "loading onto the GPU…", frac: 0 });
    const worker = new Worker(new URL("./llm-worker.js", import.meta.url), { type: "module" });
    const engine = await webllm.CreateWebWorkerMLCEngine(worker, record.model_id, {
      appConfig: { model_list: [record] },
      logLevel: "WARN",
      initProgressCallback: (r) => set({ phase: "gpu", text: "loading onto the GPU…", frac: r.progress || 0 }),
    });
    set({ phase: "ready", text: "" });
    resolveReady(engine);
  } catch (e) {
    console.error(e);
    set({ phase: "error", text: e && e.message ? e.message : String(e) });
    rejectReady(e);
  }
}

window.LLMHost = host;
