// Getting the base model onto a student's computer, robustly, before WebLLM is asked to load it.
//
// 1. preflight(): check, before any long download, that this browser can run the model at all:
//    WebGPU, a GPU adapter with big enough limits, a device that really computes (a tiny shader whose
//    result is read back), enough GPU memory for the weights, and enough storage for the download.
// 2. prefetch(): download the weights into the same Cache Storage entries that WebLLM reads
//    ("webllm/model", "webllm/config", keyed by URL), so WebLLM finds them all cached and only has
//    to put them on the GPU. The 58 weight files (up to 197 MB each) are fetched in 16 MB ranges, a
//    few at a time; every range that arrives is saved at once (in "build-a-bot/partial"), so a
//    dropped connection or a reload loses at most the ranges in flight. Failed or stalled ranges are
//    retried forever with exponential backoff, and nothing is attempted while the browser is offline.
//    Only one tab downloads at a time (Web Locks); another tab waits for it and then finds the cache full.

const CHUNK = 16 << 20;          // bytes per range request
const PARALLEL = 4;              // range requests in flight
const STALL_MS = 30000;          // no bytes for this long: abort and retry
const MAX_BACKOFF_S = 30;
const PARTIAL = "build-a-bot/partial";

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  if (signal) signal.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason || new DOMException("aborted", "AbortError")); }, { once: true });
});
const MB = (b) => (b / 1e6).toFixed(0);

// ------------------------------------------------------------------------------------------ preflight

// Throws an Error whose message is meant for the student. vramFor(f16) is the GPU memory (MB)
// the model needs, `say(text)` reports each step.
// Returns { f16: whether to use the 16-bit build, adapter info }.
export async function preflight(vramFor, say) {
  say = say || (() => {});
  if (!window.isSecureContext || !("caches" in window)) throw new Error("this page must be opened from https:// (or localhost)");
  if (!navigator.gpu) throw new Error("this browser has no WebGPU: use Chrome or Edge (or Safari 26+)");
  say("checking the GPU…");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) {
    const linux = /Linux/.test(navigator.userAgent) && !/Android|CrOS/.test(navigator.userAgent);
    throw new Error(linux ? "WebGPU is off: in chrome://flags enable “Unsafe WebGPU Support” and “Vulkan”, then restart Chrome"
      : "WebGPU found no usable GPU (check that hardware acceleration is on in the browser settings)");
  }
  const L = adapter.limits;
  if (L.maxBufferSize < (1 << 28) || L.maxStorageBufferBindingSize < (1 << 27) || L.maxComputeWorkgroupStorageSize < (32 << 10))
    throw new Error("this GPU's WebGPU limits are too small for the model");
  const f16 = adapter.features.has("shader-f16");
  const vramMB = vramFor(f16);
  let device;
  try {
    device = await adapter.requestDevice({
      requiredFeatures: f16 ? ["shader-f16"] : [],
      requiredLimits: {
        maxBufferSize: Math.min(L.maxBufferSize, 1 << 30),
        maxStorageBufferBindingSize: Math.min(L.maxStorageBufferBindingSize, 1 << 30),
        maxComputeWorkgroupStorageSize: 32 << 10,
      },
    });
  } catch (e) { throw new Error("WebGPU couldn't start the GPU (" + e.message + ")"); }
  try {
    // a real computation: out[i] = 2 * in[i] + 1
    const n = 256, data = new Float32Array(n).map((_, i) => i);
    const mod = device.createShaderModule({ code: `
      @group(0) @binding(0) var<storage, read_write> a: array<f32>;
      @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) { a[id.x] = 2.0 * a[id.x] + 1.0; }` });
    const pipe = device.createComputePipeline({ layout: "auto", compute: { module: mod, entryPoint: "main" } });
    const buf = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const read = device.createBuffer({ size: n * 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buf, 0, data);
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: buf } }] }));
    pass.dispatchWorkgroups(n / 64);
    pass.end();
    enc.copyBufferToBuffer(buf, 0, read, 0, n * 4);
    device.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(read.getMappedRange().slice(0));
    read.unmap();
    if (!out.every((v, i) => v === 2 * i + 1)) throw new Error("the GPU computed a wrong answer");

    // enough GPU memory for the weights? allocate that much, touch every buffer, and see
    say("checking GPU memory…");
    const piece = Math.min(256 << 20, L.maxBufferSize);
    const bufs = [];
    device.pushErrorScope("out-of-memory");
    for (let have = 0; have < vramMB * (1 << 20); have += piece) {
      const b = device.createBuffer({ size: piece, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(b, piece - 4, new Float32Array([1]));
      bufs.push(b);
    }
    await device.queue.onSubmittedWorkDone();
    const oom = await device.popErrorScope();
    for (const b of bufs) b.destroy();
    if (oom) throw new Error(`the GPU doesn't have the ${(vramMB / 1000).toFixed(1)} GB of memory the model needs (close other tabs and apps, then reload)`);
  } finally {
    device.destroy();
  }
  return { f16, info: adapter.info || {} };
}

// enough storage for what's left to download? (also asks the browser not to evict it)
export async function checkStorage(needBytes) {
  if (navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch (e) { /* only a request */ } }
  if (!navigator.storage || !navigator.storage.estimate) return;
  const { quota, usage } = await navigator.storage.estimate();
  if (quota - usage < needBytes * 1.15)
    throw new Error(`not enough storage for the model: it needs ${(needBytes / 1e9).toFixed(1)} GB, the browser allows ${((quota - usage) / 1e9).toFixed(1)} GB` +
      " (a private/incognito window allows very little)");
}

// ------------------------------------------------------------------------------------------ prefetch

// The files WebLLM will look for (see lib/web-llm/web-llm.js: reload(), asyncLoadTokenizer(),
// fetchTensorCache()), with the cache each one goes in.
function modelBase(modelUrl) {
  let u = modelUrl.endsWith("/") ? modelUrl : modelUrl + "/";
  if (!/\/resolve\/.+\//.test(u)) u += "resolve/main/";
  return new URL(u).href;
}

// One fetch, with a watchdog that aborts it if no bytes arrive for STALL_MS. Returns an ArrayBuffer.
// onBytes(n) is called as bytes arrive (and with -total if the attempt fails, to take them back).
async function fetchBytes(url, headers, signal, onBytes, expectStatus) {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  let timer = null, got = 0;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(new Error("stalled")), STALL_MS); };
  try {
    arm();
    const res = await fetch(url, { headers, signal: ctl.signal, cache: "no-store" });
    if (!res.ok) { const e = new Error("HTTP " + res.status); e.status = res.status; throw e; }
    if (expectStatus && res.status !== expectStatus) { const e = new Error("HTTP " + res.status); e.status = res.status; e.noRange = true; throw e; }
    const reader = res.body.getReader(), parts = [];
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      arm();
      parts.push(value);
      got += value.length;
      if (onBytes) onBytes(value.length);
    }
    const out = new Uint8Array(got);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out.buffer;
  } catch (e) {
    if (onBytes && got) onBytes(-got);
    if (signal.aborted) throw signal.reason || e;
    throw ctl.signal.aborted && ctl.signal.reason instanceof Error ? ctl.signal.reason : e;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

// Calls attempt() until it succeeds, waiting for the network and backing off between failures.
// `report(text)` describes the wait; a 404 is not worth retrying forever.
async function retrying(attempt, report, signal) {
  for (let n = 0; ; n++) {
    if (!navigator.onLine) {
      report("offline — waiting for the network");
      await new Promise((resolve, reject) => {
        const on = () => { window.removeEventListener("online", on); resolve(); };
        window.addEventListener("online", on);
        signal.addEventListener("abort", () => { window.removeEventListener("online", on); reject(signal.reason); }, { once: true });
      });
      report("");
    }
    try { return await attempt(); }
    catch (e) {
      if (signal.aborted) throw e;
      if (e.status === 404 && n >= 3) throw new Error("the model's files are missing (" + e.message + ")");
      if (e.noRange) throw e;
      const wait = Math.min(MAX_BACKOFF_S, 2 ** Math.min(n, 5)) * (0.5 + Math.random());
      const why = e.message === "stalled" ? "connection stalled" : e.status ? "server busy (" + e.status + ")" : "connection lost";
      report(`${why} — retrying in ${Math.ceil(wait)}\u00a0s`);
      await sleep(wait * 1000, signal);
      report("");
    }
  }
}

// Download everything WebLLM will need for this model into Cache Storage.
// onProgress({ done, total, rate (bytes/s), eta (s), note }) is called often.
export async function prefetch(modelUrl, onProgress, signal) {
  signal = signal || new AbortController().signal;
  const base = modelBase(modelUrl);
  const modelCache = await caches.open("webllm/model");
  const configCache = await caches.open("webllm/config");
  const partial = await caches.open(PARTIAL);
  let note = "";
  const report = (t) => { note = t; emit(); };

  // the small files first: the config, tokenizer, and list of weight files
  const small = async (cache, name) => {
    const url = new URL(name, base).href;
    if (await cache.match(url)) return url;
    const buf = await retrying(() => fetchBytes(url, {}, signal), report, signal);
    await cache.put(url, new Response(buf, { headers: { "Content-Type": "application/octet-stream" } }));
    return url;
  };
  await small(configCache, "mlc-chat-config.json");
  await small(modelCache, "tokenizer.json");
  const listUrl = await small(modelCache, "tensor-cache.json");
  const records = (await (await modelCache.match(listUrl)).json()).records;

  const total = records.reduce((s, r) => s + r.nbytes, 0);
  let done = 0;
  // which shards are already complete, and which ranges of the others
  const jobs = [];       // { shard, url, start, end, key }
  const shards = [];     // { url, nbytes, keys, left }
  for (const r of records) {
    const url = new URL(r.dataPath, base).href;
    if (await modelCache.match(url)) { done += r.nbytes; continue; }
    const sh = { url, nbytes: r.nbytes, keys: [], left: 0 };
    shards.push(sh);
    for (let start = 0; start < r.nbytes; start += CHUNK) {
      const end = Math.min(r.nbytes, start + CHUNK) - 1;
      const key = `${url}?part=${start}-${end}`;
      sh.keys.push(key);
      if (await partial.match(key)) { done += end - start + 1; continue; }
      sh.left++;
      jobs.push({ sh, url, start, end, key });
    }
  }
  const remaining = total - done;

  // progress: a smoothed rate over the last ~10 s
  let lastEmit = 0, rate = 0, mark = { t: performance.now(), done };
  function emit(force) {
    const now = performance.now();
    if (now - mark.t > 1000) {
      const r = (done - mark.done) / ((now - mark.t) / 1000);
      rate = rate ? 0.8 * rate + 0.2 * Math.max(0, r) : Math.max(0, r);
      mark = { t: now, done };
    }
    if (!force && now - lastEmit < 200) return;
    lastEmit = now;
    onProgress({ done, total, rate, eta: rate > 1000 ? (total - done) / rate : null, note });
  }
  const tick = setInterval(() => emit(true), 1000);

  try {
    if (!jobs.length && !shards.length) { emit(true); return; }
    await checkStorage(remaining + 200e6);

    // a shard whose ranges are all saved becomes one cached file, as WebLLM expects
    const assemble = async (sh) => {
      const blobs = [];
      for (const k of sh.keys) blobs.push(await (await partial.match(k)).blob());
      const blob = new Blob(blobs);
      if (blob.size !== sh.nbytes) {   // shouldn't happen: start this shard over
        for (const k of sh.keys) await partial.delete(k);
        throw new Error(`${sh.url} came out ${blob.size} bytes instead of ${sh.nbytes}`);
      }
      await modelCache.put(sh.url, new Response(blob, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(sh.nbytes) } }));
      for (const k of sh.keys) await partial.delete(k);
    };
    for (const sh of shards) if (sh.left === 0) await assemble(sh);   // finished by an earlier visit

    const onBytes = (n) => { done += n; emit(); };
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const j = jobs[next++];
        if (j.skip) continue;
        const len = j.end - j.start + 1;
        let buf;
        try {
          buf = await retrying(() => fetchBytes(j.url, { Range: `bytes=${j.start}-${j.end}` }, signal, onBytes, 206)
            .then((b) => { if (b.byteLength !== len) { onBytes(-b.byteLength); throw new Error("short read"); } return b; }), report, signal);
        } catch (e) {
          if (!e.noRange) throw e;
          // a server that ignores ranges: take the whole file in one piece
          buf = null;
          const whole = await retrying(() => fetchBytes(j.url, {}, signal, onBytes), report, signal);
          await modelCache.put(j.url, new Response(whole));
          for (const k of j.sh.keys) await partial.delete(k);
          j.sh.left = -1;
          for (const other of jobs) if (other.sh === j.sh && other !== j) other.skip = true;
          continue;
        }
        if (j.skip) continue;
        await partial.put(j.key, new Response(buf));
        if (--j.sh.left === 0) await assemble(j.sh);
      }
    };
    // 100 students pressing reload at once: spread out the first requests a little
    await sleep(Math.random() * 3000, signal);
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    note = "";
    emit(true);
  } finally {
    clearInterval(tick);
  }
}

// Only one tab at a time downloads; f runs once this tab holds the lock. onWait() is called if
// another tab has it.
export async function oneTabAtATime(f, onWait) {
  if (!navigator.locks) return f();
  return navigator.locks.request("build-a-bot-model-download", { ifAvailable: true }, async (lock) => {
    if (lock) return f();
    if (onWait) onWait();
    return navigator.locks.request("build-a-bot-model-download", () => f());
  });
}

export { MB };
