// The block environment's page: program tabs over the workspace (Blockly); on the left, the toolbox
// and, under it, the transcript view and the user's input box; the run controls (play/pause, step,
// restart); and the OpenRouter key dialog. Programs are saved in localStorage as they change.
import { definePieces, toolbox, theme, newProgram, upgradeProgram, CATEGORIES } from "./pieces.js";
import { Machine, Cancelled } from "./machine.js";
import { renderTranscript } from "./transcript.js";
import { savedKey, checkKey, onKeyLost } from "./openrouter.js";
import { GEOMETRY, afterRender } from "./render.js";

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
const PANEL_W = 300;         // the left panel's width (at least)
const STEP_MS = 50;          // a running program takes at least this long per piece, so that it can be seen

// The toolbox doesn't zoom with the workspace, it's as wide as the left panel, and it only fills the
// panel's top part (Flyout.height): the transcript view is under it.
class Flyout extends B.VerticalFlyout {
  getFlyoutScale() { return FLYOUT_SCALE; }
  position() {
    const tw = this.targetWorkspace;
    const isToolbox = tw && tw.getFlyout(true) === this;   // (not the trash can's)
    if (!isToolbox || !Flyout.height || !this.isVisible() || !tw.isVisible()) return super.position();
    const h = Math.min(Flyout.height, this.targetWorkspace.getMetricsManager().getViewMetrics().height);
    this.height_ = h;
    this.setBackgroundPath(this.getWidth() - this.CORNER_RADIUS, h - 2 * this.CORNER_RADIUS);
    this.positionAt_(this.getWidth(), this.getHeight(), this.getX(), this.getY());
  }
  // a plain rectangle (Blockly rounds the toolbox's outer corners; here it's a panel)
  setBackgroundPath(w, h) {
    const tw = this.targetWorkspace;
    if (!tw || tw.getFlyout(true) !== this) return super.setBackgroundPath(w, h);
    const W = w + this.CORNER_RADIUS, H = h + 2 * this.CORNER_RADIUS;
    this.svgBackground_.setAttribute("d", `M 0,0 h ${W} v ${H} h ${-W} z`);
  }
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
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="#2a9d57"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6" width="4" height="12" rx="1" fill="#d9822b"/><rect x="13.5" y="6" width="4" height="12" rx="1" fill="#d9822b"/></svg>',
  step: '<svg viewBox="0 0 24 24"><path d="M6 6.5v11l9-5.5z" fill="currentColor"/><rect x="15.5" y="6.5" width="2.5" height="11" rx="1" fill="currentColor"/></svg>',
  restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
           '<path d="M5.5 12a6.5 6.5 0 1 0 2-4.7"/><path d="M5 4v4h4"/></svg>',
  dup: '<svg viewBox="0 0 16 16"><rect x="5" y="1.5" width="9.5" height="9.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/>' +
       '<rect class="front" x="1.5" y="5" width="9.5" height="9.5" rx="1.5" stroke="currentColor" stroke-width="1.3"/></svg>',
  // (Jim's paper plane)
  send: '<svg viewBox="0 0 111.02 111.48"><path transform="translate(-38.425,-84.136)" stroke-width="10" stroke-linejoin="round" ' +
        'd="M 52.567223,151.75928 43.425096,190.61331 144.44559,139.87452 43.425096,89.135727 l 9.142127,38.854033 91.878367,11.88476 z"/></svg>',
  fit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
       '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
};

// opts: { storageKey }
export function start(opts) {
  definePieces();
  const ws = B.inject($("blockly"), {
    toolbox: toolbox(Object.keys(CATEGORIES)[0]),
    renderer: "dataflow",
    theme: theme(),
    media: new URL("../lib/blockly/media/", import.meta.url).href,
    sounds: false,
    trashcan: true,
    zoom: { controls: false, wheel: true, startScale: 0.8, maxScale: 2.5, minScale: 0.05, scaleSpeed: 1.1, pinch: true },
    move: { scrollbars: false, drag: true, wheel: false },   // the wheel zooms; dragging the background pans
    plugins: { flyoutsVerticalToolbox: "botFlyout", metricsManager: "botMetrics", connectionChecker: "botChecker" },
  });
  ws.options.moveOptions.drag = true;   // Blockly turns dragging off when there are no scrollbars
  ws.MAX_UNDO = MAX_UNDO;
  window.workspace = ws;

  // ---------------------------------------------------------------- the left panel
  // the toolbox (one tab for now), then a divider, then the transcript view and the input box; another
  // divider on its right edge makes the whole panel wider or narrower
  const tooltabs = $("tooltabs"), convo = $("convo"), divider = $("divider"), vdivider = $("vdivider"), bardivider = $("bardivider");
  // the toolbox's tabs (bot/pieces.js CATEGORIES); the panel is at least as wide as the widest
  const TOOLTAB = opts.storageKey + ":tooltab";
  let minPanelW = 0;
  for (const c of Object.keys(CATEGORIES)) { ws.updateToolbox(toolbox(c)); minPanelW = Math.max(minPanelW, Math.ceil(ws.getFlyout().getWidth())); }
  function showTools(c) {
    ws.updateToolbox(toolbox(c));
    for (const t of tooltabs.children) t.classList.toggle("on", t.dataset.name === c);
    localStorage.setItem(TOOLTAB, c);
  }
  for (const c of Object.keys(CATEGORIES)) el("button", { class: "tooltab", text: c, "data-name": c, onclick: () => showTools(c) }, tooltabs);
  showTools(CATEGORIES[localStorage.getItem(TOOLTAB)] ? localStorage.getItem(TOOLTAB) : Object.keys(CATEGORIES)[0]);
  const WIDTH = opts.storageKey + ":width";
  let panelW = +localStorage.getItem(WIDTH) || Math.max(PANEL_W, minPanelW);
  // (the vertical divider is part of the panel: the toolbox goes under it, the workspace starts after it)
  const VD = 7;
  function placeWidth() {
    panelW = Math.round(Math.max(minPanelW, 200, Math.min(panelW, 0.6 * window.innerWidth)));
    Flyout.minWidth = panelW + VD;
    tooltabs.style.width = panelW + "px";
    bardivider.style.width = VD + "px";   // (the vertical divider, continued up through the bar)
    convo.style.width = panelW + "px";
    divider.style.width = panelW + 1 + "px";   // (over the vertical divider's left border: a clean T where they meet)
    vdivider.style.left = panelW + "px";
    vdivider.style.width = VD + "px";
    $("status").style.left = panelW + VD + 14 + "px";
    ws.getFlyout().reflow();
  }
  placeWidth();
  for (const handle of [vdivider, bardivider]) handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try { handle.setPointerCapture(e.pointerId); } catch (err) { /* not a real pointer */ }
    const grab = e.clientX - $("blockly").getBoundingClientRect().left - panelW;   // (where in the divider it was grabbed)
    const move = (ev) => { panelW = ev.clientX - $("blockly").getBoundingClientRect().left - grab; placeWidth(); };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      localStorage.setItem(WIDTH, String(panelW));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  });
  const SPLIT = opts.storageKey + ":split";
  let split = Math.min(0.85, Math.max(0.15, +localStorage.getItem(SPLIT) || 0.5));
  function placeSplit() {
    const h = $("blockly").clientHeight, y = Math.round(split * h);
    Flyout.height = y;
    divider.style.top = y + "px";
    convo.style.top = y + divider.offsetHeight + "px";
    ws.getFlyout().position();
    fitReply();
  }
  divider.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try { divider.setPointerCapture(e.pointerId); } catch (err) { /* not a real pointer */ }
    const move = (ev) => {
      const r = $("blockly").getBoundingClientRect();
      split = Math.min(0.85, Math.max(0.15, (ev.clientY - r.top) / r.height));
      placeSplit();
    };
    const up = () => {
      divider.removeEventListener("pointermove", move);
      divider.removeEventListener("pointerup", up);
      localStorage.setItem(SPLIT, String(split));
    };
    divider.addEventListener("pointermove", move);
    divider.addEventListener("pointerup", up);
  });

  // ---------------------------------------------------------------- program tabs, saved in localStorage
  const P = opts.storageKey, STATE = P + ":tabs", PROG = (id) => P + ":prog:" + id;
  let tabs, active;
  try { ({ tabs, active } = JSON.parse(localStorage.getItem(STATE)) || {}); } catch (e) { tabs = null; }
  if (!Array.isArray(tabs) || !tabs.length) {
    const id = newId();
    localStorage.setItem(PROG(id), JSON.stringify(newProgram()));
    tabs = [{ id, name: "bot 1" }];
    active = id;
  }
  const saveState = () => localStorage.setItem(STATE, JSON.stringify({ tabs, active }));
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  const tabOf = (id) => tabs.find((t) => t.id === id);
  const programOf = (t) => {
    try { return upgradeProgram(JSON.parse(localStorage.getItem(PROG(t.id)))) || newProgram(); } catch (e) { return newProgram(); }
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
    if (cur) localStorage.setItem(PROG(cur.id), JSON.stringify(B.serialization.workspaces.save(ws)));
  }
  // seq orders the undoable edits and the tab deletions, so that undo knows which came last
  let seq = 0;
  ws.addChangeListener((e) => {
    if (e.isUiEvent || !cur) return;
    if (e.recordUndo) e.botSeq = ++seq;   // the same event object goes on the undo stack
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
  });
  window.addEventListener("pagehide", saveNow);

  function activate(id) {
    const t = tabOf(id) || tabs[0];
    if (cur) {
      saveNow();
      memory.set(cur.id, { undo: ws.getUndoStack().slice(), redo: ws.getRedoStack().slice(), view: { x: ws.scrollX, y: ws.scrollY, scale: ws.scale } });
    }
    cur = t;
    active = t.id;
    restart();
    B.Events.disable();
    try {
      ws.clear();
      try { B.serialization.workspaces.load(programOf(t), ws); }
      catch (e) { console.error(e); setTimeout(() => status("couldn't load all of this program: " + e.message), 0); }
      oneStart();
    } finally { B.Events.enable(); }
    const m = memory.get(t.id), undo = ws.getUndoStack(), redo = ws.getRedoStack();
    undo.length = redo.length = 0;
    if (m) { undo.push(...m.undo); redo.push(...m.redo); }
    if (m) { ws.setScale(m.view.scale); ws.scroll(m.view.x, m.view.y); } else fit();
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
    localStorage.setItem(PROG(t.id), JSON.stringify(newProgram()));
    tabs.push(t);
    activate(t.id);
  }
  function rename(t, nameEl) {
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
      el("div", { class: "tab" + (t === cur ? " on" : ""), "data-id": t.id, title: "double-click to rename" }, progtabs);
      const tab = progtabs.lastChild;
      const name = el("span", { class: "name", text: t.name }, tab);
      name.addEventListener("dblclick", () => rename(t, name));
      el("button", { class: "dup", title: "duplicate", html: ICONS.dup, onclick: () => duplicate(t) }, tab);
      if (tabs.length > 1) el("button", { class: "close", title: "delete", text: "×", onclick: () => close(t) }, tab);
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

  // ---------------------------------------------------------------- exactly one START
  // A program missing its START (e.g. an old save) gets one; extra ones (pasted copies) are plain.
  function oneStart() {
    const starts = ws.getAllBlocks(true).filter((b) => b.isStart_);
    for (const b of starts.slice(1)) b.setStart(false);
    if (starts.length) return;
    const b = ws.newBlock("new_transcript");
    b.setStart(true);
    b.initSvg();
    b.render();
    b.moveBy(40, 40);
  }
  ws.addChangeListener((e) => {
    if (e.type !== B.Events.BLOCK_CREATE) return;
    const created = new Set(e.ids || []);
    const starts = ws.getAllBlocks(true).filter((b) => b.isStart_);
    if (starts.length > 1) for (const b of starts) if (created.has(b.id) && starts.some((o) => o !== b && !created.has(o.id))) b.setStart(false);
  });

  // ---------------------------------------------------------------- view: fit, zoom, undo
  // show every block, as big as fits (but no bigger than full size)
  function fit() {
    const v = ws.getMetricsManager().getViewMetrics(false);
    if (!ws.getTopBlocks(false).length) { lookAt(0, 0, 0.8); return; }
    const bb = blocksBox(), margin = 40;
    const w = bb.right - bb.left, h = bb.bottom - bb.top;
    const s = Math.max(0.05, Math.min(1, (v.width - 2 * margin) / w, (v.height - 2 * margin) / h));
    lookAt((bb.left + bb.right) / 2, (bb.top + bb.bottom) / 2, s);
  }
  // every piece's box (Blockly's own bounding box leaves out the pieces stacked above a piece)
  function blocksBox() {
    const bb = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const b of ws.getAllBlocks(false)) {
      const xy = b.getRelativeToSurfaceXY();
      bb.left = Math.min(bb.left, xy.x); bb.top = Math.min(bb.top, xy.y);
      bb.right = Math.max(bb.right, xy.x + b.width); bb.bottom = Math.max(bb.bottom, xy.y + b.height);
    }
    return bb;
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
  new ResizeObserver(() => { B.svgResize(ws); placeSplit(); requestAnimationFrame(placeUndo); }).observe($("blockly"));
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
  onKeyLost((why) => { pause(); askKey(why); });   // e.g. the class key was replaced
  if (!savedKey()) askKey();
  else checkKey(savedKey());   // if it no longer works, onKeyLost asks for the new one

  // ---------------------------------------------------------------- the transcript view and the input box
  // The view is a probe: it shows whichever transcript a piece returned most recently. The input box
  // only works (and glows) while the program is at a piece that asks the user something: Enter or the
  // send button sends, Shift+Enter makes a new line.
  const feed = $("feed"), reply = $("reply"), sendBtn = $("send");
  sendBtn.innerHTML = ICONS.send;
  let asking = null;   // { resolve, reject } while a piece waits for the user
  function askUser() {
    return new Promise((resolve, reject) => {
      asking = { resolve, reject };
      reply.disabled = sendBtn.disabled = false;
      reply.classList.add("bot-current");
      reply.focus();
    });
  }
  function endAsk() {
    const a = asking;
    asking = null;
    reply.disabled = sendBtn.disabled = true;
    reply.classList.remove("bot-current");
    return a;
  }
  // the input box grows with its text, up to half of the panel's bottom part, and then scrolls
  function fitReply() {
    const max = Math.max(0, Math.floor(convo.clientHeight / 2));
    reply.style.height = "auto";   // (to measure the text: min-height keeps it at least its usual size)
    const want = reply.scrollHeight + 2;   // (+ its borders)
    reply.style.height = Math.min(want, max) + "px";
    reply.style.overflowY = want > max ? "auto" : "hidden";
  }
  reply.addEventListener("input", fitReply);
  function send() {
    if (!asking || !reply.value.trim()) return;
    const text = reply.value;
    reply.value = "";
    fitReply();
    endAsk().resolve(text);
  }
  reply.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  sendBtn.addEventListener("click", send);
  endAsk();

  // ---------------------------------------------------------------- the error balloon
  // A jagged speech balloon pointing right at what's wrong: a slot (named), a slot fed from above
  // ("fromAbove"), a C's mouth (named), or the piece. It follows the view and goes away with any change.
  const oopsEl = $("oops");
  let oops = null;   // { block, site, message }
  function showOops(block, site, message) { oops = { block, site, message }; placeOops(); }
  function hideOops() { oops = null; oopsEl.textContent = ""; oopsEl.style.display = "none"; }
  function sitePoint(block, site) {
    const xy = block.getRelativeToSurfaceXY(), G = GEOMETRY;
    let x = xy.x + block.width, y = xy.y + 12;   // (the piece: its top right)
    if (site === "fromAbove") { x = xy.x + G.SQX + G.SQW / 2; y = xy.y + G.SQH / 2; }
    else if (site && site.startsWith("field:") && block.getField(site.slice(6))) {   // (the widget: its top middle)
      const f = block.getField(site.slice(6)), g = f.getSvgRoot(), m = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(g.getAttribute("transform") || "");
      x = xy.x + (m ? +m[1] : 0) + f.getSize().width / 2; y = xy.y + (m ? +m[2] : 0) + 2;
    }
    else if (site && block.getInput(site) && block.getInput(site).connection) {
      const o = block.getInput(site).connection.getOffsetInBlock();
      x = xy.x + o.x + G.NW / 2; y = xy.y + o.y + G.NH / 2;
    }
    const p = B.utils.svgMath.wsToScreenCoordinates(ws, new B.utils.Coordinate(x, y)), r = $("blockly").getBoundingClientRect();
    return { x: p.x - r.left, y: p.y - r.top };
  }
  function placeOops() {
    if (!oops || oops.block.isDisposed()) { hideOops(); return; }
    const t = sitePoint(oops.block, oops.site), box = $("blockly").getBoundingClientRect();
    oopsEl.style.display = "block";
    oopsEl.innerHTML = "";
    // (it's as big as the pieces are: everything here scales with the zoom)
    const z = ws.scale;
    const label = el("span", { class: "oopsText", text: oops.message }, oopsEl);
    label.style.fontSize = 14 * z + "px";
    const tw = label.offsetWidth, th = label.offsetHeight;
    const rx = tw / 2 + 26 * z, ry = th / 2 + 18 * z;
    // the balloon's center: above the site and to its right (or left, near the right edge), so that
    // the tail comes out of its bottom
    const side = t.x + 2 * rx + 40 * z > box.width - 60 ? -1 : 1;
    const cx = t.x + side * (rx * 0.6 + 10 * z), cy = t.y - 52 * z - ry;
    // jagged: points around an ellipse, alternately out and in (the spikes); the tail is the outward
    // spike on the bottom halfway between the bottom middle and the direction of the site, stretched
    // out to the site
    const N = 44, pts = [];
    const toward = Math.min(5 * Math.PI / 6, Math.max(Math.PI / 6, Math.atan2(t.y - cy, t.x - cx)));
    const aim = (Math.PI / 2 + toward) / 2;
    let tipAt = 0, best = Infinity;
    for (let k = 0; k < N; k++) {
      const a = Math.PI / 2 + (2 * Math.PI * k) / N, r = k % 2 ? 0.84 : 1.06;   // (spikes as long as before, twice as many)
      pts.push([cx + r * rx * Math.cos(a), cy + r * ry * Math.sin(a)]);
      const da = Math.abs(Math.atan2(Math.sin(a - aim), Math.cos(a - aim)));
      if (k % 2 === 0 && da < best) { best = da; tipAt = k; }
    }
    pts[tipAt] = [t.x, t.y];
    const svgNS = "http://www.w3.org/2000/svg";
    const s = document.createElementNS(svgNS, "svg");
    s.setAttribute("width", box.width); s.setAttribute("height", box.height);
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", "M " + pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" L ") + " Z");
    path.style.strokeWidth = 2 * z;
    s.appendChild(path);
    oopsEl.insertBefore(s, label);
    label.style.left = cx - tw / 2 + "px";
    label.style.top = cy - th / 2 + "px";
  }
  new ResizeObserver(() => { if (oops) placeOops(); }).observe($("blockly"));

  // ---------------------------------------------------------------- running
  // idle → running ⇄ paused → done (or error). ▶ runs (or goes on; at the end, starts over), ⏸ pauses
  // after the current piece, ▶| does one piece and pauses (at the end, nothing), ↺ clears everything
  // and waits at the beginning. A piece can take a while (waiting for the user): pausing then lets it
  // finish and stops after it, so sending a message while paused (or stepping) is one step.
  const playBtn = $("run"), stepBtn = $("step"), restartBtn = $("restart");
  stepBtn.innerHTML = ICONS.step;
  restartBtn.innerHTML = ICONS.restart;
  let machine = null, state = "idle", current = null, pending = null, driving = false, aborter = null;
  function status(t, quiet) { const s = $("status"); s.textContent = t || ""; s.className = quiet ? "quiet" : ""; s.title = t || ""; }
  const glow = (b) => {
    if (current && !current.isDisposed() && current.getSvgRoot()) current.getSvgRoot().classList.remove("bot-current");
    current = b;
    if (b && b.getSvgRoot()) b.getSvgRoot().classList.add("bot-current");
    drawHighlights();
  };
  // The highlights (the selected piece, the running piece) are drawn as copies of the pieces'
  // outlines in Blockly's bubble layer, which is in front of every piece: a piece's own outline is
  // covered by the pieces stacked on it (they're its children, drawn after it).
  const highlights = B.utils.dom.createSvgElement("g", { class: "dfHighlights" }, ws.getBubbleCanvas());
  let dragging = false, highlightQueued = false;
  function drawHighlights() {
    highlights.textContent = "";
    const sel = B.common.getSelected();
    const items = [];
    if (sel && sel.pathObject && !dragging && !sel.isInFlyout && !sel.isDisposed()) items.push([sel, "dfSelected"]);
    if (current && !current.isDisposed() && current.pathObject) items.push([current, "dfRunning"]);
    for (const [b, cls] of items) {
      const xy = b.getRelativeToSurfaceXY();
      B.utils.dom.createSvgElement("path", { class: cls, d: b.pathObject.svgPath.getAttribute("d"), transform: `translate(${xy.x},${xy.y})` }, highlights);
    }
  }
  const queueHighlights = () => {
    if (highlightQueued) return;
    highlightQueued = true;
    requestAnimationFrame(() => { highlightQueued = false; drawHighlights(); });
  };
  afterRender.add(queueHighlights);
  ws.addChangeListener((e) => {
    if (e.type === B.Events.BLOCK_DRAG) dragging = !!e.isStart;
    queueHighlights();
  });
  function setState(s) {
    state = s;
    const running = s === "running";
    playBtn.innerHTML = running ? ICONS.pause : ICONS.play;
    playBtn.title = running ? "pause (Ctrl+Enter)" : "run (Ctrl+Enter)";
    playBtn.classList.toggle("on", running);
  }
  function restart() {
    clearRun();
    setState("idle");
  }
  function clearRun() {   // forget the last run: its machine, glow, transcript view, error, and question
    machine = null;
    if (aborter) { aborter.abort(); aborter = null; }   // (e.g. an LLM call under way)
    if (asking) endAsk().reject(new Cancelled());
    glow(null);
    renderTranscript(feed, []);
    status("");
    hideOops();
  }
  function begin() {   // a new run, from START; false if there's nothing to run
    clearRun();
    aborter = new AbortController();
    const signal = aborter.signal;
    // what the pieces get from outside the program (see pieces.js)
    const outside = { askUser, signal, preview: (v) => { if (!signal.aborted && Array.isArray(v)) renderTranscript(feed, v); } };
    try { machine = new Machine(ws, outside); return true; } catch (e) { fail(e); return false; }
  }
  // one piece; false if the program can't go on
  function stepOnce() {
    if (!machine || machine.done) return Promise.resolve(false);
    const m = machine;
    pending = (async () => {
      try {
        const r = await m.step(glow);
        if (machine !== m) return false;   // started over meanwhile
        glow(r.block);
        if (r.type === "Transcript") renderTranscript(feed, r.value);
        if (m.done) setState("done");
        return !m.done;
      } catch (e) {
        if (!(e instanceof Cancelled) && machine === m) fail(e);
        return false;
      } finally { pending = null; }
    })();
    return pending;
  }
  function fail(e) {
    setState("error");
    // (the piece is selected, not glowing: it's where the error is, not where the program is)
    if (e.block && !e.block.isDisposed()) { glow(null); B.getFocusManager().focusNode(e.block); showOops(e.block, e.site, e.message); }
    else { status(e.message); console.error(e); }
  }
  // runs pieces while the state is "running" (finishing a piece that's under way first)
  async function drive() {
    if (driving) return;
    driving = true;
    try {
      if (pending && !(await pending)) return;
      while (state === "running") {
        const t0 = performance.now();
        if (!(await stepOnce())) break;
        const wait = STEP_MS - (performance.now() - t0);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
    } finally { driving = false; }
  }
  function play() {
    if (state === "running") { pause(); return; }
    if (state === "idle" || state === "done" || state === "error") { if (pending || !begin()) return; }
    setState("running");
    drive();
  }
  function pause() { if (state === "running") setState("paused"); }
  // (at the end, or stopped at an error, step does nothing: it can be pressed many times to walk
  // through a program without starting it over; ▶ starts it over)
  async function step() {
    if (state === "running") { pause(); return; }
    if (pending || state === "done" || state === "error") return;
    if (state === "idle" && !begin()) return;
    setState("paused");
    if ((await stepOnce()) && state === "running") drive();   // (▶ was pressed while the piece was under way)
  }
  playBtn.addEventListener("click", play);
  stepBtn.addEventListener("click", step);
  restartBtn.addEventListener("click", restart);
  // changing the program while it's running (or paused) starts it over
  ws.addChangeListener((e) => {
    if (e.isUiEvent) { if (oops) placeOops(); return; }   // (panning and zooming: the balloon follows)
    hideOops();   // any real change takes the error away
    if (state !== "idle") restart();
  });
  setState("idle");
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") pause();
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); play(); }
  });

  activate(tabOf(active) ? active : tabs[0].id);
  placeSplit();
  placeUndo();
  window.bot = { ws, fit, activate, play, pause, step, restart, get tabs() { return tabs; }, get machine() { return machine; }, get state() { return state; } };
}
