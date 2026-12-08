// Dragging, previewing, and dropping pieces: what makes them easy to put together.
//
// The rule: the slot (or plug) a piece is being dropped on stays exactly where it is on the
// workspace, and the preview is exactly what the drop will make.
//
// - The preview (Blockly's insertion marker: a pale copy of the dragged piece, really connected where
//   it would go) is a copy of everything being dragged, not just the piece that was grabbed, so the
//   pieces it's dropped on take the shape they'll have.
// - Taking that shape moves the target connection: a mouth gets taller, a piece below grows upward,
//   a condition makes a bar taller, a C gets wider. Then the dragged piece was no longer near it, the
//   preview went away, the target shrank back, and so on, every frame. So while the preview is shown,
//   the target's program is moved (without events: a preview isn't a change) so that the target
//   connection is where it was, and when the preview goes away, the program goes back where it was.
// - The drop does the same, as part of the drop (one undo step): the program that's dropped on (or,
//   when the dragged piece is the one below, the dragged piece) is moved so that the target connection
//   stays put, for as long as the pieces keep changing after the drop (a stretched piece is drawn
//   again a frame later, "append tool result" adds a gap after the change).
// - The snap radius is bigger than Blockly's 28 workspace units (about 22 px at the start's zoom), and
//   never less than SNAP.px on the screen when zoomed out; a preview that's shown stays shown a bit
//   farther than it takes to show it, so it doesn't flicker at the edge.
// - Second outputs snap too (Jim: shapes are types, so whatever fits should snap): a "last message"'s
//   square plug to a free square slot of a condition, a hook to a free Boolean slot of one (or its
//   empty notch), and a "contains"'s square slot to a free square plug. These aren't Blockly
//   connections (a piece has one parent), so each one is offered as the real connection that makes
//   that pairing: the dragged piece into the repeat's mouth or above the if, above the pieces of its
//   kind that are already paired (so it takes the next slot), or the condition into its notch or slot.
// - Only a piece that was just dropped (and didn't connect) is ever bumped away from a connection,
//   and pieces taken out of the toolbox stay under the pointer where they were grabbed (see below).
import { afterRender, GEOMETRY as G } from "./render.js";
import { condOf, feedSpine, firstTopDef, emptyBoolSlots, hasMessagePlug, hasHook } from "./pieces.js";

const B = window.Blockly;

export const SNAP = {
  radius: 48,        // a connection this close (in workspace units) is offered
  px: 38,            // or this close on the screen, when zoomed out
  keep: 1.4,         // an offered one stays offered until it's this many times as far
  preference: 16,    // and another one has to be this much closer (workspace units) to take its place
};
function setRadii(ws) {
  const r = Math.max(SNAP.radius, SNAP.px / (ws.scale || 1));
  Object.assign(B.config, { snapRadius: r, connectingSnapRadius: r * SNAP.keep, currentConnectionPreference: SNAP.preference });
}

// a connection's place on the workspace (its block's place plus its offset: Blockly's own x and y
// are only updated when its block is moved or drawn)
const where = (c) => {
  const xy = c.getSourceBlock().getRelativeToSurfaceXY(), o = c.getOffsetInBlock();
  return { x: xy.x + o.x, y: xy.y + o.y };
};
const alive = (b) => b && !b.isDisposed() && !(b.isDeadOrDying && b.isDeadOrDying());

// Anchors: connections that have to stay where they are, each { conn, x, y, events, group }. After
// every rendering pass, each one's program (its root) is moved back so that it is.
const anchors = new Set();
let queued = false, lastRender = 0;
function settleSoon() {
  if (queued || !anchors.size) return;
  queued = true;
  B.renderManagement.finishQueuedRenders().then(() => { queued = false; holdAnchors(); });
}
function holdAnchors() {
  // (a preview's anchor comes first: a program that's being previewed in isn't held by others)
  const previewed = new Set();
  for (const a of anchors) if (!a.events && alive(a.conn.getSourceBlock())) previewed.add(a.conn.getSourceBlock().getRootBlock());
  for (const a of anchors) {
    const src = a.conn.getSourceBlock();
    if (!alive(src)) { anchors.delete(a); continue; }
    const root = src.getRootBlock();
    if (root.isDragging && root.isDragging()) continue;
    if (a.events && previewed.has(root)) continue;
    const p = where(a.conn), dx = a.x - p.x, dy = a.y - p.y;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
    if (a.events) {
      const old = B.Events.getGroup();
      B.Events.setGroup(a.group || true);
      try { root.moveBy(dx, dy, ["drag"]); } finally { B.Events.setGroup(old); }
    } else {
      B.Events.disable();
      try { root.moveBy(dx, dy); } finally { B.Events.enable(); }
    }
  }
}
afterRender.add(() => { lastRender = performance.now(); settleSoon(); });

// A drop's anchor lasts until the pieces stop changing: no rendering for a few frames (at most 2 s),
// once nothing is being dragged. (A drop replaces the anchor of the drag's start.)
function anchorDrop(a) {
  dropAll();
  anchors.add(a);
  settleSoon();
  let t0 = performance.now();
  lastRender = t0;
  const check = () => {
    if (!anchors.has(a)) return;
    const now = performance.now();
    const src = a.conn.getSourceBlock(), ws = alive(src) && src.workspace;
    if (ws && ws.isDragging()) { t0 = lastRender = now; requestAnimationFrame(check); return; }
    if (now - lastRender > 150 || now - t0 > 2000) { holdAnchors(); anchors.delete(a); return; }
    requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}
const dropAll = () => { for (const a of [...anchors]) if (a.events) anchors.delete(a); };

// (an insertion marker never says it's START: there's one START)
function unstart(json) {
  if (json.extraState && json.extraState.start) {
    const { start, ...rest } = json.extraState;
    json.extraState = Object.keys(rest).length ? rest : undefined;
    if (!json.extraState) delete json.extraState;
  }
  for (const inp of Object.values(json.inputs || {})) if (inp.block) unstart(inp.block);
  return json;
}

class Previewer extends B.InsertionMarkerPreviewer {
  // the whole dragged stack, not only the piece that was grabbed
  serializeBlockToInsertionMarker(block) {
    const json = B.serialization.blocks.save(block, { addCoordinates: false, addInputBlocks: true, addNextBlocks: false, doFullSerialization: false });
    if (!json) throw Error(`Failed to serialize source block. ${block.toDevString()}`);
    return unstart(json);
  }
  createInsertionMarker(block) {
    const marker = super.createInsertionMarker(block);
    for (const d of marker.getDescendants(false)) d.queueRender();   // (Blockly only draws the top one)
    return marker;
  }
  // Taking the preview out: Blockly's own way ("heal": the marker's first child takes its place)
  // assumes a marker of one piece. Here the whole marker goes, and a real piece that was attached to
  // it (one that was in the slot it went into, moved to the top of its stack; or, when the marker was
  // the piece below, the piece it was under) goes back where it was.
  hideInsertionMarker(markerConn) {
    const marker = markerConn.getSourceBlock();
    const parentConn = marker.outputConnection && marker.outputConnection.targetConnection;
    const real = [];
    for (const m of marker.getDescendants(false)) {
      if (!m.isInsertionMarker()) continue;
      for (const c of m.getChildren(false)) if (!c.isInsertionMarker()) real.push(c);
    }
    for (const c of real) c.outputConnection.disconnect();
    if (parentConn) marker.outputConnection.disconnect();
    if (parentConn && real.length && !parentConn.targetConnection && parentConn.getSourceBlock() && !parentConn.getSourceBlock().isDisposed()) {
      parentConn.connect(real[0].outputConnection);
    }
    marker.dispose(false);
  }
  previewConnection(dragged, stat) {
    if (dragged === this.draggedConn && stat === this.staticConn) return super.previewConnection(dragged, stat);
    // (from one preview to another: the first one is taken out and the program drawn without it now,
    // so that the new target connection is measured where it really is. Measured in the shape the old
    // preview gave it, it was anchored in the wrong place, which brought the old target back in reach,
    // and the two previews took turns, every frame, the whole program jumping up and down.)
    if (this.markerConn || this.fadedBlock || this.anchor || this.home) {
      this.hidePreview();
      B.renderManagement.triggerQueuedRenders();
    }
    const at = where(stat), root = stat.getSourceBlock().getRootBlock();
    const home = { root, xy: root.getRelativeToSurfaceXY() };
    super.previewConnection(dragged, stat);
    this.home = home;
    this.anchor = { conn: stat, x: at.x, y: at.y, events: false };
    this.lastAnchor = this.anchor;   // (for the drop: see applyConnections)
    anchors.add(this.anchor);
    settleSoon();
  }
  previewReplacement(dragged, stat, replaced) {
    this.unanchor();
    this.lastAnchor = null;
    super.previewReplacement(dragged, stat, replaced);
  }
  hidePreview() {
    super.hidePreview();
    this.unanchor();
  }
  // the program the preview was in goes back where it was (it's drawn again without the preview,
  // in the shape it had there)
  unanchor() {
    if (this.anchor) anchors.delete(this.anchor);
    this.anchor = null;
    const h = this.home;
    this.home = null;
    if (!h || !alive(h.root) || h.root.getParent()) return;
    const xy = h.root.getRelativeToSurfaceXY(), dx = h.xy.x - xy.x, dy = h.xy.y - xy.y;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    B.Events.disable();
    try { h.root.moveBy(dx, dy); } finally { B.Events.enable(); }
  }
}
B.registry.register(B.registry.Type.CONNECTION_PREVIEWER, "botPreviewer", Previewer, true);

// ---------------------------------------------------------------- second outputs
const xyOf = (b) => b.getRelativeToSurfaceXY();
const add = (p, dx, dy) => ({ x: p.x + dx, y: p.y + dy });
// a dragged stack's spine, from its root up (as feedSpine: following first slots, not above a C)
function spineUp(b) {
  const out = [];
  while (b && b.piece) {
    out.push(b);
    if (b.piece.body) break;
    const f = firstTopDef(b.piece);
    b = f ? b.getInputTargetBlock(f.name) : null;
  }
  return out;
}
// a square plug's middle (on its piece's bottom edge), and a hook's tip (a stub: it isn't hooked)
const plugPoint = (b) => add(xyOf(b), (b.dfSecondaryX || 0) + G.SQW / 2, b.height);
const hookPoint = (b) => add(xyOf(b), (b.dfSecondaryX || 0) - G.HOOKT, b.height + G.HOOKL - G.HOOKTH / 2);
// the slot at the bottom of a C's feeding spine (a repeat's mouth, an if's top), and a piece's first slot
const bottomConn = (c) => c.getInput(c.piece.stop ? c.piece.body.name : firstTopDef(c.piece).name).connection;
const topConn = (b) => b.getInput(firstTopDef(b.piece).name).connection;

// The connections offered for second outputs, for the dragged stack R: { local, neighbour, distance,
// virtual: { d, target } }, where distance is between the plug and the slot (d: the dragged one's
// point from local; target: the static one's point).
function virtualCandidates(R, ws) {
  const out = [], up = spineUp(R);
  const dMsg = up.find(hasMessagePlug), dHook = up.find(hasHook);
  const boolRoot = !!(R.piece && R.piece.output && R.piece.output.side === "left" && (R.dfFromAboveXs || []).length);
  const local = R.outputConnection;
  if (!local || local.isConnected() || (!dMsg && !dHook && !boolRoot)) return out;
  const lp = where(local);
  const offer = (neighbour, P, T) => {
    if (!neighbour || !ws.connectionChecker.canConnect(local, neighbour, true, Infinity)) return;
    out.push({ local, neighbour, distance: Math.hypot(P.x - T.x, P.y - T.y), virtual: { d: { x: P.x - lp.x, y: P.y - lp.y }, target: T } });
  };
  for (const c of ws.getAllBlocks(false)) {
    const cond = c.piece && !c.isInFlyout && c.getRootBlock() !== R && condOf(c);
    if (!cond) continue;
    const spine = feedSpine(c), expr = c.getInputTargetBlock(cond.name);
    // (not while it's being previewed: what's free in it has changed)
    if (spine.some((b) => b.isInsertionMarker()) || (expr && expr.getDescendants(false).some((b) => b.isInsertionMarker()))) continue;
    const msgs = spine.filter(hasMessagePlug), hooks = spine.filter(hasHook);
    if (dMsg && expr) {   // a square plug: to the next free square slot
      const xs = expr.dfFromAboveXs || [], m = msgs.length;
      if (m < xs.length) offer(m ? topConn(msgs[m - 1]) : bottomConn(c), plugPoint(dMsg), add(xyOf(expr), xs[m] + G.SQW / 2, 0));
    }
    if (dHook) {   // a hook: to the next free Boolean slot (or the empty notch)
      const h = hooks.length, e = expr && (expr.dfEmptyBools || [])[h];
      const T = !expr ? (h ? null : add(where(c.getInput(cond.name).connection), 0, G.TH / 2)) : e ? add(xyOf(expr), e.x, e.y + G.TH / 2) : null;
      if (T) offer(h ? topConn(hooks[h - 1]) : bottomConn(c), hookPoint(dHook), T);
    }
    if (boolRoot) {   // a condition's (first) square slot: to the plug it would get, in the notch or an empty slot
      const S = add(xyOf(R), R.dfFromAboveXs[0] + G.SQW / 2, 0);
      const into = [];
      if (!expr) into.push({ conn: c.getInput(cond.name).connection, before: 0 });
      else emptyBoolSlots(expr).forEach((sl, t) => {
        const e = (expr.dfEmptyBools || [])[t];
        if (e) into.push({ conn: sl.block.getInput(sl.name).connection, before: (expr.dfFromAboveXs || []).filter((x) => x < e.x).length });
      });
      for (const { conn, before } of into) if (msgs[before]) offer(conn, S, plugPoint(msgs[before]));
    }
  }
  return out;
}
// a second-output candidate's distance now (its static point was taken when it was offered: the
// preview changes the condition's shape, but not where the target connection is)
const vDistance = (cand) => {
  const p = where(cand.local), v = cand.virtual;
  return Math.hypot(p.x + v.d.x - v.target.x, p.y + v.d.y - v.target.y);
};

// called once, with the workspace
export function installDragging(ws) {
  setRadii(ws);
  const DS = B.dragging.BlockDragStrategy.prototype, apply = DS.applyConnections;
  // (the radii are set for the zoom when a drag starts)
  const startDrag = DS.startDrag;
  DS.startDrag = function (...args) { setRadii(ws); return startDrag.apply(this, args); };
  DS.applyConnections = function (candidate) {
    const { neighbour } = candidate;
    // where the target connection was before the preview changed anything
    const prev = this.connectionPreviewer, last = prev && prev.lastAnchor;
    const at = last && last.conn === neighbour ? { x: last.x, y: last.y } : where(neighbour);
    const group = B.Events.getGroup();
    apply.call(this, candidate);
    anchorDrop({ conn: neighbour, x: at.x, y: at.y, events: true, group });
  };
  // taking a piece out: the slot it was in stays where it is (what's left is moved, as part of the drag)
  const disconnect = DS.disconnectBlock;
  DS.disconnectBlock = function (...args) {
    const out = this.block.outputConnection, from = out && out.targetConnection;
    const at = from && where(from);
    disconnect.apply(this, args);
    if (from && alive(from.getSourceBlock())) anchorDrop({ conn: from, x: at.x, y: at.y, events: true, group: B.Events.getGroup() });
  };
  // A piece taken out of the toolbox (or the trash can's list) changes size (the toolbox has its own
  // zoom): Blockly keeps its top left corner where it was, so the point that was grabbed was no
  // longer under the pointer (up to 12% of the piece's width off). It's moved so that it is.
  const place = DS.positionNewBlock;
  DS.positionNewBlock = function (old, made) {
    place.call(this, old, made);
    const g = old.workspace.currentGesture_ || made.workspace.currentGesture_ || B.getMainWorkspace().currentGesture_;
    const p = g && g.mouseDownXY, oc = old.getSvgRoot().getScreenCTM(), nc = made.getSvgRoot().getScreenCTM();
    if (!p || !oc || !nc || !oc.a || !nc.a) return;
    const dx = (p.x - nc.e) / nc.a - (p.x - oc.e) / oc.a, dy = (p.y - nc.f) / nc.d - (p.y - oc.f) / oc.d;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) made.moveBy(dx, dy);
  };
  // Bumping: Blockly moves pieces apart whose connections are close but not connected, after every
  // rendering pass, whichever piece it is (and it often moves the one that was already there: a
  // program jumped by 80–100 units when a piece was dropped next to it, or when it grew while being
  // typed in). Here only a piece that was just dropped and didn't connect is moved, a little, away
  // from a slot it might look connected to (e.g. below a repeat with no "until", which refuses it).
  const end = DS.endDrag;
  let dropped = null;
  DS.endDrag = function (...args) {
    const b = this.block;
    end.apply(this, args);
    dropped = alive(b) && !b.getParent() ? b : null;
  };
  B.BlockSvg.prototype.bumpNeighbours = function () {
    if (this !== dropped) return;
    dropped = null;
    if (!alive(this) || this.getParent() || this.isInFlyout || this.workspace.isDragging()) return;
    const R = B.config.snapRadius;
    for (const b of this.getDescendants(false)) for (const c of b.getConnections_(false)) {
      if (c.isConnected()) continue;
      for (const n of c.neighbours(R)) {
        if (n.isConnected() || n.getSourceBlock().getRootBlock() === this) continue;
        this.moveBy(n.x + R - c.x, n.y + R - c.y, ["bump"]);
        return;
      }
    }
  };
  // second outputs: their candidates compete with Blockly's (the closest wins)
  const candidate = DS.getConnectionCandidate;
  DS.getConnectionCandidate = function (delta) {
    let best = candidate.call(this, delta);
    const R = this.block;
    if (!R || R.isInFlyout) return best;
    const radius = this.getSearchRadius(), cur = this.connectionCandidate;
    const consider = (v) => { if (v.distance <= radius && (!best || v.distance < best.distance)) best = v; };
    if (cur && cur.virtual) consider({ ...cur, distance: vDistance(cur) });
    for (const v of virtualCandidates(R, this.workspace)) consider(v);
    return best;
  };
  const better = DS.currCandidateIsBetter;
  DS.currCandidateIsBetter = function (cur, delta, cand) {
    if (cur.virtual) return cand.distance > vDistance(cur) - B.config.currentConnectionPreference;
    return better.call(this, cur, delta, cand);
  };
  // undo and redo put pieces back where they were: no anchors then
  const undo = ws.undo.bind(ws);
  ws.undo = (redo) => { dropAll(); undo(redo); };
}
