// The block environment's page: program tabs over the workspace (Blockly); on the left, the toolbox
// and, under it, the transcript view and the user's input box; the run controls (play/pause, step,
// restart); and the OpenRouter key dialog. Programs are saved in localStorage as they change.
import { definePieces, toolbox, theme, newProgram, upgradeProgram } from "./pieces.js";
import { Machine, Cancelled } from "./machine.js";
import { renderTranscript, clearTranscript, markLine, SEND_ICON } from "./transcript.js";
import { installKeyDialog } from "./keydialog.js";
import { GEOMETRY, afterRender } from "./render.js";
import { installDragging } from "./drag.js";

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

const FLYOUT_SCALE = 0.9;    // the toolbox's blocks stay this size, however the workspace is zoomed
const MAX_UNDO = 10000;      // undo steps (Blockly events) kept per program: hours of work, a few MB at most
// the left panel's width, to begin with: wide enough that "stopped because the program was changed"
// (238 px at 12 px Helvetica Neue, 234 in Arial) fits on one line with its rules (2 × 24 px), gaps
// (2 × 10 px), and the transcript's padding (2 × 10 px), with room for a scrollbar (Windows: ~17 px)
const PANEL_W = 360;
const STEP_MS = 100;         // a running program takes at least this long per piece, so that it can be seen

// The toolbox and the trash can's list are both this flyout.
//
// The toolbox doesn't zoom with the workspace, and it's as wide as the left panel. Its pieces are
// centered, in sections, each under a label between two rules (arrange).
//
// The trash can's list (what can be restored) is a speech balloon from the trash can, whose lid stays
// open while it's shown. The balloon (body and tail, one outline, with a drop shadow) is drawn behind
// the list (balloon), with padding around it. The list is as wide as its widest piece, as tall as its
// contents up to a margin below the top, and its bottom is above the trash can (TRASH).
//
// Both scroll with a native scrollbar, the same as the transcript's. Blockly's own is hidden
// (bot.css), and a thin scrolling strip (attachStrip) stands for it, in step with the list: the
// strip's scroll sets the list's, the wheel scrolls the strip, and the list's own scrolling (dragging
// its background) moves the strip (setMetrics_).
const TRASH = { M: 18, PAD: 12, R: 12, TAIL: 20, TAILW: 26, GAP: 18, CAN: 47 };   // (GAP: clears the open lid; CAN: the trash can's width)
class Flyout extends B.VerticalFlyout {
  getFlyoutScale() { return FLYOUT_SCALE; }
  isToolbox() { const tw = this.targetWorkspace; return !!tw && tw.getFlyout(true) === this; }   // (not the trash can's)
  // a plain rectangle (Blockly rounds the toolbox's outer corners; here it's a panel; the trash can's
  // list is inside its balloon)
  setBackgroundPath(w, h) {
    if (!this.isToolbox()) this.svgBackground_.classList.add("dfTrashList");
    const W = w + this.CORNER_RADIUS, H = h + 2 * this.CORNER_RADIUS;
    this.svgBackground_.setAttribute("d", `M 0,0 h ${W} v ${H} h ${-W} z`);
  }
  reflowInternal_() {
    super.reflowInternal_();
    if (!this.isToolbox()) {   // as wide as its widest piece (and the strip, if it scrolls), its pieces centered
      const s = this.workspace_.scale, sw = this.strip && this.trashBox().scrolls ? this.stripW : 0;
      const widest = Math.max(0, ...this.getContents().map((i) => i.getElement().getBoundingRectangle().getWidth()));
      this.width_ = Math.ceil((widest + 2 * this.MARGIN) * s + sw);
      this.centerWidth = this.width_ - sw;
      this.arrange();
      this.position();
      return;
    }
    if (Flyout.minWidth && this.width_ < Flyout.minWidth) {
      this.width_ = Flyout.minWidth;
      this.position();
      this.targetWorkspace.resizeContents();
      this.targetWorkspace.recordDragTargets();
      // the workspace was placed for the narrower width: place it again (same scroll, so it doesn't move)
      const ws = this.targetWorkspace;
      ws.scroll(ws.scrollX, ws.scrollY, false);
    }
    this.arrange();
  }
  // each piece and label centered (left of the scroll strip), and a rule on either side of each label
  arrange() {
    const fw = this.workspace_, s = fw.scale, w = (this.centerWidth || this.width_) / s, GAP = 10;
    if (this.rules && this.rules.parentNode) this.rules.remove();
    this.rules = B.utils.dom.createSvgElement("g", { class: "dfRules" }, fw.getCanvas());
    for (const item of this.getContents()) {
      const e = item.getElement();
      if (!e || !e.getBoundingRectangle || item.getType() === "sep") continue;
      const r = e.getBoundingRectangle();
      e.moveBy((w - (r.right - r.left)) / 2 - r.left, 0);
      if (e.isLabel && e.isLabel()) {
        const q = e.getBoundingRectangle(), y = (q.top + q.bottom) / 2;
        B.utils.dom.createSvgElement("line", { x1: this.MARGIN, x2: q.left - GAP, y1: y, y2: y }, this.rules);
        B.utils.dom.createSvgElement("line", { x1: q.right + GAP, x2: w - this.MARGIN, y1: y, y2: y }, this.rules);
      }
    }
    this.fitStrip();
  }
  // the trash can's list: above the trash can, in its balloon
  position() {
    if (this.isToolbox() || !this.balloon) return super.position();
    if (!this.isVisible() || !this.targetWorkspace.isVisible()) return;
    const { tipX, tipY, bottom, H, scrolls } = this.trashBox(), { M, PAD } = TRASH, W = this.width_;
    const x = Math.round(this.targetWorkspace.getMetricsManager().getSvgMetrics().width - M - PAD - W), y = Math.round(bottom - H);
    this.height_ = H;
    this.setBackgroundPath(W - this.CORNER_RADIUS, H - 2 * this.CORNER_RADIUS);
    this.positionAt_(W, H, x, y);
    this.drawBalloon(x, y, W, H, tipX, tipY);
    if (this.strip) Object.assign(this.strip.style, { display: scrolls ? "" : "none", left: x + W - this.stripW + "px", top: y + "px", height: H + "px", width: this.stripW + "px" });
    this.fitStrip();
  }
  // where the trash can's list goes: the tail's tip (above the open lid), the list's bottom edge, its
  // height (its contents', up to a margin below the top), and whether it has to scroll
  trashBox() {
    const tc = this.targetWorkspace.trashcan, { M, PAD, TAIL, GAP, CAN } = TRASH, s = this.workspace_.scale;
    const tipX = tc.left + CAN / 2, tipY = tc.top - GAP, bottom = tipY - TAIL - PAD;
    const contentH = (Math.max(0, ...this.getContents().map((i) => i.getElement().getBoundingRectangle().bottom)) + this.MARGIN) * s;
    const room = bottom - M - PAD;
    return { tipX, tipY, bottom, H: Math.round(Math.max(48, Math.min(contentH, room))), scrolls: contentH > room + 1 };
  }
  // one outline around the body (the list, with padding) and the tail, pointing at the trash can
  drawBalloon(x, y, W, H, tipX, tipY) {
    const { PAD, R, TAILW } = TRASH, L = x - PAD, T = y - PAD, Rt = x + W + PAD, Bt = y + H + PAD;
    const c = Math.min(Math.max(tipX, L + R + TAILW / 2), Rt - R - TAILW / 2);   // (the tail's base, on the bottom edge)
    this.balloon.firstElementChild.setAttribute("d", `M ${L + R},${T} H ${Rt - R} A ${R},${R} 0 0 1 ${Rt},${T + R} V ${Bt - R} A ${R},${R} 0 0 1 ${Rt - R},${Bt} ` +
      `H ${c + TAILW / 2} L ${tipX},${tipY} L ${c - TAILW / 2},${Bt} H ${L + R} A ${R},${R} 0 0 1 ${L},${Bt - R} V ${T + R} A ${R},${R} 0 0 1 ${L + R},${T} Z`);
    this.balloon.style.display = "";
  }
  hide() {
    super.hide();
    if (!this.isToolbox()) {
      if (this.balloon) this.balloon.style.display = "none";
      if (this.strip) this.strip.style.display = "none";
    }
  }
  // the native scrollbar: a strip (an element with a child as tall as the list's scroll range)
  attachStrip(el, width) {
    this.strip = el;
    this.stripW = width;
    el.addEventListener("scroll", () => { const sb = this.workspace_.scrollbar; if (sb) sb.setY(el.scrollTop); });
  }
  // (only while it's shown: hidden, its height is 0, and the range would come out wrong; it's fitted
  // again whenever it's shown, and on each turn of the wheel)
  fitStrip() {
    const st = this.strip, m = this.workspace_.getMetricsManager();
    if (!st || !st.clientHeight) return;
    st.firstElementChild.style.height = Math.max(0, m.getScrollMetrics().height - m.getViewMetrics().height + st.clientHeight) + "px";
    this.syncStrip();
  }
  syncStrip() {
    const st = this.strip;
    if (!st || !st.clientHeight || !this.isVisible()) return;
    const m = this.workspace_.getMetricsManager(), top = m.getViewMetrics().top - m.getScrollMetrics().top;
    if (Math.abs(st.scrollTop - top) > 1) st.scrollTop = top;
  }
  setMetrics_(a) {
    super.setMetrics_(a);
    this.syncStrip();
  }
  // the wheel scrolls the strip, which scrolls the list (one source of truth)
  wheel_(e) {
    if (!this.strip) return super.wheel_(e);
    e.preventDefault();
    e.stopPropagation();
    this.fitStrip();
    this.strip.scrollTop += B.browserEvents.getScrollDeltaPixels(e).y;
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
  send: SEND_ICON,
  fit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
       '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
};

// The context menus.
// - A piece: Duplicate and Delete. For START and the pieces it feeds, which can't be deleted, those are
//   there but disabled, saying why (rather than no menu at all, which looks like an error). No "Inline
//   Inputs" / "External Inputs", which this renderer ignores.
// - The workspace: Undo, Redo, Clean up Blocks (a row of programs, left to right: see cleanUp), and
//   "Delete all blocks" (Blockly says "Delete N Blocks", which looks like a piece's menu).
// All of them are undoable.
function contextMenus(ws) {
  const R = B.ContextMenuRegistry.registry;
  if (R.getItem("blockInline")) R.unregister("blockInline");
  const del = R.getItem("workspaceDelete");
  if (del) del.displayText = () => "Delete all blocks";
  const inStart = (b) => !!b && !b.isInFlyout && (b.isStart_ || b.getDescendants(false).some((d) => d.isStart_));
  for (const [id, text, weight] of [["dfNoDuplicate", "Can't duplicate starting block", 1], ["dfNoDelete", "Can't delete starting block", 6]]) {
    if (R.getItem(id)) R.unregister(id);
    R.register({ id, weight, scopeType: B.ContextMenuRegistry.ScopeType.BLOCK, displayText: text,
      preconditionFn: (scope) => (inStart(scope.block) ? "disabled" : "hidden"), callback: () => {} });
  }
  ws.cleanUp = () => cleanUp(ws);
}

// "Clean up": the programs (each top piece with everything plugged into it, the pieces stacked above
// included) in a row, left to right in the order they were, their tops aligned, so none overlaps
// another. One change, so one undo puts them back.
function cleanUp(ws) {
  const GAP = 40;
  const units = ws.getTopBlocks(false).map((b) => ({ b, r: b.getBoundingRectangle() })).sort((p, q) => p.r.left - q.r.left);
  if (!units.length) return;
  const top = Math.min(...units.map((u) => u.r.top));
  let x = units[0].r.left;
  B.Events.setGroup(true);
  try {
    for (const { b, r } of units) {
      b.moveBy(x - r.left, top - r.top);
      x += r.right - r.left + GAP;
    }
  } finally { B.Events.setGroup(false); }
}

// The trash can is a stack: the latest deletion is on top, even if the same thing was deleted before
// (Blockly keeps the older place for a duplicate), and taking something out of it takes it off.
function tidyTrash(ws) {
  const tc = ws.trashcan;
  if (!tc) return;
  const clean = (json) => JSON.stringify(tc.cleanBlockJson(JSON.parse(JSON.stringify(json))));
  ws.addChangeListener((e) => {
    if (e.type === B.Events.BLOCK_DELETE && e.oldJson && !e.wasShadow) {   // (after Blockly's own listener)
      const j = clean(e.oldJson), i = tc.contents.indexOf(j);
      if (i > 0) { tc.contents.splice(i, 1); tc.contents.unshift(j); }
    }
  });
  // (a piece dragged out of the trash's list is copied into the workspace here: Blockly's events come
  // later, when the list is already closed, so they can't tell where a new piece came from)
  const DS = B.dragging.BlockDragStrategy.prototype, getTarget = DS.getTargetBlock;
  DS.getTargetBlock = function (...args) {
    const src = this.block, fromTrash = !!(src && src.isInFlyout && tc.flyout && src.workspace === tc.flyout.getWorkspace());
    const json = fromTrash ? clean(B.serialization.blocks.save(src.getRootBlock())) : null;
    const target = getTarget.apply(this, args);
    if (fromTrash && target !== src) {
      const i = tc.contents.indexOf(json);
      if (i >= 0) tc.contents.splice(i, 1);
      if (!tc.contents.length && tc.svgGroup) tc.svgGroup.classList.remove("blocklyTrashFull");
    }
    return target;
  };
}

// opts: { storageKey, uiKey, simple }
//   storageKey  localStorage prefix of the program tabs (days 2–4 share theirs)
//   uiKey       localStorage prefix of this page's own settings: the left panel's tab and width, and
//               "Show all" (default: storageKey)
//   simple      a list of pieces: the toolbox shows just those, without sections, and a "Show all"
//               checkbox at its top shows the whole toolbox instead (Days 2 and 3); without it, the
//               whole toolbox, and no checkbox
export function start(opts) {
  definePieces();
  const UI = opts.uiKey || opts.storageKey;
  const SHOWALL = UI + ":showAll", showAllBox = $("showall"), simple = opts.simple || null;
  const SHOWALL_H = 40;   // (the room above the pieces for the checkbox, in the toolbox's units)
  let showAll = !simple || localStorage.getItem(SHOWALL) === "true";
  const currentToolbox = () => (simple ? toolbox(showAll ? null : simple, SHOWALL_H) : toolbox());
  const ws = B.inject($("blockly"), {
    toolbox: toolbox(),
    renderer: "dataflow",
    theme: theme(),
    media: new URL("../lib/blockly/media/", import.meta.url).href,
    sounds: false,
    trashcan: true,
    zoom: { controls: false, wheel: true, startScale: 0.8, maxScale: 2.5, minScale: 0.05, scaleSpeed: 1.1, pinch: true },
    move: { scrollbars: false, drag: true, wheel: false },   // the wheel zooms; dragging the background pans
    plugins: { flyoutsVerticalToolbox: "botFlyout", metricsManager: "botMetrics", connectionChecker: "botChecker", connectionPreviewer: "botPreviewer" },
  });
  ws.options.moveOptions.drag = true;   // Blockly turns dragging off when there are no scrollbars
  contextMenus(ws);
  tidyTrash(ws);
  installDragging(ws);
  ws.MAX_UNDO = MAX_UNDO;
  window.workspace = ws;

  // ---------------------------------------------------------------- the left panel
  // Two tabs: the toolbox (for building) and the transcript view with the user's input box (for
  // running); a divider on its right edge makes the panel wider or narrower.
  const tooltabs = $("tooltabs"), convo = $("convo"), vdivider = $("vdivider"), bardivider = $("bardivider"), strip = $("toolscroll");
  // the native scrollbars (see Flyout): the toolbox's, and the trash can's list's (in its balloon)
  const SW = Math.max(12, strip.offsetWidth - strip.clientWidth);   // (the scrollbar's width: 0 for overlay scrollbars)
  const tbox = ws.getFlyout();
  tbox.attachStrip(strip, SW);
  if (ws.trashcan && ws.trashcan.flyout) {
    const tf = ws.trashcan.flyout, tc = ws.trashcan;
    tf.balloon = $("trashballoon");
    tf.attachStrip($("trashscroll"), SW);
    tf.balloon.firstElementChild.addEventListener("wheel", (e) => tf.wheel_(e), { passive: false });   // (its padding too)
    // the lid stays open while the list is shown: it's what the balloon comes from
    const setLid = tc.setLidOpen.bind(tc);
    tc.setLidOpen = (open) => setLid(open || tc.contentsIsOpen());
    const open = tc.openFlyout.bind(tc), close = tc.closeFlyout.bind(tc);
    tc.openFlyout = () => { open(); setLid(true); };
    tc.closeFlyout = () => { close(); setLid(false); };
  }
  ws.updateToolbox(toolbox());   // (the whole toolbox, the widest: what the panel is at least as wide as)
  const minPanelW = Math.ceil(ws.getFlyout().getWidth());   // (at least as wide as the widest piece in it)
  if (simple) ws.updateToolbox(currentToolbox());
  // "Show all" (only with a simple toolbox): on the toolbox, at its top
  if (simple) {
    const cb = showAllBox.querySelector("input");
    cb.checked = showAll;
    cb.addEventListener("change", () => {
      showAll = cb.checked;
      localStorage.setItem(SHOWALL, String(showAll));
      ws.updateToolbox(currentToolbox());
      tbox.reflow();
      tbox.fitStrip();
    });
  }
  const PANEL = UI + ":panel", PANELS = ["Toolbox", "Transcript"];
  function showPanel(name) {
    for (const t of tooltabs.children) t.classList.toggle("on", t.dataset.name === name);
    convo.style.display = name === "Transcript" ? "flex" : "none";   // (over the toolbox)
    strip.style.display = name === "Toolbox" ? "" : "none";
    showAllBox.style.display = simple && name === "Toolbox" ? "" : "none";
    if (name === "Toolbox") tbox.fitStrip();
    localStorage.setItem(PANEL, name);
    if (name === "Transcript") fitReply();
  }
  for (const name of PANELS) el("button", { class: "tooltab", text: name, "data-name": name, onclick: () => showPanel(name) }, tooltabs);
  const WIDTH = UI + ":width";
  let panelW = +localStorage.getItem(WIDTH) || Math.max(PANEL_W, minPanelW);
  // (the vertical divider is part of the panel: the toolbox goes under it, the workspace starts after it)
  const VD = 7;
  function placeWidth() {
    panelW = Math.round(Math.max(minPanelW, 200, Math.min(panelW, 0.6 * window.innerWidth)));
    Flyout.minWidth = panelW + VD;
    tbox.centerWidth = panelW - SW;   // (the pieces are centered left of the scroll strip)
    tooltabs.style.width = panelW + "px";
    bardivider.style.width = VD + "px";   // (the vertical divider, continued up through the bar)
    convo.style.width = panelW + "px";
    strip.style.left = panelW - SW + "px";
    showAllBox.style.width = panelW - SW + "px";
    strip.style.width = SW + "px";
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
  new ResizeObserver(() => { B.svgResize(ws); fitReply(); tbox.fitStrip(); requestAnimationFrame(placeUndo); }).observe($("blockly"));
  // ⌘Z / Ctrl+Z undo, ⌘Y / Ctrl+Y (or with Shift+Z) redo, except while typing in a text field
  for (const name of ["undo", "redo"]) B.ShortcutRegistry.registry.unregister(name);
  // Pieces aren't shown selected (Jim, 2026-12-08), so the keys that change the selected piece would
  // change one that doesn't look selected (Backspace deleting a piece the student last clicked, say):
  // they're off. Deleting, duplicating, and moving are by the context menu, the trash can, and drags.
  for (const name of ["delete", "cut", "copy", "paste", "duplicate", "disconnect", "start_move", "start_move_stack"]) {
    if (B.ShortcutRegistry.registry.getRegistry()[name]) B.ShortcutRegistry.registry.unregister(name);
  }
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
  installKeyDialog({ behind: document.querySelector("main"), lost: () => pause() });   // (pause: e.g. the class key was replaced)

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
  // A jagged speech balloon pointing right at what's wrong: a slot (named), a C's mouth (named), a
  // widget ("field:NAME"), or the piece. It follows the view and goes away with any change.
  const oopsEl = $("oops");
  let oops = null;   // { block, site, message }
  function showOops(block, site, message) { oops = { block, site, message }; placeOops(); }
  function hideOops() { oops = null; oopsEl.textContent = ""; oopsEl.style.display = "none"; }
  function sitePoint(block, site) {
    const xy = block.getRelativeToSurfaceXY(), G = GEOMETRY;
    let x = xy.x + block.width, y = xy.y + 12;   // (the piece: its top right)
    if (site && site.startsWith("field:") && block.getField(site.slice(6))) {   // (the widget: its top middle)
      const f = block.getField(site.slice(6)), g = f.getSvgRoot(), m = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(g.getAttribute("transform") || "");
      x = xy.x + (m ? +m[1] : 0) + f.getSize().width / 2; y = xy.y + (m ? +m[2] : 0) + 2;
    }
    else if (site && block.getInput(site) && block.getInput(site).connection) {
      const o = block.getInput(site).connection.getOffsetInBlock(), def = block.piece && block.piece.inputs.find((d) => d.name === site);
      if (def && def.side === "right") { x = xy.x + o.x - G.TD / 2; y = xy.y + o.y + G.TH / 2; }   // (a Boolean notch on the right edge: its middle)
      else { x = xy.x + o.x + G.NW / 2; y = xy.y + o.y + G.NH / 2; }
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
  // The running piece's highlight is drawn as a copy of its outline in Blockly's bubble layer, which
  // is in front of every piece: a piece's own outline is covered by the pieces stacked on it (they're
  // its children, drawn after it). (Pieces aren't shown selected: Jim, 2026-12-08. Its yellow outline
  // is the running piece's now.)
  const highlights = B.utils.dom.createSvgElement("g", { class: "dfHighlights" }, ws.getBubbleCanvas());
  let highlightQueued = false;
  function drawHighlights() {
    highlights.textContent = "";
    const items = [];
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
  ws.addChangeListener(() => queueHighlights());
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
  // An edit stops the run, but the transcript view stays, to be looked at, until the next run starts
  // (at START, with a new transcript). A reply that was still coming in stays as far as it got.
  // If it was under way (not already finished or stopped), the transcript ends with a line that says why.
  function halt() {
    const underWay = state === "running" || state === "paused";
    clearRun(true);
    const t = feed.dfShown, last = t && t[t.length - 1];
    if (last && last.streaming) renderTranscript(feed, Object.freeze([...t.slice(0, -1), Object.freeze({ ...last, streaming: false, stopped: true })]));
    if (underWay) markLine(feed, "stopped because the program was changed", "end");
    setState("idle");
  }
  function clearRun(keepView) {   // forget the last run: its machine, glow, transcript view (unless keepView), error, and question
    machine = null;
    if (aborter) { aborter.abort(); aborter = null; }   // (e.g. an LLM call under way)
    if (asking) endAsk().reject(new Cancelled());
    glow(null);
    if (!keepView) clearTranscript(feed);
    status("");
    hideOops();
  }
  function begin() {   // a new run, from START; false if there's nothing to run
    clearRun();
    showPanel("Transcript");   // (running is what the transcript view is for)
    aborter = new AbortController();
    const signal = aborter.signal;
    // what the pieces get from outside the program (see pieces.js)
    const outside = { askUser, signal, preview: (v) => { if (!signal.aborted && Array.isArray(v)) renderTranscript(feed, v); } };
    try { machine = new Machine(ws, outside); } catch (e) { fail(e); return false; }
    markLine(feed, "beginning of execution", "begin");
    return true;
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
        if (m.done) { glow(null); markLine(feed, "end of execution", "end"); setState("done"); }   // (the glow stops; a line ends the transcript)
        return !m.done;
      } catch (e) {
        if (!(e instanceof Cancelled) && machine === m) {
          fail(e);
          markLine(feed, "stopped because of an error: " + e.message, "end");   // (the balloon goes away at the next change; this stays)
        }
        return false;
      } finally { pending = null; }
    })();
    return pending;
  }
  function fail(e) {
    setState("error");
    // (the piece is selected, not glowing: it's where the error is, not where the program is)
    glow(null);
    if (e.block && !e.block.isDisposed()) { B.getFocusManager().focusNode(e.block); showOops(e.block, e.site, e.message); }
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
  // changing the program while it's running (or paused) stops it (the transcript view stays)
  ws.addChangeListener((e) => {
    if (e.isUiEvent) { if (oops) placeOops(); return; }   // (panning and zooming: the balloon follows)
    hideOops();   // any real change takes the error away
    if (state !== "idle") halt();
  });
  // Deleting a piece selects nothing: Blockly moves the focus (which is the selection) to a piece nearby.
  ws.addChangeListener((e) => {
    if (e.type !== B.Events.BLOCK_DELETE) return;
    setTimeout(() => {
      const sel = B.common.getSelected();
      if (sel && !sel.isDisposed() && sel.workspace === ws && !(B.getFocusManager().getFocusedNode() || {}).isInFlyout) {
        B.getFocusManager().focusNode(ws);   // (the workspace itself: focusTree would give it back to the piece)
        drawHighlights();
      }
    }, 0);
  });
  setState("idle");
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") pause();
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); play(); }
  });

  activate(tabOf(active) ? active : tabs[0].id);
  showPanel(PANELS.includes(localStorage.getItem(PANEL)) ? localStorage.getItem(PANEL) : PANELS[0]);
  placeUndo();
  window.bot = { ws, fit, activate, play, pause, step, restart, get tabs() { return tabs; }, get machine() { return machine; }, get state() { return state; } };
}
