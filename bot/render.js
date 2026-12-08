// A Blockly renderer for dataflow pieces (see pieces.js): inputs are female slots on a piece's top,
// outputs are male plugs on its bottom, and the parameters are laid out in its body.
//
// The shape of a slot or plug is its type: a Transcript is a trapezoid, a Message is a square, and a
// Boolean is a triangle on a piece's left side, pointing left (into a repeat's "until" notch).
//
// In Blockly's terms, a piece's inputs are its children. Blockly places a child where its output
// connection meets the parent's input connection, so putting those connections on the top and bottom
// edges puts every producer above its consumer. Dragging a piece carries everything that feeds it.
//
// With several inputs, the slots form a staircase that descends from left to right: the rightmost
// slot is on the body's top edge, and each slot to its left is on an arm that rises above everything
// that feeds the slots to its right:
//
//     /---\
//     | A |
//     | /
//     | | /---\
//     | | | B |
//     | |_| /
//     |     |
//     |  C  |
//     \-----/
//
// Children are rendered before their parents, so their sizes (and what's stacked above them) are
// known here.
//
// A "c" piece (repeat) wraps a body: a chain of pieces in its mouth. A plug points down from the
// mouth's top, into the body's first slot (the transcript each time around), and the body's last
// piece plugs into the slot in the mouth's bottom. The mouth grows to fit the body. On the right of
// the bottom bar is the "until" notch, for a stop condition: Boolean pieces, which hang to the right
// of the bar. Booleans go right to left: "not" takes its input on its right edge, and "and" / "or"
// ("w" pieces) on the left walls of their two gaps, which open upward. A condition's square (Message)
// slots, left to right, get the messages of the pieces with square plugs on the body's spine (its
// last piece, the one above it, …), from the bottom up: the C is made wide enough, and those pieces
// are stretched, so that each plug is right above its slot, with a stem down past the pieces below
// it when it isn't the last one. With a condition, the C has an output. A C without a stop condition
// (only last message) has no notch, a shorter bottom bar, and always an output.
//
// An "if" is a C without a stop condition, with a notch on the right of its top arm for its predicate
// (a Boolean, hanging to the right of the arm, which grows to its height). The predicate's square
// slots get the messages of the pieces with square plugs above the if (the piece on its top, the one
// above that, …, from the bottom up), lined up as a repeat lines up its body's: the if is made wide
// enough, those pieces are stretched, and stems reach down past the pieces below them. "if … else"
// is an E: a second mouth below the first, with "else" on the bar between them.
//
// An "e" piece (append tool result) has a gap for each tool, stacked on its left, each like a C's mouth:
// a FunctionArguments plug (||) points down from the gap's top into the tool's slot, and the tool
// plugs its FunctionResult (|) into the gap's bottom. Its second output is a hook: a stub on its
// bottom right, pointing left. On the spine that feeds a C's condition (a repeat's body, the pieces
// above an if), the hooks, from the bottom up, reach the condition's empty Boolean slots, left to
// right (or the first one the empty notch itself: hookPairs in pieces.js), as the square plugs reach
// its square slots: each piece is stretched so that its hook is right above its slot, and it draws the
// hook going down (past the pieces below it) and into the slot, as part of its own outline.
import { hookPairs } from "./pieces.js";

const B = window.Blockly;
const INPUT_VALUE = (B.inputs && B.inputs.inputTypes ? B.inputs.inputTypes : B.inputTypes).VALUE;

const G = {
  NX: 16,        // a trapezoid notch or plug starts this far from a piece's (or arm's) left edge
  NW: 24,        // its width
  NH: 6,         // its depth
  NI: 5,         // its slant
  SQW: 16,       // a square (Message) notch or plug: width
  SQH: 7,        // depth
  SQIN: 12,      // a second (square) plug is this far from the piece's right edge
  SQX: 14,       // a square slot that's fed from above starts this far from the piece's left edge
  R: 8,          // corner radius
  PADX: 12, PADY: 9, ROWGAP: 6,
  GAPY: 6,       // between a step's feeders and the step above it
  EMPTY: 22,     // the height of an arm over an empty slot
  MINW: 110,
  ARC: 24,       // the dome on an oval piece
  OPADT: 3, OPADB: 7,  // an oval piece's padding above its label (below the dome) and below it
  LABEL: 10,     // slot-label font size
  CARM: 18,      // the C's left arm
  MOUTH: 28,     // an empty mouth's height
  FOOT: 36,      // the C's bottom bar
  TD: 15, TH: 20, // a Boolean's triangle (and the "until" notch): depth, height
  CMINW: 156,    // a C's width (at least): room for the stop condition's label and notch
  WLP: 20, WMP: 20, WRP: 12,  // a "w" piece's prongs: left, middle, right
  WGAP: 44,      // an empty gap's width
  BOOLH: 36,     // a Boolean piece's height, at least (its triangle, with corners)
  EBAR: 18,      // an "e" piece's bars between its gaps
  EFOOT: 22,     // its bottom bar
  HOOKW: 12,     // a hook's width
  HOOKL: 14, HOOKT: 8, HOOKTH: 10,  // its stub (not reaching a slot): length, and its tip's depth and height
  CLEARGAP: 10,  // between a second output that isn't connected and the piece below it, which it clears
  ELSEBAR: 30,   // the bar between an "if … else"'s mouths (with "else" on it)
};
G.ARMW = 2 * G.NX + G.NW;

// notches are drawn left to right along a top edge (they dip into the piece), plugs right to left
// along a bottom edge (they stick out)
// (FunctionArguments: two narrow prongs, ||; FunctionResult: one, |; both as wide as a trapezoid)
const PRONGS = { FunctionArguments: [5, 4, 6, 4, 5], FunctionResult: [9, 6, 9] };
const prongs = (widths, dir) => widths.map((w, i) => `h ${dir * w}` + (i < widths.length - 1 ? ` v ${(i % 2 ? -1 : 1) * G.SQH}` : "")).join(" ");
const notch = (type) => (type === "Message" ? `v ${G.SQH} h ${G.SQW} v ${-G.SQH}` : PRONGS[type] ? prongs(PRONGS[type], 1)
  : `l ${G.NI},${G.NH} h ${G.NW - 2 * G.NI} l ${G.NI},${-G.NH}`);
const plug = (type) => (type === "Message" ? `v ${G.SQH} h ${-G.SQW} v ${-G.SQH}` : PRONGS[type] ? prongs(PRONGS[type], -1)
  : `l ${-G.NI},${G.NH} h ${-(G.NW - 2 * G.NI)} l ${-G.NI},${-G.NH}`);
const plugWidth = (type) => (type === "Message" ? G.SQW : G.NW);
const HIGHLIGHT = `m 0,0 ${notch("Transcript")}`;

const svg = (tag, attrs, parent) => B.utils.dom.createSvgElement(tag, attrs, parent);
let uid = 0;

class Constants extends B.blockRendering.ConstantProvider {}

class DataflowRenderer extends B.blockRendering.Renderer {
  makeConstants_() { return new Constants(); }
  render(block) {
    const piece = block.piece;
    if (!piece) return super.render(block);
    const L = layout(block, piece);
    draw(block, piece, L);
    // pieces whose hooks clear this one are drawn again if it changed width (after this pass)
    for (const c of block.getChildren(false)) {
      const at = c.outputConnection && c.outputConnection.targetConnection;
      if (c.dfClearFor !== undefined && Math.abs(c.dfClearFor - clearWidth(block, at)) > 0.5) requestAnimationFrame(() => { if (!c.isDisposed()) c.queueRender(); });
    }
    for (const f of afterRender) f(block);
  }
}
B.blockRendering.register("dataflow", DataflowRenderer);

// what's stacked above a piece (feeding it), measured up from its top edge
const extentAbove = (block) => block.dfExtentAbove || 0;

// the piece's first input on top (the one its spine goes up through)
const firstTop = (piece) => piece.inputs.find((d) => !d.side && !d.fromAbove);
// an if's predicate notch, and the predicate in it
const predOf = (piece) => piece.inputs.find((d) => d.pred);
const predicate = (block) => { const d = block.piece && predOf(block.piece); return d ? block.getInputTargetBlock(d.name) : null; };

// The C whose condition a piece's spine feeds (see feedSpine in pieces.js): the repeat whose body's
// spine it's on, or the if that it's above. Or null.
function spineOwner(block) {
  let c = block, p = block.getParent();
  while (p && p.piece && !p.piece.body) {
    const first = firstTop(p.piece);
    if (!first || p.getInputTargetBlock(first.name) !== c) return null;
    c = p;
    p = p.getParent();
  }
  if (!(p && p.piece && p.piece.body)) return null;
  const first = firstTop(p.piece);
  const into = (p.piece.stop && p.getInputTargetBlock(p.piece.body.name) === c) || (predOf(p.piece) && first && p.getInputTargetBlock(first.name) === c);
  return into ? p : null;
}
// How wide a piece with a second output (a square plug, a hook) has to be: the C whose condition its
// spine feeds may stretch it, so that its plug or hook is right above its slot in the condition.
function stretchOf(block) {
  const p = spineOwner(block);
  return p && p.dfStretch ? p.dfStretch.get(block.id) || 0 : 0;
}

// a Boolean piece and everything plugged into it (to its right): its size, where its square slots are
// (xs), and where its empty Boolean slots are (empties: { x, y } of each one's wall and top)
const boolSize = (b) => (b ? { w: b.dfBoolW || b.width, h: b.dfBoolH || b.height, xs: b.dfFromAboveXs || [], empties: b.dfEmptyBools || [] } : null);

// how far right a piece reaches, for what plugs into it at conn: with a C's condition, which hangs
// to its right (and an if's predicate, for the piece on its top)
function clearWidth(b, conn) {
  const cond = b.piece && b.piece.stop && b.getInputTargetBlock(b.piece.stop.name);
  const pred = predicate(b), first = pred && firstTop(b.piece);
  const onTop = !!(first && conn && b.getInput(first.name) && b.getInput(first.name).connection === conn);
  return b.width + (cond ? boolSize(cond).w : 0) + (onTop ? boolSize(pred).w : 0);
}

// whether a piece's hook reaches into a slot (its C says so: see layout)
function isHooked(block) {
  const p = spineOwner(block);
  return !!(p && p.dfHookIds && p.dfHookIds.has(block.id));
}

// The pieces with square plugs (msgs) and with hooks (hooks) on a spine, from b up, from the bottom
// up, each with how far down it ends (bottomY: b's bottom is at y) and how wide the pieces below it are
function spineWalk(b, y) {
  const msgs = [], hooks = [];
  let bottomY = y, below = 0;
  while (b && b.piece) {
    const s = b.piece.secondary;
    if (s && s.hook) hooks.push({ b, bottomY, below });
    else if (s && s.type === "Message") msgs.push({ b, bottomY, below });
    below = Math.max(below, b.dfNaturalW || b.width);
    bottomY -= b.height;
    if (b.piece.body) break;   // (not above a C: what's above it is its business, as in the machine)
    const first = firstTop(b.piece);
    b = first ? b.getInputTargetBlock(first.name) : null;
  }
  return { msgs, hooks };
}

function layout(block, piece) {
  if (piece.shape === "w") return layoutW(block, piece);
  const bodyName = piece.body && piece.body.name, stopName = piece.stop && piece.stop.name;
  const defs = Object.fromEntries(piece.inputs.map((p) => [p.name, p]));
  const side = (i) => defs[i.name] && defs[i.name].side;
  const inputs = block.inputList.filter((i) => i.type === INPUT_VALUE && defs[i.name] && !side(i));
  const rightInput = block.inputList.find((i) => i.type === INPUT_VALUE && side(i) === "right") || null;
  const boolOut = piece.output && piece.output.side === "left";
  const bodyInput = bodyName ? block.getInput(bodyName) : null;
  const stopInput = stopName ? block.getInput(stopName) : null;
  const fromAbove = piece.inputs.find((p) => p.fromAbove);   // a slot fed by the piece above (no plug goes in it)
  const rows = block.inputList.filter((i) => i.type !== INPUT_VALUE)
    .map((inp) => {
      const fields = inp.fieldRow.filter((f) => f.isVisible()).map((f) => ({ f, size: f.getSize() }));
      const w = fields.reduce((s, x) => s + x.size.width, 0) + Math.max(0, fields.length - 1) * 6;
      const h = fields.reduce((m, x) => Math.max(m, x.size.height), 0);
      return { fields, w, h };
    })
    .filter((r) => r.fields.length);
  // an "e" piece's gaps, each with the tool in it (if any); the piece is as wide as its widest tool
  const egaps = piece.gaps ? block.gapInputs().map((inp) => ({ inp, tool: inp.connection && inp.connection.targetBlock() })) : null;
  // (there's always an empty gap at the end: tidy() adds it after a piece goes in the last one, so
  // until then it's drawn without an input, and the preview of a piece going in already has it)
  if (egaps && egaps.length && egaps[egaps.length - 1].tool) egaps.push({ inp: null, tool: null });
  const oval = piece.shape === "oval" && !inputs.length;
  const labels = inputs.map((inp) => (defs[inp.name] && defs[inp.name].label) || "");
  const topLabelRow = labels[inputs.length - 1] ? G.LABEL + 4 : 0;   // the rightmost slot's label goes in the body
  const outLabel = piece.output && piece.output.label;
  const bottomLabelRow = outLabel ? G.LABEL + 4 : 0;

  const contentW = rows.reduce((m, r) => Math.max(m, r.w), 0);
  const contentH = rows.reduce((s, r) => s + r.h, 0) + Math.max(0, rows.length - 1) * G.ROWGAP;
  const n = inputs.length;
  let W = Math.max(boolOut ? 0 : G.MINW, piece.minWidth || 0, contentW + 2 * G.PADX + (rightInput ? G.TD + 4 : 0), n * G.ARMW);
  if (oval) W = Math.max(W, contentW + 2 * G.PADX + 2 * G.ARC);
  if (egaps) for (const g of egaps) W = Math.max(W, G.CARM + (g.tool ? g.tool.width : 0) + G.PADX);
  if (piece.secondary && piece.secondary.hook) W = Math.max(W, G.NX + G.NW + G.PADX + G.SQIN + G.HOOKW + G.HOOKT);
  block.dfNaturalW = W;
  if (piece.secondary) W = Math.max(W, stretchOf(block));
  // A second output that doesn't reach a slot (a square plug a C hasn't lined up with its
  // condition, or a hook's stub) clears the piece below (this piece is made wider), so that it doesn't
  // look connected to it. (Not part of the natural width, which a C may depend on.)
  block.dfClearFor = undefined;
  if (piece.secondary && !(piece.secondary.hook ? isHooked(block) : stretchOf(block) > 0)) {
    const below = block.outputConnection && block.outputConnection.targetConnection;
    if (below) {
      const b = below.getSourceBlock(), left = below.getOffsetInBlock().x - G.NX;   // (this piece's left, in b)
      const reach = piece.secondary.hook ? G.HOOKT + G.HOOKW : plugWidth(piece.secondary.type);   // (the plug, from its left tip)
      block.dfClearFor = clearWidth(b, below);
      W = Math.max(W, block.dfClearFor - left + G.CLEARGAP + reach + G.SQIN);
    }
  }

  // the staircase: slot i's height, measured from the top of the piece
  const clearance = inputs.map((inp) => {
    const c = inp.connection && inp.connection.targetBlock();
    return c ? c.height + extentAbove(c) : G.EMPTY;
  });
  const rel = new Array(n).fill(0);
  for (let i = n - 2; i >= 0; i--) rel[i] = rel[i + 1] - clearance[i + 1] - G.GAPY;
  const bodyTop = n ? -rel[0] : 0;
  const slots = inputs.map((inp, i) => ({ inp, x: i * G.ARMW, y: rel[i] + bodyTop, label: labels[i], type: defs[inp.name] ? defs[inp.name].type : "Transcript" }));
  if (fromAbove && !n) slots.push({ inp: null, x: G.SQX - G.NX, y: 0, label: "", type: fromAbove.type });
  const top = oval ? G.ARC : 0;
  let bodyH = top + (oval ? G.OPADT + G.OPADB : 2 * G.PADY) + contentH + topLabelRow + bottomLabelRow;
  if (boolOut) bodyH = Math.max(bodyH, G.BOOLH);
  const pred = piece.body ? predicate(block) : null;   // (an if's: the top arm is as tall as it)
  if (pred) bodyH = Math.max(bodyH, boolSize(pred).h);
  let H = bodyTop + bodyH;
  if (egaps) {   // the gaps, top to bottom, with bars between them
    let y = H;
    for (const g of egaps) {
      g.top = y;
      g.bottom = y + (g.tool ? g.tool.height + extentAbove(g.tool) : G.MOUTH);
      y = g.bottom + G.EBAR;
    }
    H = y - G.EBAR + G.EFOOT;
  }
  // a C: the mouth (as tall as the body in it), then the bottom bar (as tall as a stop condition)
  // (an E, "if … else": a second mouth under the first, with a bar between them)
  let mouth = null, stopped = !stopName;
  const mouths = [];
  if (bodyInput) {
    const inner = bodyInput.connection && bodyInput.connection.targetBlock();
    const cond = stopInput && stopInput.connection && stopInput.connection.targetBlock();
    const mtop = H, h = inner ? inner.height + extentAbove(inner) : G.MOUTH;
    mouth = { input: bodyInput, stop: stopInput, top: mtop, bottom: mtop + h };
    mouths.push(mouth);
    const elseInput = piece.orelse ? block.getInput(piece.orelse.name) : null;
    if (elseInput) {
      const e = elseInput.connection && elseInput.connection.targetBlock(), etop = mouth.bottom + G.ELSEBAR;
      mouths.push({ input: elseInput, top: etop, bottom: etop + (e ? e.height + extentAbove(e) : G.MOUTH), label: piece.orelse.label });
    }
    const cs = boolSize(cond);
    H = mouths[mouths.length - 1].bottom + (stopInput ? Math.max(G.FOOT, cs ? cs.h : 0) : G.EFOOT);
    if (stopInput) W = Math.max(W, G.CMINW);
    // The hooks on the body's spine, from the bottom up, go into the condition's empty Boolean slots,
    // left to right (x: its wall, y: its top, from the condition's top left), or the first into the
    // "until" notch itself (hookPairs). The C is made wide enough that each slot (square or Boolean) is
    // right of its piece's natural plug or hook (and a stem clears the pieces below its piece); then
    // each piece is stretched to put its plug or hook there.
    const pairs = hookPairs(block);   // (for an if: its predicate's, below)
    const rp = stopInput ? pairs : [];
    stopped = !stopName || !!cond || rp.some((p) => p.notch);   // (a C without a stop condition always has an output)
    // (each paired piece draws its own plug or hook down to its slot, as part of its outline: drop is
    // how far below the piece's bottom edge the slot is, its plug's end or its hook's notch's top)
    const stretch = new Map(), drop = new Map(), hookIds = new Set();
    if (stopInput) {
      const { msgs: spine, hooks: hspine } = spineWalk(inner, mouth.bottom);
      const xs = cs ? cs.xs : [], np = Math.min(xs.length, spine.length);
      const hats = rp.map((p, k) => (p.notch ? { x: 0, y: G.R } : cs.empties[k]));
      for (let k = 0; k < np; k++) {
        const sp = spine[k];
        W = Math.max(W, G.CARM + sp.b.dfNaturalW - G.SQIN - G.SQW - xs[k]);
        if (sp.bottomY < mouth.bottom) W = Math.max(W, G.CARM + sp.below + 6 - xs[k]);
      }
      hats.forEach((e, k) => {
        const sp = hspine[k];
        W = Math.max(W, G.CARM + sp.b.dfNaturalW - G.SQIN - G.HOOKW - e.x);
        if (sp.bottomY < mouth.bottom) W = Math.max(W, G.CARM + sp.below + 6 - e.x);
      });
      for (let k = 0; k < np; k++) {
        const sp = spine[k], plugX = W + xs[k];
        stretch.set(sp.b.id, plugX - G.CARM + G.SQIN + G.SQW);
        drop.set(sp.b.id, mouth.bottom + G.SQH - sp.bottomY);
      }
      hats.forEach((e, k) => {
        const sp = hspine[k], x = W + e.x;
        stretch.set(sp.b.id, x - G.CARM + G.SQIN + G.HOOKW);
        hookIds.add(sp.b.id);
        drop.set(sp.b.id, mouth.bottom + e.y - sp.bottomY);
      });
    }
    // an if's predicate: its square slots (left to right) get the plugs of the pieces above the if
    // with them (from the bottom up), and its empty Boolean slots their hooks (or the first hook goes
    // in the empty notch), in the same way. Those pieces' left edges are the if's (they're on its first
    // slot's spine), and the predicate's top is the if's top.
    if (predOf(piece)) {
      const { msgs: above, hooks: habove } = spineWalk(n && inputs[0].connection && inputs[0].connection.targetBlock(), 0);
      const ps = boolSize(pred), pxs = ps ? ps.xs : [], pp = Math.min(pxs.length, above.length);
      const hats = pairs.map((p, k) => (p.notch ? { x: 0, y: G.R } : ps.empties[k]));
      for (let k = 0; k < pp; k++) {
        const sp = above[k];
        W = Math.max(W, sp.b.dfNaturalW - G.SQIN - G.SQW - pxs[k]);
        if (sp.bottomY < 0) W = Math.max(W, sp.below + 6 - pxs[k]);
      }
      hats.forEach((e, k) => {
        const sp = habove[k];
        W = Math.max(W, sp.b.dfNaturalW - G.SQIN - G.HOOKW - e.x);
        if (sp.bottomY < 0) W = Math.max(W, sp.below + 6 - e.x);
      });
      for (let k = 0; k < pp; k++) {
        const sp = above[k], plugX = W + pxs[k];
        stretch.set(sp.b.id, plugX + G.SQIN + G.SQW);
        drop.set(sp.b.id, G.SQH - sp.bottomY);
      }
      hats.forEach((e, k) => {
        const sp = habove[k], x = W + e.x;
        stretch.set(sp.b.id, x + G.SQIN + G.HOOKW);
        hookIds.add(sp.b.id);
        drop.set(sp.b.id, e.y - sp.bottomY);
      });
    }
    const oldHooks = block.dfHookIds || new Set();
    block.dfHookIds = hookIds;
    for (const id of new Set([...oldHooks, ...hookIds])) if (oldHooks.has(id) !== hookIds.has(id)) {   // (their stubs come and go)
      const hb = block.workspace.getBlockById(id);
      if (hb) requestAnimationFrame(() => { if (!hb.isDisposed()) hb.queueRender(); });
    }
    const old = block.dfStretch, oldDrop = block.dfDrop;
    block.dfStretch = stretch;
    block.dfDrop = drop;
    // (the stretched pieces are drawn again, after this rendering pass: Blockly ignores requests made
    // during one; this piece then is drawn again too, and comes out the same)
    for (const [id, w] of stretch) {
      const sb = block.workspace.getBlockById(id);
      if (sb && ((Math.abs(sb.width - w) > 0.5 && (!old || old.get(id) !== w)) || !oldDrop || oldDrop.get(id) !== drop.get(id))) requestAnimationFrame(() => { if (!sb.isDisposed()) sb.queueRender(); });
    }
    if (old) for (const id of old.keys()) {   // pieces no longer stretched go back to their own width
      const sb = !stretch.has(id) && block.workspace.getBlockById(id);
      if (sb) requestAnimationFrame(() => { if (!sb.isDisposed()) sb.queueRender(); });
    }
  }
  const fed = n && inputs[0].connection && inputs[0].connection.targetBlock();
  block.dfExtentAbove = n ? (fed ? fed.height + extentAbove(fed) : 0) : 0;
  const hook = !!(piece.secondary && piece.secondary.hook);
  const owner = piece.secondary && spineOwner(block), dropped = owner && owner.dfDrop ? owner.dfDrop.get(block.id) : undefined;
  const second = piece.secondary ? { type: piece.secondary.type, hook, hooked: hook && isHooked(block), drop: dropped, x: W - G.SQIN - (hook ? G.HOOKW : plugWidth(piece.secondary.type)) } : null;
  block.dfSecondaryX = second ? second.x : null;
  const outType = piece.output && piece.output.type;
  const out = piece.output ? (piece.output.side === "left" ? "left" : stopped ? "bottom" : null) : null;
  if (boolOut) {   // this piece and what's plugged into its right
    const rs = boolSize(rightInput && rightInput.connection && rightInput.connection.targetBlock());
    block.dfBoolW = W + (rs ? rs.w : 0);
    block.dfBoolH = Math.max(H, rs ? rs.h : 0);
    block.dfFromAboveXs = [...(fromAbove ? [G.SQX] : []), ...(rs ? rs.xs.map((x) => x + W) : [])];
    block.dfEmptyBools = rightInput ? (rs ? rs.empties.map((e) => ({ x: e.x + W, y: e.y })) : [{ x: W, y: G.R }]) : [];
  }
  return { W, H, bodyTop, top, rows, slots, oval, topLabelRow, outLabel, contentW, mouth, mouths, egaps, second, out, outType, rightInput };
}

// A "w" piece (and, or): two gaps opening upward, each taking a Boolean on its left wall (its right
// wall is straight), with the label on the bottom bar.
function layoutW(block, piece) {
  const gaps = piece.inputs.filter((d) => d.side === "gap").map((d) => block.getInput(d.name));
  const sizes = gaps.map((g) => boolSize(g && g.connection && g.connection.targetBlock()));
  const row = block.inputList.filter((i) => i.type !== INPUT_VALUE).flatMap((i) => i.fieldRow).filter((f) => f.isVisible()).map((f) => ({ f, size: f.getSize() }));
  const labelW = row.reduce((s, x) => s + x.size.width, 0) + Math.max(0, row.length - 1) * 6;
  const labelH = row.reduce((m, x) => Math.max(m, x.size.height), 0);
  const gapW = sizes.map((s) => (s ? s.w : G.WGAP));   // (what's in a gap fits it snugly)
  const GH = Math.max(G.BOOLH, ...sizes.map((s) => (s ? s.h : 0)));
  const gapX = [G.WLP, G.WLP + gapW[0] + G.WMP];
  const W = Math.max(gapX[1] + gapW[1] + G.WRP, labelW + 2 * G.PADX);
  const H = GH + labelH + 2 * G.PADY;
  block.dfBoolW = W;
  block.dfBoolH = H;
  block.dfFromAboveXs = sizes.flatMap((s, i) => (s ? s.xs.map((x) => x + gapX[i]) : []));
  block.dfEmptyBools = sizes.flatMap((s, i) => (s ? s.empties.map((e) => ({ x: e.x + gapX[i], y: e.y })) : [{ x: gapX[i], y: G.R }]));
  block.dfExtentAbove = 0;
  block.dfNaturalW = W;
  block.dfSecondaryX = null;
  return { w: true, W, H, GH, gaps, gapX, gapW, rows: [{ fields: row, w: labelW, h: labelH }], out: "left", outType: piece.output.type, slots: [] };
}

function drawW(block, piece, L) {
  const { R, TD, TH } = G;
  const { W, H, GH, gaps, gapX, gapW } = L;
  let d = `M 0,${R} a ${R},${R} 0 0 1 ${R},${-R}`;
  for (let i = 0; i < 2; i++) {
    const x0 = gapX[i], x1 = gapX[i] + gapW[i];
    d += ` H ${x0} V ${R} l ${-TD},${TH / 2} l ${TD},${TH / 2} V ${GH}`;   // the gap's left wall, with its notch
    d += ` H ${x1} V 0`;   // its right wall
  }
  d += ` H ${W - R} a ${R},${R} 0 0 1 ${R},${R} V ${H - R} a ${R},${R} 0 0 1 ${-R},${R} H ${R} a ${R},${R} 0 0 1 ${-R},${-R}`;
  d += ` V ${R + TH} l ${-TD},${-TH / 2} l ${TD},${-TH / 2} Z`;   // the output, pointing left
  block.pathObject.setPath(d);
  block.getSvgRoot().classList.toggle("dfDark", !!piece.dark);
  const row = L.rows[0];
  let x = (W - row.w) / 2;
  for (const { f, size } of row.fields) {
    const g = f.getSvgRoot();
    if (g) {
      g.setAttribute("transform", `translate(${x},${GH + G.PADY + (row.h - size.height) / 2})`);
      g.style.display = block.isInsertionMarker() ? "none" : "";
    }
    x += size.width + 6;
  }
  if (block.dfDecor) { block.dfDecor.remove(); block.dfDecor = null; }
  gaps.forEach((g, i) => { if (g && g.connection) g.connection.setOffsetInBlock(gapX[i], R); });
  if (block.outputConnection) block.outputConnection.setOffsetInBlock(0, R);
  for (const c of [block.outputConnection, ...gaps.map((g) => g && g.connection)]) {
    if (!c) continue;
    const o = c.getOffsetInBlock();
    if (c.isHighlighted && c.isHighlighted()) block.pathObject.addConnectionHighlight(c, HIGHLIGHT, new B.utils.Coordinate(o.x, o.y), false);
    else block.pathObject.removeConnectionHighlight(c);
  }
  block.height = H;
  block.width = W;
  block.childlessWidth = W;
}

function draw(block, piece, L) {
  if (L.w) return drawW(block, piece, L);
  const { NX, R, TD, TH } = G;
  const { W, H, bodyTop, slots, oval, mouth, second, out, outType } = L;
  // the bottom edge, right to left, to x: the second plug (if any), then the output's (if it's here)
  // (a hook that doesn't reach a slot: a stub going down, its tip pointing left)
  const hookStub = (x) => ` H ${x + G.HOOKW} V ${H + G.HOOKL} H ${x} l ${-G.HOOKT},${-G.HOOKTH / 2} l ${G.HOOKT},${-G.HOOKTH / 2} V ${H}`;
  // (a hook that reaches its slot: down to it, its tip pointing left into the notch)
  const hookDown = (x, dy) => ` H ${x + G.HOOKW} V ${H + dy + TH} H ${x} l ${-TD},${-TH / 2} l ${TD},${-TH / 2} V ${H}`;
  // (a square plug lined up with its slot: as long as it takes to reach it, past the pieces below)
  const squareDown = (x, dy) => ` H ${x + G.SQW} v ${dy} h ${-G.SQW} v ${-dy}`;
  const secondPlug = () => (second.hook ? (second.hooked ? (second.drop !== undefined ? hookDown(second.x, second.drop) : "") : hookStub(second.x))
    : second.type === "Message" && second.drop !== undefined ? squareDown(second.x, second.drop) : ` H ${second.x + plugWidth(second.type)} ${plug(second.type)}`);
  const bottom = (x) => (second ? secondPlug() : "") +
    (out === "bottom" ? ` H ${NX + plugWidth(outType)} ${plug(outType)}` : "") + ` H ${x}`;
  // the left edge, bottom to top: a Boolean's triangle pointing left
  const left = out === "left" ? ` V ${R + TH} l ${-TD},${-TH / 2} l ${TD},${-TH / 2}` : "";
  let d;
  if (oval) {
    const R2 = 14, A = G.ARC;
    d = `M 0,${A} C 0,${-A / 3} ${W},${-A / 3} ${W},${A} V ${H - R2} a ${R2},${R2} 0 0 1 ${-R2},${R2}${bottom(R2)} a ${R2},${R2} 0 0 1 ${-R2},${-R2} Z`;
  } else {
    d = `M 0,${R} a ${R},${R} 0 0 1 ${R},${-R}`;
    slots.forEach((s, i) => {
      d += ` H ${s.x + NX} ${notch(s.type)}`;
      if (i < slots.length - 1) d += ` H ${slots[i + 1].x} V ${slots[i + 1].y}`;
    });
    d += ` H ${W - R} a ${R},${R} 0 0 1 ${R},${R}`;
    // (with no inputs, the top edge is drawn by the line above)
    if (L.rightInput) d += ` l ${-TD},${TH / 2} l ${TD},${TH / 2}`;   // a Boolean input's notch, on the right edge
    for (const m of L.mouths) {
      const r = 4, A = G.CARM, t = piece.body.type;
      d += ` V ${m.top - R} a ${R},${R} 0 0 1 ${-R},${R}`;                                       // into the mouth
      d += ` H ${A + NX + plugWidth(t)} ${plug(t)} H ${A + r} a ${r},${r} 0 0 0 ${-r},${r}`;      // the plug pointing down
      d += ` V ${m.bottom - r} a ${r},${r} 0 0 0 ${r},${r}`;
      d += ` H ${A + NX} ${notch(t)} H ${W - R} a ${R},${R} 0 0 1 ${R},${R}`;                  // the slot for the body
      if (m.stop) d += ` V ${m.bottom + R} l ${-TD},${TH / 2} l ${TD},${TH / 2}`;                  // the "until" notch
    }
    if (L.egaps) {
      const r = 4, A = G.CARM;
      for (const g of L.egaps) {
        d += ` V ${g.top - R} a ${R},${R} 0 0 1 ${-R},${R}`;
        d += ` H ${A + NX + G.NW} ${plug("FunctionArguments")} H ${A + r} a ${r},${r} 0 0 0 ${-r},${r}`;
        d += ` V ${g.bottom - r} a ${r},${r} 0 0 0 ${r},${r}`;
        d += ` H ${A + NX} ${notch("FunctionResult")} H ${W - R} a ${R},${R} 0 0 1 ${R},${R}`;
      }
    }
    d += ` V ${H - R} a ${R},${R} 0 0 1 ${-R},${R}${bottom(R)} a ${R},${R} 0 0 1 ${-R},${-R}${left} Z`;
  }
  block.pathObject.setPath(d);
  block.getSvgRoot().classList.toggle("dfDark", !!piece.dark);

  // the body's rows (a label, then the parameters)
  let y = bodyTop + L.top + (oval ? G.OPADT : G.PADY) + L.topLabelRow;
  for (const row of L.rows) {
    let x = oval ? (W - row.w) / 2 : G.PADX;
    for (const { f, size } of row.fields) {
      const g = f.getSvgRoot();
      if (g) {
        g.setAttribute("transform", `translate(${x},${y + (row.h - size.height) / 2})`);
        g.style.display = block.isInsertionMarker() ? "none" : "";
      }
      x += size.width + 6;
    }
    y += row.h + G.ROWGAP;
  }
  drawDecorations(block, piece, L);

  // connections: inputs at their notches, the output at its plug (or a Boolean's at its triangle)
  for (const s of slots) if (s.inp && s.inp.connection) s.inp.connection.setOffsetInBlock(s.x + NX, s.y);
  for (const m of L.mouths) if (m.input.connection) m.input.connection.setOffsetInBlock(G.CARM + NX, m.bottom);
  if (mouth && mouth.stop && mouth.stop.connection) mouth.stop.connection.setOffsetInBlock(W, mouth.bottom + R);
  if (L.rightInput && L.rightInput.connection) L.rightInput.connection.setOffsetInBlock(W, R);
  if (L.egaps) for (const g of L.egaps) if (g.inp && g.inp.connection) g.inp.connection.setOffsetInBlock(G.CARM + NX, g.bottom);
  if (block.outputConnection) {
    if (out === "left") block.outputConnection.setOffsetInBlock(0, R);
    else block.outputConnection.setOffsetInBlock(NX, H);
  }
  const conns = [block.outputConnection, ...slots.map((s) => s.inp && s.inp.connection), ...L.mouths.map((m) => m.input.connection), mouth && mouth.stop && mouth.stop.connection,
    L.rightInput && L.rightInput.connection, ...(L.egaps || []).map((g) => g.inp && g.inp.connection)];
  for (const c of conns) {
    if (!c) continue;
    const o = c.getOffsetInBlock();
    if (c.isHighlighted && c.isHighlighted()) block.pathObject.addConnectionHighlight(c, HIGHLIGHT, new B.utils.Coordinate(o.x, o.y), false);
    else block.pathObject.removeConnectionHighlight(c);
  }

  block.height = H;
  block.width = W;
  block.childlessWidth = W;
}

// "START" along the oval's dome, the slots' labels, and the stop condition's label
function drawDecorations(block, piece, L) {
  const root = block.getSvgRoot();
  if (block.dfDecor) block.dfDecor.remove();
  const g = (block.dfDecor = svg("g", { class: "dfDecor", "pointer-events": "none" }, root));
  if (block.isInsertionMarker()) return;
  if (L.oval && block.isStart_) {
    // (the dome's own curve, moved down: the text follows the dome, dy below it)
    const id = "dfStart" + ++uid, A = G.ARC, W = L.W, dy = 21;
    svg("path", { id, fill: "none", d: `M 0,${A + dy} C 0,${-A / 3 + dy} ${W},${-A / 3 + dy} ${W},${A + dy}` }, g);
    const t = svg("text", { class: "dfStart" }, g);
    const tp = svg("textPath", { href: "#" + id, startOffset: "50%", "text-anchor": "middle" }, t);
    tp.textContent = "START";
  }
  const label = (text, x, y) => { const t = svg("text", { class: "dfLabel", x, y }, g); t.textContent = text; };
  for (const s of L.slots) if (s.label) label(s.label, s.x + G.NX, s.y + G.NH + G.LABEL + 2);
  if (L.outLabel) label(L.outLabel, G.NX + G.NW + 6, L.H - 5);
  for (const m of L.mouths) if (m.label) {   // ("else": on the bar above its mouth, as far left as the piece's label, centered on the bar)
    const t = svg("text", { class: "blocklyText", x: G.PADX, y: m.top - G.ELSEBAR / 2, "dominant-baseline": "central" }, g);
    t.textContent = m.label;
  }
  if (L.mouth && piece.stop) {   // just left of its notch, styled like the piece's label
    const t = svg("text", { class: "blocklyText", x: L.W - G.TD - 6, y: L.mouth.bottom + G.R + G.TH / 2, "text-anchor": "end", "dominant-baseline": "central" }, g);
    t.textContent = piece.stop.label;
  }
}

// A piece's decorations ("until", "else", the slots' labels) are drawn in front of the pieces inside it.
// (Stems and hooks are part of their own pieces' outlines: the pieces they pass are below them on the
// spine, which are the pieces they're in, so they're in front of those anyway.) Clicking
// a piece brings it to the front (Blockly moves it, and each piece it's in, to the end of its
// parent's children, a frame later), which would put it in front of them, so afterwards they go back
// in front.
const moveToFront = B.BlockSvg.prototype.moveSvgRootToFront;
B.BlockSvg.prototype.moveSvgRootToFront = function (...args) {
  moveToFront.apply(this, args);
  requestAnimationFrame(() => {   // (after Blockly's own, which is also a frame later)
    for (let b = this; b && !b.isDisposed(); b = b.getParent()) {
      const g = b.dfDecor;
      if (g && g.parentNode && g.parentNode.lastChild !== g) g.parentNode.appendChild(g);
    }
  });
};

// called with each piece after it's drawn (e.g. to keep a highlight drawn elsewhere in step)
export const afterRender = new Set();

export const GEOMETRY = G;
