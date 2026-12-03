// The block environment's page: toolbox + workspace (Blockly), the watch panel, the chat panel,
// run/stop, examples, saving and loading, and the OpenRouter key.
import { defineBlocks, toolbox, theme } from "./blocks.js";
import { Interpreter } from "./interp.js";
import { savedKey, checkKey, forgetKey, onKeyLost } from "./openrouter.js";

const B = window.Blockly;
const $ = (id) => document.getElementById(id);
const el = (tag, attrs, parent) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "text") e.textContent = v; else if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  if (parent) parent.appendChild(e);
  return e;
};

// opts: { storageKey, examples: { name: workspace JSON }, initial: name of the example to start with }
export function start(opts) {
  defineBlocks();
  const ws = B.inject($("blockly"), {
    toolbox: toolbox(),
    renderer: "zelos",
    theme: theme(),
    media: new URL("../lib/blockly/media/", import.meta.url).href,
    sounds: false,
    trashcan: true,
    zoom: { controls: true, wheel: false, startScale: 0.8, maxScale: 2, minScale: 0.3, scaleSpeed: 1.15, pinch: true },
    move: { scrollbars: true, drag: true, wheel: true },
  });
  window.workspace = ws;

  // ---------------------------------------------------------------- saving
  const load = (json) => { ws.clear(); B.serialization.workspaces.load(json, ws); };
  const saved = localStorage.getItem(opts.storageKey);
  try { load(saved ? JSON.parse(saved) : opts.examples[opts.initial]); }
  catch (e) { console.error(e); load(opts.examples[opts.initial]); }
  ws.addChangeListener((e) => {
    if (e.isUiEvent || ws.isDragging()) return;
    localStorage.setItem(opts.storageKey, JSON.stringify(B.serialization.workspaces.save(ws)));
  });

  const examples = $("examples");
  el("option", { text: "examples", value: "" }, examples);
  for (const name of Object.keys(opts.examples)) el("option", { text: name, value: name }, examples);
  examples.addEventListener("change", () => {
    const name = examples.value;
    examples.value = "";
    if (!name || (ws.getAllBlocks(false).length && !confirm(`Replace the blocks with “${name}”?`))) return;
    load(opts.examples[name]);
  });
  $("save").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(B.serialization.workspaces.save(ws), null, 1)], { type: "application/json" });
    el("a", { href: URL.createObjectURL(blob), download: "bot.json" }).click();
  });
  const file = el("input", { type: "file", accept: ".json,application/json", style: "display:none" }, document.body);
  $("open").addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    if (!file.files[0]) return;
    try { load(JSON.parse(await file.files[0].text())); } catch (e) { status("not a saved program: " + e.message); }
    file.value = "";
  });

  // ---------------------------------------------------------------- the key
  const key = $("key");
  function showKey(state, why) {
    key.textContent = "";
    if (state === "ok") {
      el("span", { class: "dot ok", title: "OpenRouter key works" }, key);
      el("span", { text: "OpenRouter" }, key);
      el("span", { class: "x", text: "×", title: "forget the key", onclick: () => { forgetKey(); showKey("none"); } }, key);
      return;
    }
    el("span", { class: "dot" + (state === "bad" ? " bad" : ""), title: why || "" }, key);
    // masked by CSS (.secret), but not type=password, so browsers don't offer to save it as a password
    const inp = el("input", { type: "text", class: "secret", placeholder: "OpenRouter key", spellcheck: "false", autocomplete: "off",
      autocapitalize: "off", "data-1p-ignore": "", "data-lpignore": "true", "data-bwignore": "", "data-form-type": "other" }, key);
    if (why) el("span", { text: why }, key);
    const go = async () => {
      showKey("checking");
      const r = await checkKey(inp.value);
      showKey(r.ok ? "ok" : "bad", r.why);
    };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    inp.addEventListener("paste", () => setTimeout(go, 0));
    if (state === "checking") { inp.disabled = true; inp.placeholder = "checking…"; }
  }
  onKeyLost((why) => showKey("bad", why));   // e.g. the class key was replaced
  if (savedKey()) {
    showKey("ok");
    checkKey(savedKey()).then((r) => { if (!r.ok && savedKey()) showKey("bad", r.why); });
  } else showKey("none");

  // ---------------------------------------------------------------- watching values
  const transcript = $("transcript"), pins = $("pins");
  const watched = new Map();   // block id -> pre
  let interp = null;
  const show = (v) => (v == null ? "" : String(v));
  function setTranscript(v, stream) {
    transcript.textContent = show(v);
    if (stream != null) el("span", { class: "stream", text: stream }, transcript);
    const sc = transcript.parentNode;
    sc.scrollTop = sc.scrollHeight;
  }
  function watch(block) {
    if (watched.has(block.id)) { watched.get(block.id).parentNode.remove(); watched.delete(block.id); return; }
    const box = el("div", { class: "pin" }, pins);
    const h = el("h3", { title: "show the block" }, box);
    el("span", { text: block.toString(40) }, h);
    el("b", { text: "×", title: "stop watching", onclick: (e) => { e.stopPropagation(); watch(block); } }, h);
    h.addEventListener("click", () => { if (!block.isDisposed()) { ws.centerOnBlock(block.id); block.select(); } });
    const pre = el("pre", { class: "value", text: interp && interp.last.has(block.id) ? show(interp.last.get(block.id)) : "" }, box);
    watched.set(block.id, pre);
  }
  B.ContextMenuRegistry.registry.register({
    id: "bot_watch", weight: -1, scopeType: B.ContextMenuRegistry.ScopeType.BLOCK,
    displayText: (s) => (watched.has(s.block.id) ? "unwatch" : "watch"),
    preconditionFn: (s) => (s.block.isInFlyout ? "hidden" : "enabled"),
    callback: (s) => watch(s.block),
  });
  ws.addChangeListener((e) => {
    if (e.type === B.Events.BLOCK_DELETE) for (const id of e.ids || []) if (watched.has(id)) { watched.get(id).parentNode.remove(); watched.delete(id); }
  });
  // hovering over a block shows what it last produced
  const tip = (block) => () => {
    if (!interp || !interp.last.has(block.id)) return "";
    const v = show(interp.last.get(block.id));
    return v.length > 600 ? "…" + v.slice(-600) : v || "(empty)";
  };
  const addTips = () => { for (const b of ws.getAllBlocks(false)) if (!b._tipped) { b._tipped = true; b.setTooltip(tip(b)); } };
  addTips();
  ws.addChangeListener((e) => { if (e.type === B.Events.BLOCK_CREATE || e.type === B.Events.FINISHED_LOADING) addTips(); });

  // ---------------------------------------------------------------- the chat
  const msgs = $("msgs"), reply = $("reply");
  const say = (who, t) => { el("div", { class: "msg " + who, text: t }, msgs); msgs.scrollTop = msgs.scrollHeight; };
  let answer = null;
  function ask(prompt, signal) {
    if (prompt.trim()) say("bot", prompt.trim());
    reply.disabled = false;
    reply.focus();
    return new Promise((resolve, reject) => {
      answer = (t) => { answer = null; reply.disabled = true; say("user", t); resolve(t); };
      signal.addEventListener("abort", () => { answer = null; reply.disabled = true; reject(new DOMException("stopped", "AbortError")); }, { once: true });
    });
  }
  reply.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (answer && reply.value.trim()) { const t = reply.value; reply.value = ""; answer(t); }
    }
  });

  // ---------------------------------------------------------------- running
  const run = $("run");
  let abort = null;
  function status(t, quiet) { const s = $("status"); s.textContent = t || ""; s.className = quiet ? "quiet" : ""; s.title = t || ""; }
  // a running block gets an outline (see bot.css)
  const running = (b, on) => { const g = b.getSvgRoot && b.getSvgRoot(); if (g) g.classList.toggle("bot-running", on); };
  async function go() {
    if (abort) { abort.abort(); return; }
    const starts = ws.getTopBlocks(true).filter((b) => b.type === "bot_start" && b.isEnabled());
    if (!starts.length) { status("nothing to run: add a “start with” block"); return; }
    if (!savedKey() && ws.getAllBlocks(false).some((b) => b.type === "bot_complete")) { status("needs an OpenRouter key"); return; }
    for (const b of ws.getAllBlocks(false)) { b.setWarningText(null); running(b, false); }
    status("");
    msgs.textContent = "";
    abort = new AbortController();
    run.textContent = "stop";
    run.classList.add("on");
    const active = new Set();
    let value = "";
    interp = new Interpreter({
      signal: abort.signal,
      ask: (p) => ask(p, abort.signal),
      onValue: (v) => { value = v; setTranscript(v); },
      onStream: (b, t) => { setTranscript(value, t); const pre = watched.get(b.id); if (pre) { pre.textContent = t; pre.scrollTop = pre.scrollHeight; } },
      onResult: (b, v) => { const pre = watched.get(b.id); if (pre) { pre.textContent = show(v); pre.scrollTop = pre.scrollHeight; } },
      onActive: (b, on) => { if (b.isDisposed()) return; running(b, on); if (on) active.add(b); else active.delete(b); },
    });
    for (const pre of watched.values()) pre.textContent = "";
    setTranscript("");
    try {
      await interp.run(starts[0]);
      status("done", true);
    } catch (e) {
      if (e.name === "AbortError") status("stopped", true);
      else {
        console.error(e);
        status(e.message);
        if (e.block && !e.block.isDisposed()) { e.block.setWarningText(e.message); e.block.select(); }
      }
    } finally {
      for (const b of active) if (!b.isDisposed()) running(b, false);
      abort = null;
      run.textContent = "run";
      run.classList.remove("on");
    }
  }
  run.addEventListener("click", go);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && abort) abort.abort();
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); }
  });
  window.bot = { ws, go, watch, get interp() { return interp; }, load, examples: opts.examples };
}
