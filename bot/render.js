// A Blockly renderer for dataflow pieces (see pieces.js): inputs are female notches on a piece's top,
// the output is a male plug on its bottom, and the parameters are laid out in its body.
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
// piece plugs into the slot in the mouth's bottom. The mouth grows to fit the body. A triangular
// notch on the right of the bottom bar is for a stop condition (later).

const B = window.Blockly;
const INPUT_VALUE = (B.inputs && B.inputs.inputTypes ? B.inputs.inputTypes : B.inputTypes).VALUE;

const G = {
  NX: 16,        // a notch or plug starts this far from a piece's (or arm's) left edge
  NW: 24,        // its width
  NH: 6,         // its depth
  NI: 5,         // its slant
  R: 8,          // corner radius
  PADX: 12, PADY: 9, ROWGAP: 6,
  GAPY: 6,       // between a step's feeders and the step above it
  EMPTY: 22,     // the height of an arm over an empty slot
  MINW: 110,
  ARC: 24,       // the dome on an oval piece
  LABEL: 10,     // slot-label font size
  CARM: 18,      // the C's left arm
  MOUTH: 28,     // an empty mouth's height
  FOOT: 36,      // the C's bottom bar
  TD: 15, TH: 20, // the stop condition's notch: depth, height
  CMINW: 156,    // a C's width (at least): room for the stop condition's label and notch
};
G.ARMW = 2 * G.NX + G.NW;

const notchRight = () => `l ${G.NI},${G.NH} h ${G.NW - 2 * G.NI} l ${G.NI},${-G.NH}`;   // dips down, drawn left to right
const plugLeft = () => `l ${-G.NI},${G.NH} h ${-(G.NW - 2 * G.NI)} l ${-G.NI},${-G.NH}`;  // sticks out, drawn right to left
const HIGHLIGHT = `m 0,0 ${notchRight()}`;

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
  }
}
B.blockRendering.register("dataflow", DataflowRenderer);

// what's stacked above a piece (feeding it), measured up from its top edge
const extentAbove = (block) => block.dfExtentAbove || 0;

function layout(block, piece) {
  const bodyName = piece.body && piece.body.name;
  const inputs = block.inputList.filter((i) => i.type === INPUT_VALUE && i.name !== bodyName);
  const bodyInput = bodyName ? block.getInput(bodyName) : null;
  const rows = block.inputList
    .filter((i) => i.type !== INPUT_VALUE)
    .map((inp) => {
      const fields = inp.fieldRow.filter((f) => f.isVisible()).map((f) => ({ f, size: f.getSize() }));
      const w = fields.reduce((s, x) => s + x.size.width, 0) + Math.max(0, fields.length - 1) * 6;
      const h = fields.reduce((m, x) => Math.max(m, x.size.height), 0);
      return { fields, w, h };
    })
    .filter((r) => r.fields.length);
  const oval = piece.shape === "oval" && !inputs.length;
  const labels = piece.inputs.map((p) => p.label || "");
  const topLabelRow = labels[inputs.length - 1] ? G.LABEL + 4 : 0;   // the rightmost slot's label goes in the body
  const outLabel = piece.output && piece.output.label;
  const bottomLabelRow = outLabel ? G.LABEL + 4 : 0;

  const contentW = rows.reduce((m, r) => Math.max(m, r.w), 0);
  const contentH = rows.reduce((s, r) => s + r.h, 0) + Math.max(0, rows.length - 1) * G.ROWGAP;
  const n = inputs.length;
  let W = Math.max(G.MINW, contentW + 2 * G.PADX, n * G.ARMW);
  if (oval) W = Math.max(W, contentW + 2 * G.PADX + 2 * G.ARC);

  // the staircase: slot i's height, measured from the top of the piece
  const clearance = inputs.map((inp) => {
    const c = inp.connection && inp.connection.targetBlock();
    return c ? c.height + extentAbove(c) : G.EMPTY;
  });
  const rel = new Array(n).fill(0);
  for (let i = n - 2; i >= 0; i--) rel[i] = rel[i + 1] - clearance[i + 1] - G.GAPY;
  const bodyTop = n ? -rel[0] : 0;
  const slots = inputs.map((inp, i) => ({ inp, x: i * G.ARMW, y: rel[i] + bodyTop, label: labels[i] }));
  const top = oval ? G.ARC : 0;
  const bodyH = top + 2 * G.PADY + contentH + topLabelRow + bottomLabelRow;
  let H = bodyTop + bodyH;
  // a C: the mouth (as tall as the body in it), then the bottom bar
  let mouth = null;
  if (bodyInput) {
    const inner = bodyInput.connection && bodyInput.connection.targetBlock();
    const top = H, h = inner ? inner.height + extentAbove(inner) : G.MOUTH;
    mouth = { input: bodyInput, top, bottom: top + h };
    H = mouth.bottom + G.FOOT;
    W = Math.max(W, G.CMINW);
  }
  const fed = n && inputs[0].connection && inputs[0].connection.targetBlock();
  block.dfExtentAbove = n ? (fed ? fed.height + extentAbove(fed) : 0) : 0;
  return { W, H, bodyTop, top, rows, slots, oval, topLabelRow, outLabel, contentW, mouth };
}

function draw(block, piece, L) {
  const { NX, NW, R } = G;
  const { W, H, bodyTop, slots, oval, mouth } = L;
  const out = !!block.outputConnection;
  const bottom = (x) => (out ? ` H ${NX + NW} ${plugLeft()}` : "") + ` H ${x}`;   // the bottom edge, right to left (with the plug)
  let d;
  if (oval) {
    const R2 = 14, A = G.ARC;
    d = `M 0,${A} C 0,${-A / 3} ${W},${-A / 3} ${W},${A} V ${H - R2} a ${R2},${R2} 0 0 1 ${-R2},${R2}${bottom(R2)} a ${R2},${R2} 0 0 1 ${-R2},${-R2} Z`;
  } else {
    d = `M 0,${R} a ${R},${R} 0 0 1 ${R},${-R}`;
    slots.forEach((s, i) => {
      d += ` H ${s.x + NX} ${notchRight()}`;
      if (i < slots.length - 1) d += ` H ${slots[i + 1].x} V ${slots[i + 1].y}`;
    });
    d += ` H ${W - R} a ${R},${R} 0 0 1 ${R},${R}`;
    // (with no inputs, the top edge is drawn by the line above)
    if (mouth) {
      const r = 4, A = G.CARM, { TD, TH } = G;
      d += ` V ${mouth.top - R} a ${R},${R} 0 0 1 ${-R},${R}`;                       // into the mouth
      d += ` H ${A + NX + NW} ${plugLeft()} H ${A + r} a ${r},${r} 0 0 0 ${-r},${r}`;  // the plug pointing down
      d += ` V ${mouth.bottom - r} a ${r},${r} 0 0 0 ${r},${r}`;
      d += ` H ${A + NX} ${notchRight()} H ${W - R} a ${R},${R} 0 0 1 ${R},${R}`;      // the slot for the body
      d += ` V ${mouth.bottom + R} l ${-TD},${TH / 2} l ${TD},${TH / 2}`;             // the stop condition's notch
    }
    d += ` V ${H - R} a ${R},${R} 0 0 1 ${-R},${R}${bottom(R)} a ${R},${R} 0 0 1 ${-R},${-R} Z`;
  }
  block.pathObject.setPath(d);

  // the body's rows (a label, then the parameters)
  let y = bodyTop + L.top + G.PADY + L.topLabelRow;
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

  // connections: inputs at their notches, the output at the plug
  for (const s of slots) if (s.inp.connection) s.inp.connection.setOffsetInBlock(s.x + NX, s.y);
  if (mouth && mouth.input.connection) mouth.input.connection.setOffsetInBlock(G.CARM + NX, mouth.bottom);
  if (block.outputConnection) block.outputConnection.setOffsetInBlock(NX, H);
  for (const c of [block.outputConnection, ...slots.map((s) => s.inp.connection), mouth && mouth.input.connection]) {
    if (!c) continue;
    const o = c.getOffsetInBlock();
    if (c.isHighlighted && c.isHighlighted()) block.pathObject.addConnectionHighlight(c, HIGHLIGHT, new B.utils.Coordinate(o.x, o.y), false);
    else block.pathObject.removeConnectionHighlight(c);
  }

  block.height = H;
  block.width = W;
  block.childlessWidth = W;
}

// "START" along the oval's dome, and the slots' labels
function drawDecorations(block, piece, L) {
  const root = block.getSvgRoot();
  if (block.dfDecor) block.dfDecor.remove();
  const g = (block.dfDecor = svg("g", { class: "dfDecor", "pointer-events": "none" }, root));
  if (block.isInsertionMarker()) return;
  if (L.oval && block.isStart_) {
    const id = "dfStart" + ++uid, A = G.ARC, W = L.W, inset = 0.14 * W, dy = 12;
    svg("path", { id, fill: "none", d: `M ${inset},${A + dy} C ${inset},${-A / 3 + dy} ${W - inset},${-A / 3 + dy} ${W - inset},${A + dy}` }, g);
    const t = svg("text", { class: "dfStart" }, g);
    const tp = svg("textPath", { href: "#" + id, startOffset: "50%", "text-anchor": "middle" }, t);
    tp.textContent = "START";
  }
  const label = (text, x, y) => { const t = svg("text", { class: "dfLabel", x, y }, g); t.textContent = text; };
  for (const s of L.slots) if (s.label) label(s.label, s.x + G.NX, s.y + G.NH + G.LABEL + 2);
  if (L.mouth && piece.stop) {   // the stop condition's label, just left of its notch (styled like the piece's label)
    const t = svg("text", { class: "blocklyText", x: L.W - G.TD - 6, y: L.mouth.bottom + G.R + G.TH / 2, "text-anchor": "end", "dominant-baseline": "central" }, g);
    t.textContent = piece.stop.label;
  }
  if (L.outLabel) label(L.outLabel, G.NX + G.NW + 6, L.H - 5);
}

export const GEOMETRY = G;
