// The completion pages (day1, day2/instruct-llm, completion-test): an LLM completes whatever is in
// the box. The base model runs in this browser (common/llm-host.js); the instruct model goes through
// OpenRouter (bot/openrouter.js). Plain text in, plain text out, either way.
//
// If the base model can't run in this browser (no WebGPU), a llama-server at localhost:8080
// (../serve-llm.sh) is used if there is one; ?endpoint=URL names another OpenAI-compatible server.
// Embedded in a lecture that loads common/llm-host.js itself (day2/lecture.html), it uses the
// lecture's model (window.parent.LLMHost) instead of loading its own.
//
// startCompletion(opts), on a page with common/stage.{css,js} and common/completion.css:
//   modes        the LLMs to choose from, in the switch's order: ["base"] (no switch, no OpenRouter key),
//                ["instruct", "base"], ["base", "instruct"]
//   defaultMode  the one chosen to begin with (default: modes[0])
//   settingsKey  localStorage key for the settings (mode, temperature, max tokens)
//   tokens       instruct mode's buttons: "symbols" (« » ∎, which type Llama's chat-template tokens)
//                or "tags" («user» and «assistant», whole headers, and ∎). Either way the text is sent
//                as it is in the box: a turn without its ∎ isn't ended.
//   switchAt     "middle" (the base/instruct buttons right after max tokens) or "right" (radio buttons
//                at the far right of the bottom row)
//   baseOptIn    the base model only loads once the student has asked for it: choosing base-LLM asks
//                first (Load / Cancel). Otherwise it starts loading when the page opens.
import { savedKey, checkKey, onKeyLost, complete as openRouterComplete } from "../bot/openrouter.js";

const INSTRUCT_MODEL = "meta-llama/llama-3.3-70b-instruct";
const LOCAL_SERVER = "http://localhost:8080";
const LABELS = { base: "base-LLM", instruct: "instruct-LLM" };
const BASE_SIZE = "about 1.8 GB";

export function startCompletion(opts) {
  const MODES = opts.modes || ["base", "instruct"];
  const DEFAULTS = { mode: opts.defaultMode || MODES[0], temperature: "0.5", maxTokens: "", baseConfirmed: false };   // blank max tokens: no limit
  const SETTINGS = opts.settingsKey;
  const cfg = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(SETTINGS) || "{}"));
  if (!MODES.includes(cfg.mode)) cfg.mode = DEFAULTS.mode;
  if (opts.baseOptIn && cfg.mode === "base" && !cfg.baseConfirmed) cfg.mode = MODES.find((m) => m !== "base");
  const save = () => localStorage.setItem(SETTINGS, JSON.stringify(cfg));
  const hasInstruct = MODES.includes("instruct"), hasBase = MODES.includes("base");
  const TAGS = opts.tokens === "tags";
  let endpoint = new URLSearchParams(location.search).get("endpoint") || "";   // base model on a server instead

  // ---------------------------------------------------------------- layout
  // two text boxes in the same place, one per mode, each keeping its own text
  function makeBox(mode) {
    const el = Stage.el("div", { class: "text", contenteditable: "plaintext-only", spellcheck: "false" });
    Stage.place(el, { x: 20, y: 20, w: 1560, h: 755 });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); complete(); }
      if (e.key === "Escape") stop();
    });
    const b = { mode, el, gen: [], prev: "" };
    el.addEventListener("input", () => (mode === "base" ? edited(b, caretOffset(el)) : paintTokens(b)));
    return b;
  }
  const boxes = Object.fromEntries(MODES.map((m) => [m, makeBox(m)]));
  const box = () => boxes[cfg.mode];

  const ROW = 795, ROW_H = 85;
  const go = Stage.button("complete", () => complete(), null, { cls: "primary" });
  go.id = "go";
  Stage.place(go, { x: 20, y: ROW, w: 210, h: ROW_H });   // the same box says "stop" while it runs

  const knob = (label, x, attrs, key, clean) => {
    Stage.place(Stage.el("div", { class: "knob-label", text: label }), { x, y: ROW - 4, w: 140, h: 26 });
    const k = Stage.el("input", Object.assign({ class: "knob", type: "number", value: cfg[key], title: label }, attrs));
    Stage.place(k, { x, y: ROW + 27, w: 140, h: 58 });
    k.addEventListener("change", () => { cfg[key] = clean(k.value.trim()); k.value = cfg[key]; save(); });
    return k;
  };
  const temp = knob("temperature", 255, { min: "0", max: "2", step: "0.1" }, "temperature", (v) => v || DEFAULTS.temperature);
  const maxTok = knob("max tokens", 415, { min: "1", step: "1" }, "maxTokens", (v) => { const n = Math.floor(+v); return v && n > 0 ? String(n) : ""; });

  // the base/instruct switch (only with two modes): two stacked buttons after max tokens, or two
  // radio buttons at the far right
  const RIGHT = opts.switchAt === "right";
  const modeCtl = {};
  if (MODES.length > 1) MODES.forEach((m, i) => {
    if (RIGHT) {
      const lab = Stage.el("label", { class: "moderadio" });
      const r = Stage.el("input", { type: "radio", name: "mode", value: m }, lab);
      Stage.el("span", { text: LABELS[m] }, lab);
      r.addEventListener("change", () => { if (r.checked) setMode(m); });
      Stage.place(lab, { x: 1370, y: ROW + i * 44, w: 210, h: 41 });
      modeCtl[m] = r;
    } else {
      const b = Stage.button(LABELS[m], () => setMode(m), null, { cls: "mode" });
      Stage.place(b, { x: 580, y: ROW + i * 44, w: 200, h: 41 });
      modeCtl[m] = b;
    }
  });

  // instruct-LLM only: buttons that type Llama 3's chat-template tokens, shown as « » ∎, or whole headers
  // (and ∎): [text, tooltip, x offset, row, width, is a header]. All 3 px apart, as the mode buttons are:
  // with tags, «user» and ∎ together are as wide as «assistant» below them.
  const TOK_X = RIGHT || MODES.length === 1 ? 580 : 800;
  const TOKENS = !hasInstruct ? [] : TAGS
    ? [["«user»", "a user turn's header", 0, 0, 127, true], ["∎", "the end of a turn", 130, 0, 60],
       ["«assistant»", "an assistant turn's header", 0, 1, 190, true]]
    : [["«", "<|start_header_id|>", 0, 0, 60], ["»", "<|end_header_id|>", 63, 0, 60], ["∎", "<|eot_id|>", 0, 1, 60]];
  const tokBtns = TOKENS.map(([ch, name, dx, row, w, header]) => {
    const b = Stage.button(ch, () => insertAtCaret(ch), null, { cls: "tokbtn" + (header ? " tag" : "") });
    b.title = name;
    b.addEventListener("mousedown", (e) => e.preventDefault());   // keep the caret in the text
    Stage.place(b, { x: TOK_X + dx, y: ROW + row * 44, w, h: 41 });
    return b;
  });

  const errX = !hasInstruct ? 580 : TAGS ? TOK_X + 210 : 950;
  const err = Stage.el("div", { id: "err" });
  Stage.place(err, { x: errX, y: ROW, w: (RIGHT ? 1350 : 1580) - errX, h: ROW_H });
  const status = (t, quiet) => { err.textContent = t || ""; err.className = quiet ? "quiet" : ""; };

  // the dialog, in front of everything but the base/instruct choice
  const shade = Stage.el("div", { id: "shade" });
  const dialog = Stage.el("div", { id: "dialog" }, shade);
  Stage.place(dialog, { x: 450, y: 290, w: 700 });   // as tall as its contents
  const dTitle = Stage.el("div", { class: "title" }, dialog);
  const dBar = Stage.el("div", { class: "bar" }, dialog);
  Stage.el("div", {}, dBar);
  const dFill = dBar.firstChild;
  const dNums = Stage.el("div", { class: "nums" }, dialog);
  const dKey = Stage.el("input", { type: "text", class: "secret", placeholder: "OpenRouter key", spellcheck: "false", autocomplete: "off",
    autocapitalize: "off", "data-1p-ignore": "", "data-lpignore": "true", "data-bwignore": "", "data-form-type": "other" }, dialog);
  const dNote = Stage.el("div", { class: "note" }, dialog);
  const dBtns = Stage.el("div", { class: "buttons" }, dialog);   // (asking before the base model loads)
  const dCancel = Stage.button("cancel", () => cancelBase(), dBtns);
  const dLoad = Stage.button("load it", () => confirmBase(), dBtns, { cls: "primary" });

  // ---------------------------------------------------------------- base model / instruct model, and the dialog
  let llmHost = null, baseState = { phase: "check", text: "checking this computer…" };
  async function getLLM() {
    if (!llmHost) {
      // In a lecture slide (an iframe), use the lecture's model if it has one: it started loading when
      // the lecture opened, and it stays on the GPU when the slide's iframe goes away.
      let lent = null;
      try { lent = window.parent !== window && window.parent.LLMHost; } catch (e) { /* another origin */ }
      if (!lent) await import("./llm-host.js");
      llmHost = lent || window.LLMHost;
      const unlisten = llmHost.onState(onBaseState);
      if (lent) window.addEventListener("pagehide", unlisten);
      onBaseState(llmHost.state);
    }
    return llmHost;
  }
  let probed = false;
  async function onBaseState(st) {
    baseState = st;
    // can't run here: is there a llama-server on this computer?
    if (st.phase === "error" && !probed) {
      probed = true;
      try {
        const r = await fetch(LOCAL_SERVER + "/v1/models", { signal: AbortSignal.timeout(2000) });
        if (r.ok) endpoint = LOCAL_SERVER;
      } catch (e) { /* none */ }
    }
    refresh();
  }
  const loadBase = () => { if (!endpoint) getLLM().then((h) => { h.preload(); }); };

  const fmtTime = (s) => s == null ? "" : s < 90 ? Math.ceil(s) + " s left" : Math.ceil(s / 60) + " min left";
  function showDialog(kind) {
    shade.classList.toggle("on", !!kind);
    // what's behind the dialog can't be used, not even from the keyboard
    for (const e of [...Object.values(boxes).map((b) => b.el), go, temp, maxTok]) e.inert = !!kind;
    for (const b of tokBtns) b.disabled = !!kind;
    shade.dataset.kind = kind || "";
    if (!kind) return;
    dBar.style.display = kind === "load" ? "" : "none";
    dKey.style.display = kind === "key" ? "" : "none";
    dBtns.style.display = kind === "confirm" ? "" : "none";
    dTitle.classList.toggle("error", kind === "error");
    dNums.textContent = dNote.textContent = "";
  }
  let asking = false;   // (base opt-in: the question is shown)
  function refresh() {
    for (const [m, c] of Object.entries(modeCtl)) {
      if (RIGHT) c.checked = asking ? m === "base" : m === cfg.mode;
      else c.classList.toggle("on", m === cfg.mode);
    }
    for (const b of tokBtns) b.style.display = cfg.mode === "instruct" ? "" : "none";
    for (const b of Object.values(boxes)) b.el.style.display = b === box() ? "" : "none";
    if (asking) {
      showDialog("confirm");
      dTitle.textContent = `Load the base-LLM?\nIt runs in this browser, so it downloads ${BASE_SIZE} first (only once: it's kept for later visits).`;
      setTimeout(() => dLoad.focus(), 0);
      return;
    }
    if (cfg.mode === "instruct") {
      if (savedKey()) return showDialog(null);
      if (shade.dataset.kind !== "key") {
        showDialog("key");
        dTitle.textContent = "OpenRouter key";
        setTimeout(() => dKey.focus(), 0);
      }
      return;
    }
    const st = baseState;
    if (endpoint || st.phase === "ready") {
      const was = shade.classList.contains("on");
      showDialog(null);
      if (was) placeCaret();
      return;
    }
    if (st.phase === "error") { showDialog("error"); dTitle.textContent = st.text; return; }
    if (shade.dataset.kind !== "load") showDialog("load");
    dTitle.textContent = st.phase === "download" ? "downloading the base-LLM" : st.text;
    dFill.style.width = (100 * (st.phase === "check" ? 0 : st.frac || 0)).toFixed(1) + "%";
    dNums.textContent = st.phase === "download" && st.total ? `${(st.done / 1e6).toFixed(0)} / ${(st.total / 1e6).toFixed(0)} MB` +
      (st.rate > 1000 && st.done < st.total ? ` · ${(st.rate / 1e6).toFixed(1)} MB/s · ${fmtTime(st.eta)}` : "") : "";
    dNote.textContent = st.note || (st.text && st.phase === "download" ? st.text : "");
  }

  // base opt-in: "load it" switches to base and starts the download; "cancel" stays where it was
  function confirmBase() {
    asking = false;
    cfg.baseConfirmed = true;
    cfg.mode = "base";
    save();
    status("");
    loadBase();
    refresh();
  }
  function cancelBase() {
    asking = false;
    refresh();
    if (!shade.classList.contains("on")) placeCaret();
  }

  async function tryKey() {
    dKey.disabled = true;
    dNote.textContent = "checking…";
    const r = await checkKey(dKey.value);
    dKey.disabled = false;
    if (r.ok) { dKey.value = ""; refresh(); placeCaret(); }
    else { dNote.textContent = r.why; dKey.focus(); dKey.select(); }
  }
  dKey.addEventListener("keydown", (e) => { if (e.key === "Enter") tryKey(); });
  dKey.addEventListener("paste", () => setTimeout(tryKey, 0));
  // the stored key stopped working (checked when the page opens, and by every completion): ask again
  if (hasInstruct) onKeyLost((why) => { refresh(); if (cfg.mode === "instruct") dNote.textContent = why; });
  shade.addEventListener("keydown", (e) => { if (asking && e.key === "Escape") cancelBase(); });

  function setMode(m) {
    if (m === cfg.mode && !asking) return;
    stop();
    if (m === "base" && opts.baseOptIn && !cfg.baseConfirmed) { asking = true; refresh(); return; }
    asking = false;
    cfg.mode = m;
    save();
    status("");
    refresh();
    if (!shade.classList.contains("on")) placeCaret();
  }

  // ---------------------------------------------------------------- the chat tokens
  // typed at the caret as if from the keyboard (so undo works)
  function insertAtCaret(t) {
    const el = box().el, sel = getSelection();
    if (!sel.rangeCount || !el.contains(sel.anchorNode)) { el.focus(); placeCaret(); }
    document.execCommand("insertText", false, t);
  }

  // ---------------------------------------------------------------- coloring
  // The CSS Custom Highlight API paints ranges of text without touching the DOM, so the caret, typing,
  // and undo are unaffected. (Without it, there are no colors.)
  const HL = typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined";
  function textNodes(el) {
    const nodes = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let s = "";
    for (let n; (n = w.nextNode());) { nodes.push([n, s.length]); s += n.data; }
    const at = (i) => {   // a character offset in s → [node, offset]
      let lo = 0, hi = nodes.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (nodes[mid][1] <= i) lo = mid; else hi = mid - 1; }
      return [nodes[lo][0], i - nodes[lo][1]];
    };
    const range = (a, b) => { const r = new Range(); r.setStart(...at(a)); r.setEnd(...at(b)); return r; };
    return { nodes, s, range };
  }
  function caretOffset(el) {
    const sel = getSelection();
    if (!sel.rangeCount || !el.contains(sel.focusNode)) return null;
    const r = document.createRange(); r.setStart(el, 0); r.setEnd(sel.focusNode, sel.focusOffset);
    return r.toString().length;
  }

  // Base mode: blue is exactly what the model wrote, black what the student typed. b.gen lists the
  // model's [start, end) character ranges; any edit (typing, pasting, deleting, undo) is found by
  // comparing the text with what it was, and whatever it inserted counts as typed.
  function edited(b, caret) {
    const old = b.prev, s = textNodes(b.el).s, grow = s.length - old.length;
    let i = 0, j = 0;
    // the change ends at the caret, which settles where it is in a run of equal characters
    const iMax = caret == null ? Infinity : Math.max(0, caret - Math.max(0, grow));
    const jMax = caret == null ? Infinity : s.length - caret;
    while (i < old.length && i < s.length && i < iMax && old[i] === s[i]) i++;
    while (j < old.length - i && j < s.length - i && j < jMax && old[old.length - 1 - j] === s[s.length - 1 - j]) j++;
    const oldEnd = old.length - j, gen = [];
    for (const [x, y] of b.gen) {   // [i, oldEnd) was replaced by [i, s.length - j)
      if (x < i) gen.push([x, Math.min(y, i)]);
      if (y > oldEnd) gen.push([Math.max(x, oldEnd) + grow, y + grow]);
    }
    b.gen = gen.filter(([x, y]) => y > x);
    b.prev = s;
    paintGen(b);
  }
  function modelWrote(b, t) {   // appended at the end
    const last = b.gen[b.gen.length - 1], a = b.prev.length;
    if (last && last[1] === a) last[1] += t.length; else b.gen.push([a, a + t.length]);
    b.prev += t;
    paintGen(b);
  }
  function paintGen(b) {
    if (!HL) return;
    const { nodes, range } = textNodes(b.el);
    if (!nodes.length || !b.gen.length) { CSS.highlights.delete("gen"); return; }
    CSS.highlights.set("gen", new Highlight(...b.gen.map(([x, y]) => range(x, y))));
  }

  // Instruct mode: colored by the text's structure, not by who wrote it: the tokens and role names in
  // grey, an assistant turn (after «assistant», up to ∎ or the next «) in blue, and a user turn in green,
  // but only if it's properly ended by a ∎ (otherwise it stays black: it's sent unended).
  function paintTokens(b) {
    if (!HL) return;
    for (const n of ["tok", "role", "asst", "user"]) CSS.highlights.delete(n);
    const { s, range } = textNodes(b.el);
    if (!/[«»∎]/.test(s)) return;
    const hl = { tok: [], role: [], asst: [], user: [] };
    for (let i = 0; i < s.length; i++) if ("«»∎".includes(s[i])) hl.tok.push(range(i, i + 1));
    for (const m of s.matchAll(/«([^«»∎]*)»([^«∎]*)/g)) {
      const a = m.index + 1, e = a + m[1].length, end = e + 1 + m[2].length, role = m[1].trim().toLowerCase();
      if (e > a) hl.role.push(range(a, e));
      if (!m[2]) continue;
      if (role === "assistant") hl.asst.push(range(e + 1, end));
      else if (role === "user" && s[end] === "∎") hl.user.push(range(e + 1, end));
    }
    for (const [n, rs] of Object.entries(hl)) if (rs.length) CSS.highlights.set(n, new Highlight(...rs));
  }

  // ---------------------------------------------------------------- completing
  let abort = null, generating = null;
  // the caret at the end of the text, or `back` characters before it
  function placeCaret(back = 0, el = box().el) {
    const r = document.createRange(), n = lastTextNode(el);
    if (n && back && n.data.length >= back) r.setStart(n, n.data.length - back);
    else { r.selectNodeContents(el); r.collapse(false); }
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    el.scrollTop = el.scrollHeight;
  }
  function lastTextNode(el) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n = null;
    for (let m; (m = w.nextNode());) n = m;
    return n;
  }
  function stop() { if (abort) abort.abort(); }
  window.addEventListener("pagehide", () => { if (generating) generating.interruptGenerate(); });

  // the base model's own markers between documents: a document ends, and another begins
  const cleanMarkers = (t) => t.replace(/<\|end_of_text\|>/g, "\n\n").replace(/<\|begin_of_text\|>/g, "");

  // the base model in this browser: as with llama-server, temperature alone decides how random it is
  // (top-p 1, no penalties), and with no max tokens it goes on past the end of a "document", until
  // stop (or until its 4096-token context window is full)
  async function completeInBrowser(prompt, append, signal) {
    const host = await getLLM();
    const engine = await host.ready;
    if (signal.aborted) return;
    const req = { prompt: host.BOS + prompt, temperature: +cfg.temperature, top_p: 1, repetition_penalty: 1,
                  frequency_penalty: 0, presence_penalty: 0, stream: true };
    if (+cfg.maxTokens > 0) req.max_tokens = +cfg.maxTokens;
    else req.ignore_eos = true;
    generating = engine;
    const onAbort = () => engine.interruptGenerate();
    signal.addEventListener("abort", onAbort);
    try {
      const stream = await engine.completions.create(req);
      for await (const chunk of stream) {
        const t = chunk.choices && chunk.choices[0] ? chunk.choices[0].text || "" : "";
        if (t) append(cleanMarkers(t));
      }
    } finally {
      signal.removeEventListener("abort", onAbort);
      generating = null;
    }
  }

  // the base model on an OpenAI-compatible server (llama-server)
  async function completeOnServer(prompt, append, signal) {
    // llama.cpp also trims unlikely words before applying temperature (top_k 40, min_p 0.05 by
    // default), which mutes high temperatures; turn that off too
    const body = { prompt, temperature: +cfg.temperature, top_p: 1, top_k: 0, min_p: 0, stream: true };
    if (+cfg.maxTokens > 0) body.max_tokens = +cfg.maxTokens;
    else body.ignore_eos = true;
    const res = await fetch(endpoint.replace(/\/$/, "") + "/v1/completions",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    if (!res.ok) throw new Error(res.status + " " + (await res.text()).slice(0, 120));
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, k).trim();
        buf = buf.slice(k + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        const j = JSON.parse(data);
        append(j.choices && j.choices[0] ? (j.choices[0].text || "") : (j.content || ""));
      }
    }
  }

  // the instruct model through OpenRouter (no stop match: it runs until the model stops, max tokens,
  // or the stop button)
  // The symbols « » ∎ become Llama's tokens in bot/openrouter.js. The provider doesn't send back the
  // <|eot_id|> that ends the model's turn, so it's written here as ∎, and a line break after it. Leading
  // whitespace in the reply is dropped. Otherwise the box's text is sent as it is: a turn that the
  // student didn't end with ∎ isn't ended.
  async function completeInstruct(prompt, append, signal) {
    let shown = 0, finish = null;
    await openRouterComplete({
      prompt, model: INSTRUCT_MODEL, temperature: cfg.temperature, signal,
      maxTokens: +cfg.maxTokens > 0 ? +cfg.maxTokens : undefined,
      onText: (t) => { t = t.trimStart(); if (t.length > shown) { append(t.slice(shown)); shown = t.length; } },
      onFinish: (r) => { finish = r; },
    });
    // "\n\n": the second one is what Chrome itself keeps at the end of the box so that the new line shows
    if (finish === "stop") { append("∎\n\n"); return "\n".length; }
  }

  async function complete() {
    if (abort) { stop(); return; }
    if (shade.classList.contains("on")) return;
    status("");
    const b = box(), el = b.el, base = b.mode === "base";
    // A final "\n" in the box isn't displayed (Chrome adds one after Enter so that the new line shows), so
    // it isn't part of the text the student sees: drop it, both from the prompt and before the completion.
    const lastNode = lastTextNode(el);
    if (lastNode && lastNode.data.endsWith("\n")) { lastNode.data = lastNode.data.slice(0, -1); if (base) edited(b, null); }
    const prompt = el.textContent;
    // the completion goes into a plain text node at the end; the colors come from paintGen/paintTokens
    const node = document.createTextNode("");
    el.appendChild(node);
    abort = new AbortController();
    const signal = abort.signal;
    go.textContent = "stop";
    go.classList.add("on");
    let caretBack = 0;   // characters to leave after the caret at the end
    const append = (t) => {
      node.data += t;
      if (base) modelWrote(b, t); else paintTokens(b);
      el.scrollTop = el.scrollHeight;
    };
    try {
      if (!base) caretBack = (await completeInstruct(prompt, append, signal)) || 0;
      else if (endpoint) await completeOnServer(prompt, append, signal);
      else await completeInBrowser(prompt, append, signal);
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      if (e.name === "AbortError" || signal.aborted) { /* stopped */ }
      else if (e.keyLost) { /* the key dialog says so */ }
      else if (/ContextWindowSizeExceeded|context window/i.test(msg + (e && e.name))) status("the text is longer than the model's context window (4096 tokens)");
      else if (base && endpoint) status("can't reach the model at " + endpoint + " (" + msg + ")");
      else status(msg);
    } finally {
      abort = null;
      go.textContent = "complete";
      go.classList.remove("on");
      if (!node.data) node.remove();
      placeCaret(caretBack, el);
    }
  }

  // the base model loads from the start, whichever mode is chosen (the download takes a while), unless
  // the student has to ask for it
  if (hasBase && (!opts.baseOptIn || cfg.baseConfirmed)) loadBase();
  refresh();
  box().el.focus();
  if (hasInstruct && savedKey()) checkKey(savedKey());   // if it's no longer valid, onKeyLost asks for the new one
  window.completion = { complete, cfg, getLLM, onBaseState, refresh, setMode, boxes, box };
}
