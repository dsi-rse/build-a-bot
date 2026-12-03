// The block environment's page: program tabs over the workspace (Blockly), toolbox tabs over the
// toolbox, the watch panel and the chat panel on the right, run/stop, and the OpenRouter key dialog.
// Programs are saved in localStorage as they change.
import { defineBlocks, toolboxes, theme, TOOL_TABS, STYLES, EMPTY_PROGRAM } from "./blocks.js";
import { Interpreter } from "./interp.js";
import { savedKey, checkKey, onKeyLost } from "./openrouter.js";

const B = window.Blockly;
const $ = (id) => document.getElementById(id);
const el = (tag, attrs, parent) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "text") e.textContent = v; else if (k === "class") e.className = v; else if (k === "html") e.innerHTML = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  if (parent) parent.appendChild(e);
  return e;
};

const FLYOUT_SCALE = 0.75;   // the toolbox's blocks stay this size, however the workspace is zoomed
const MAX_UNDO = 10000;      // undo steps (Blockly events) kept per program: hours of work, a few MB at most

// The toolbox doesn't zoom with the workspace, and it's as wide as its widest tab (so the tabs above
// it don't move).
class Flyout extends B.VerticalFlyout {
  getFlyoutScale() { return FLYOUT_SCALE; }
  reflowInternal_() {
    super.reflowInternal_();
    if (Flyout.minWidth && this.width_ < Flyout.minWidth) {
      this.width_ = Flyout.minWidth;
      this.position();
      this.targetWorkspace.resizeContents();
      this.targetWorkspace.recordDragTargets();
      // the workspace was placed for the narrower width: place it again (same scroll, so it doesn't move)
      const ws = this.targetWorkspace;
      ws.scroll(ws.scrollX, ws.scrollY, false);
    }
  }
}
// The workspace has no edges: it can be dragged (and blocks put) anywhere.
class Metrics extends B.MetricsManager {
  getScrollMetrics(inWorkspaceUnits) {
    const s = inWorkspaceUnits ? this.workspace_.scale : 1, R = 1e7;
    return { top: -R / s, left: -R / s, width: (2 * R) / s, height: (2 * R) / s };
  }
}
B.registry.register(B.registry.Type.FLYOUTS_VERTICAL_TOOLBOX, "botFlyout", Flyout, true);
B.registry.register(B.registry.Type.METRICS_MANAGER, "botMetrics", Metrics, true);

const ICONS = {
  run: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="#2a9d57"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="#c0392b"/></svg>',
  dup: '<svg viewBox="0 0 16 16"><rect x="5" y="1.5" width="9.5" height="9.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/>' +
       '<rect class="front" x="1.5" y="5" width="9.5" height="9.5" rx="1.5" stroke="currentColor" stroke-width="1.3"/></svg>',
  fit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
       '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
};

// opts: { storageKey, examples: { name: workspace JSON } }
export function start(opts) {
  defineBlocks();
  const TOOLS = toolboxes();
  let toolTab = Object.keys(TOOLS)[0];
  const ws = B.inject($("blockly"), {
    toolbox: TOOLS[toolTab],
    renderer: "zelos",
    theme: theme(),
    media: new URL("../lib/blockly/media/", import.meta.url).href,
    sounds: false,
    trashcan: true,
    zoom: { controls: false, wheel: true, startScale: 0.8, maxScale: 2.5, minScale: 0.05, scaleSpeed: 1.1, pinch: true },
    move: { scrollbars: false, drag: true, wheel: false },   // the wheel zooms; dragging the background pans
    plugins: { flyoutsVerticalToolbox: "botFlyout", metricsManager: "botMetrics" },
  });
  ws.options.moveOptions.drag = true;   // Blockly turns dragging off when there are no scrollbars
  ws.MAX_UNDO = MAX_UNDO;
  window.workspace = ws;

  // ---------------------------------------------------------------- toolbox tabs
  // as wide as the widest tab's flyout
  let flyW = 0;
  for (const name of Object.keys(TOOLS)) { ws.updateToolbox(TOOLS[name]); flyW = Math.max(flyW, ws.getFlyout().getWidth()); }
  Flyout.minWidth = Math.ceil(flyW);
  const tooltabs = $("tooltabs");
  tooltabs.style.width = Flyout.minWidth + "px";
  $("status").style.left = $("readonly").style.left = Flyout.minWidth + 14 + "px";
  function showTools(name) {
    toolTab = name;
    ws.updateToolbox(TOOLS[name]);
    for (const t of tooltabs.children) t.classList.toggle("on", t.dataset.name === name);
  }
  for (const [name, style] of Object.entries(TOOL_TABS)) {
    const t = el("button", { class: "tooltab", text: name, "data-name": name, onclick: () => showTools(name) }, tooltabs);
    t.style.setProperty("--c", STYLES[style]);
  }
  showTools(toolTab);

  // ---------------------------------------------------------------- program tabs, saved in localStorage
  const P = opts.storageKey, STATE = P + ":tabs", PROG = (id) => P + ":prog:" + id;
  const examples = opts.examples, exampleNames = Object.keys(examples);
  const exId = (name) => "ex:" + name;
  let tabs, active;
  try { ({ tabs, active } = JSON.parse(localStorage.getItem(STATE)) || {}); } catch (e) { tabs = null; }
  if (!Array.isArray(tabs)) {
    tabs = [];
    // a program saved by the earlier, one-program version of this page
    const old = localStorage.getItem(P);
    if (old) {
      const id = newId();
      localStorage.setItem(PROG(id), old);
      localStorage.removeItem(P);
      tabs.push({ id, name: "bot 1" });
      active = id;
    }
  }
  // the examples come from the code: always all of them, first, and never stored
  tabs = tabs.filter((t) => !t.example || exampleNames.includes(t.example));
  exampleNames.slice().reverse().forEach((name) => { if (!tabs.some((t) => t.example === name)) tabs.unshift({ id: exId(name), name, example: name }); });
  const saveState = () => localStorage.setItem(STATE, JSON.stringify({ tabs, active }));
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  const tabOf = (id) => tabs.find((t) => t.id === id);
  const programOf = (t) => {
    if (t.example) return examples[t.example];
    try { return JSON.parse(localStorage.getItem(PROG(t.id))) || EMPTY_PROGRAM; } catch (e) { return EMPTY_PROGRAM; }
  };
  const unique = (base, from) => {   // "bot 1", "bot 2", …; a copy of "chatbot" is "chatbot 2"
    const names = new Set(tabs.map((t) => t.name));
    base = base.replace(/ \d+$/, "");
    for (let i = from; ; i++) { const n = base + " " + i; if (!names.has(n)) return n; }
  };

  // what's not in the stored program: undo history and where the view was
  const memory = new Map();
  let cur = null, saveTimer = null;
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (cur && !cur.example) localStorage.setItem(PROG(cur.id), JSON.stringify(B.serialization.workspaces.save(ws)));
  }
  // seq orders the undoable edits and the tab deletions, so that undo knows which came last
  let seq = 0;
  ws.addChangeListener((e) => {
    if (e.isUiEvent || !cur || cur.example) return;
    if (e.recordUndo) e.botSeq = ++seq;   // the same event object goes on the undo stack
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
  });
  window.addEventListener("pagehide", saveNow);

  function activate(id) {
    const t = tabOf(id) || tabs[0];
    stopRun();
    if (cur) {
      saveNow();
      memory.set(cur.id, { undo: ws.getUndoStack().slice(), redo: ws.getRedoStack().slice(), view: { x: ws.scrollX, y: ws.scrollY, scale: ws.scale } });
    }
    cur = t;
    active = t.id;
    clearRun();
    B.Events.disable();
    try {
      ws.setIsReadOnly(false);
      ws.clear();
      B.serialization.workspaces.load(programOf(t), ws);
    } finally { B.Events.enable(); }
    ws.setIsReadOnly(!!t.example);
    $("readonly").style.display = t.example ? "" : "none";
    const m = memory.get(t.id), undo = ws.getUndoStack(), redo = ws.getRedoStack();
    undo.length = redo.length = 0;
    if (m) { undo.push(...m.undo); redo.push(...m.redo); }
    if (m) { ws.setScale(m.view.scale); ws.scroll(m.view.x, m.view.y); } else fit();
    addTips();
    renderTabs();
    saveState();
    updateUndo();
  }
  function duplicate(t) {
    const json = t === cur ? B.serialization.workspaces.save(ws) : programOf(t);
    const copy = { id: newId(), name: unique(t.name, 2) };
    localStorage.setItem(PROG(copy.id), JSON.stringify(json));
    tabs.splice(tabs.indexOf(t) + 1, 0, copy);
    activate(copy.id);
  }
  // Deleting a tab asks nothing: undo brings it back.
  const deleted = [];
  function close(t) {
    if (t.example) return;
    if (t === cur) saveNow();
    const i = tabs.indexOf(t);
    const m = t === cur ? { undo: ws.getUndoStack().slice(), redo: ws.getRedoStack().slice(), view: { x: ws.scrollX, y: ws.scrollY, scale: ws.scale } } : memory.get(t.id);
    deleted.push({ t, i, json: localStorage.getItem(PROG(t.id)), m, seq: ++seq });
    tabs.splice(i, 1);
    localStorage.removeItem(PROG(t.id));
    memory.delete(t.id);
    if (t === cur) { cur = null; activate(tabs[Math.min(i, tabs.length - 1)].id); } else { renderTabs(); saveState(); }
    updateUndo();
  }
  function undeleteNext() {   // is the next undo bringing a tab back? (yes, if nothing on this tab's undo stack is newer)
    const d = deleted[deleted.length - 1], top = ws.getUndoStack().at(-1);
    return d && d.seq > ((top && top.botSeq) || 0) ? d : null;
  }
  function undo(redo) {
    const d = !redo && undeleteNext();
    if (!d) { ws.undo(redo); return; }
    deleted.pop();
    if (d.json != null) localStorage.setItem(PROG(d.t.id), d.json);
    if (d.m) memory.set(d.t.id, d.m);
    tabs.splice(Math.min(d.i, tabs.length), 0, d.t);
    activate(d.t.id);
  }
  function add() {
    const t = { id: newId(), name: unique("bot", 1) };
    localStorage.setItem(PROG(t.id), JSON.stringify(EMPTY_PROGRAM));
    tabs.push(t);
    activate(t.id);
  }
  function rename(t, nameEl) {
    if (t.example) return;
    const inp = el("input", { class: "rename", value: t.name, spellcheck: "false" });
    nameEl.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      if (ok && inp.value.trim()) t.name = inp.value.trim();
      saveState();
      renderTabs();
    };
    inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
    inp.addEventListener("blur", () => finish(true));
  }
  const progtabs = $("progtabs");
  function renderTabs() {
    progtabs.textContent = "";
    for (const t of tabs) {
      el("div", { class: "tab" + (t === cur ? " on" : "") + (t.example ? " example" : ""), "data-id": t.id,
                  title: t.example ? "example" : "double-click to rename" }, progtabs);
      const tab = progtabs.lastChild;
      const name = el("span", { class: "name", text: t.name }, tab);
      name.addEventListener("dblclick", () => rename(t, name));
      el("button", { class: "dup", title: "duplicate", html: ICONS.dup, onclick: () => duplicate(t) }, tab);
      if (!t.example) el("button", { class: "close", title: "delete", text: "×", onclick: () => close(t) }, tab);
    }
    el("button", { class: "add", title: "new program", text: "+", onclick: add }, progtabs);
    const on = progtabs.querySelector(".tab.on");
    if (on) on.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // Pressing a tab shows it; dragging it sideways moves it, as in a web browser: it follows the
  // pointer, and its neighbors swap places with it as it passes their middles.
  let drag = null;
  const tabEl = (id) => progtabs.querySelector(`.tab[data-id="${CSS.escape(id)}"]`);
  progtabs.addEventListener("pointerdown", (e) => {
    const tab = e.target.closest(".tab");
    if (!tab || e.button !== 0 || e.target.closest("button, input")) return;
    const t = tabOf(tab.dataset.id);
    if (t !== cur) activate(t.id);   // (draws the tabs again)
    drag = { id: t.id, x0: e.clientX, pointer: e.pointerId, moving: false };
  });
  progtabs.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const tab = tabEl(drag.id);
    if (!tab) { drag = null; return; }
    let dx = e.clientX - drag.x0;
    if (!drag.moving) {
      if (Math.abs(dx) < 5) return;
      drag.moving = true;
      try { progtabs.setPointerCapture(e.pointerId); } catch (err) { /* not a real pointer */ }
      tab.classList.add("dragging");
    }
    const i = tabs.findIndex((t) => t.id === drag.id), r = tab.getBoundingClientRect(), mid = r.left + r.width / 2;
    const next = tab.nextElementSibling, prev = tab.previousElementSibling;
    // (measured where the tab would be without the offset)
    const home = mid - (parseFloat(tab.dataset.dx) || 0);
    const swap = (other, j, dir) => {
      const w = other.getBoundingClientRect().width + 2;   // 2 px gap between tabs
      [tabs[i], tabs[j]] = [tabs[j], tabs[i]];
      if (dir > 0) other.after(tab); else other.before(tab);
      drag.x0 += dir * w;
      dx = e.clientX - drag.x0;
    };
    if (dx > 0 && next && next.classList.contains("tab")) {
      const n = next.getBoundingClientRect();
      if (home + dx > n.left + n.width / 2) swap(next, i + 1, +1);
    } else if (dx < 0 && prev && prev.classList.contains("tab")) {
      const p = prev.getBoundingClientRect();
      if (home + dx < p.left + p.width / 2) swap(prev, i - 1, -1);
    }
    tab.dataset.dx = dx;
    tab.style.transform = `translateX(${dx}px)`;
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const moved = drag.moving;
    drag = null;
    if (moved) { saveState(); renderTabs(); }
  };
  progtabs.addEventListener("pointerup", endDrag);
  progtabs.addEventListener("pointercancel", endDrag);

  // ---------------------------------------------------------------- view: fit, zoom, undo
  // show every block, as big as fits (but no bigger than full size)
  function fit() {
    const v = ws.getMetricsManager().getViewMetrics(false);
    if (!ws.getTopBlocks(false).length) { lookAt(0, 0, 0.8); return; }
    const bb = ws.getBlocksBoundingBox(), margin = 40;
    const w = bb.right - bb.left, h = bb.bottom - bb.top;
    const s = Math.max(0.05, Math.min(1, (v.width - 2 * margin) / w, (v.height - 2 * margin) / h));
    lookAt((bb.left + bb.right) / 2, (bb.top + bb.bottom) / 2, s);
  }
  function lookAt(x, y, s) {   // put workspace point (x, y) in the middle of the view, at scale s
    ws.setScale(s);
    const v = ws.getMetricsManager().getViewMetrics(false);
    ws.scroll(-(x * s - v.width / 2), -(y * s - v.height / 2));
  }
  $("fit").innerHTML = ICONS.fit;
  $("fit").addEventListener("click", fit);
  $("zoomin").addEventListener("click", () => ws.zoomCenter(1));
  $("zoomout").addEventListener("click", () => ws.zoomCenter(-1));
  const undoBtn = $("undo");
  const redoBtn = $("redo"), history = $("history");
  undoBtn.addEventListener("click", () => undo(false));
  redoBtn.addEventListener("click", () => undo(true));
  const updateUndo = () => {
    undoBtn.disabled = !ws.getUndoStack().length && !undeleteNext();
    redoBtn.disabled = !ws.getRedoStack().length;
  };
  ws.addChangeListener(() => setTimeout(updateUndo, 0));
  // The undo and redo buttons sit right below the trash can (not above: the lid opens upward), redo
  // under the can and undo to its left, so the trash can is lifted to make room for them.
  const LIFT = 44, tc = ws.trashcan, placeTrash = tc.position.bind(tc);
  tc.position = (metrics, saved) => {
    placeTrash(metrics, saved);
    tc.top -= LIFT;
    if (tc.svgGroup) tc.svgGroup.setAttribute("transform", `translate(${tc.left},${tc.top})`);
    requestAnimationFrame(placeUndo);
  };
  ws.resize();
  function placeUndo() {
    // (the trash can's focus ring is the size of the can; its sprite image is bigger)
    const tc = ws.trashcan && ws.trashcan.svgGroup, ring = tc && tc.querySelector(".blocklyFocusRing");
    if (!ring) return;
    const r = ring.getBoundingClientRect(), box = $("blockly").getBoundingClientRect();
    history.style.right = box.right - r.right + "px";
    history.style.top = r.bottom - box.top + 10 + "px";
  }
  new ResizeObserver(() => { B.svgResize(ws); requestAnimationFrame(placeUndo); }).observe($("blockly"));
  // ⌘Z / Ctrl+Z undo, ⌘Y / Ctrl+Y (or with Shift+Z) redo, except while typing in a text field
  for (const name of ["undo", "redo"]) B.ShortcutRegistry.registry.unregister(name);
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k !== "z" && k !== "y") return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    e.preventDefault();
    undo(k === "y" || e.shiftKey);
  }, true);

  // ---------------------------------------------------------------- the key
  const shade = $("shade"), keyInput = $("keyinput"), keyNote = $("keynote");
  function askKey(why) {
    shade.classList.add("on");
    document.querySelector("main").inert = true;
    keyNote.textContent = why || "";
    setTimeout(() => keyInput.focus(), 0);
  }
  async function tryKey() {
    keyInput.disabled = true;
    keyNote.textContent = "checking…";
    const r = await checkKey(keyInput.value);
    keyInput.disabled = false;
    if (r.ok) { keyInput.value = ""; shade.classList.remove("on"); document.querySelector("main").inert = false; }
    else { keyNote.textContent = r.why; keyInput.focus(); keyInput.select(); }
  }
  keyInput.addEventListener("keydown", (e) => { if (e.key === "Enter") tryKey(); });
  keyInput.addEventListener("paste", () => setTimeout(tryKey, 0));
  onKeyLost((why) => { stopRun(); askKey(why); });   // e.g. the class key was replaced
  if (!savedKey()) askKey();
  else checkKey(savedKey());   // if it no longer works, onKeyLost asks for the new one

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
  function addTips() { for (const b of ws.getAllBlocks(false)) if (!b._tipped) { b._tipped = true; b.setTooltip(tip(b)); } }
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
  const showRun = (on) => { run.innerHTML = on ? ICONS.stop : ICONS.run; run.title = on ? "stop (Esc)" : "run (Ctrl+Enter)"; run.classList.toggle("on", on); };
  function stopRun() { if (abort) abort.abort(); }
  function clearRun() {   // a different program: forget the last run's values
    for (const pre of watched.values()) pre.parentNode.remove();
    watched.clear();
    interp = null;
    setTranscript("");
    msgs.textContent = "";
    status("");
  }
  async function go() {
    if (abort) { abort.abort(); return; }
    if (!savedKey()) { askKey(); return; }
    const starts = ws.getTopBlocks(true).filter((b) => b.type === "bot_start" && b.isEnabled());
    if (!starts.length) { status("nothing to run: add a “start with” block"); return; }
    for (const b of ws.getAllBlocks(false)) { b.setWarningText(null); running(b, false); }
    status("");
    msgs.textContent = "";
    abort = new AbortController();
    showRun(true);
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
      else if (e.keyLost) status("");
      else {
        console.error(e);
        status(e.message);
        if (e.block && !e.block.isDisposed()) { e.block.setWarningText(e.message); e.block.select(); }
      }
    } finally {
      for (const b of active) if (!b.isDisposed()) running(b, false);
      abort = null;
      showRun(false);
    }
  }
  showRun(false);
  run.addEventListener("click", go);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && abort) abort.abort();
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); }
  });

  activate(tabOf(active) ? active : tabs[0].id);
  placeUndo();
  window.bot = { ws, go, watch, fit, activate, get tabs() { return tabs; }, get interp() { return interp; }, examples };
}
