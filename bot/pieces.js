// The pieces of the language: this registry is the only place where a piece is defined.
//
// The language is purely functional. A piece is a function: its inputs arrive in slots on its top
// (from the pieces above it), its output leaves through the plug on its bottom (to the piece below),
// and its constant parameters are widgets in its body. The renderer (render.js) draws pieces from
// these definitions, the machine (machine.js) runs them, and nothing else knows what they do.
//
//   label    the piece's name, drawn in its body
//   shape    "rect", "oval" (no inputs), "c" (with a body), "w" (two gaps for Boolean inputs, its
//            label on its bottom bar between them), or "e" (gaps stacked on its left: one for each tool,
//            see gaps, or the two mouths of "if … else", see orelse)
//   color    its fill (dark: true if it's light, so that its label is dark)
//   inputs   [{ name, type, label?, side? }]: the slots on top, left to right. A label is only for
//            when there's more than one (a lone input's meaning is obvious). Boolean inputs come from
//            the side: side "right" (a notch on the piece's right edge) or "gap" (a notch on the left
//            wall of one of a "w" piece's gaps). pred: true (with side "right", on a C): an if's
//            predicate, on the right of its top arm; it isn't fed into the piece, the machine evaluates
//            it first (machine.js).
//   output   { type, label?, side? }: the plug on the bottom (none: the piece is where a program
//            ends). side: "left" for a Boolean, a triangle pointing left (into an "until" notch).
//   secondary { name, type: "Boolean", hook: true }: a second output, a hook on the far right of the
//            bottom: when the piece is on the spine that feeds a C's condition (a repeat's body, the
//            pieces above an if), it reaches into one of the condition's empty Boolean slots (or the
//            empty notch itself), and it's computed by the machine (see hookPairs).
//   gaps     { prefix, type }: an "e" piece's gaps, as many as there are pieces in them, plus an empty
//            one at the end: inputs prefix + 0, 1, … of the type, inside the bottom of each gap (they're
//            optional). The top of each gap has a plug pointing down, as a C's mouth does.
//   tool     the name of the tool (tools.js) that a piece is: it goes in an "append tool result" gap
//   minWidth so that a second plug is far enough right
//   body     { name, type }: a function from type to type, given as a chain of pieces in the
//            piece's C-shaped mouth (the C's top feeds the chain's first slot; its last piece plugs
//            into the C's bottom). Such a piece is control: the machine runs it (machine.js), not run.
//   orelse   { name, type, label }: a second mouth, below the first, with the label on the bar between
//            them (if … else).
//   stop     { name, type, label }: a C's notch for a stop condition (a Boolean), on the right of its
//            bottom bar. Until it's filled, the C repeats forever and has no output. (A C without a
//            stop, like "only last message", runs its body once and always has an output.)
//   params   [{ name, kind, label?, suffix?, inline?, ... }]: constants set in the body, top to
//            bottom, left-aligned; a label goes before its widget and a suffix after it; inline puts
//            it on the same row as the one before (for the first one: right of the piece's label, or
//            first, if the piece has no label). Kinds (see WIDGETS): "textbox"; "dropdown" with
//            options: [[shown, value], …]; "number" with value, min, max, precision; "counter" (a whole
//            number with up and down arrows) with value, min, max; "checkbox".
//            value: a textbox's text to begin with (so the toolbox's copy comes with it).
//            required: a message; left empty, the program stops before it starts, with that error.
//            A textbox grows with its text and wraps it past maxWidth (default TEXTBOX_MAX_W;
//            Infinity: never); with fitRows, it's at least wide enough that its row is as wide as
//            the piece's other rows (its label, the rows of controls below it).
//
// Types are shapes: a Transcript is a trapezoid, a Boolean a triangle on the left,
// FunctionArguments two narrow prongs (||), and a FunctionResult one (|) (see render.js).
//   run      (inputs, params, outside, peek) => output, or a promise of it. `outside` is what comes
//            from outside the program: outside.askUser() is a promise of what the user types,
//            outside.signal aborts when the program is started over, and outside.preview(value)
//            shows a value that's still being made (a message as it streams in). peek.transcript, in
//            a condition: the transcript it's about (a repeat's that time around, or the one going
//            into an if).
//   canStart a piece that can be the program's START (there's exactly one in each program)
//
// Types are Blockly connection checks: an output only plugs into a slot of the same type.
import { emptyTranscript, addMessage } from "./transcript.js";
import { findFirst } from "./text.js";
import { MODELS, chat, chatMessages } from "./openrouter.js";
import { TOOLS } from "./tools.js";
import { formatResult, formatError } from "./toolcall.js";

const B = window.Blockly;

// (the pieces that add messages have the colors of those messages in the transcript view: see bot.css)
export const COLORS = {
  control: "#fdd09a",   // new transcript, repeat, if, if … else: light orange, so that the grey outlines between nested ones show (the old orange, #d9a02b, hid them), with dark labels
  system: "#ffffbf",    // append system prompt: a pale yellow (Jim, 2026-12-08; it was #fff3cc, which leaned orange), so its label is dark (dark: true)
  user: "#1f7aec",      // append user input
  llm: "#8a63d2",       // append LLM completion
  stop: "#d0eff6",      // stopping conditions (times, last message contains): very light cyan (farther from the user's blue), so their labels are dark (Jim, 2026-12-08)
  tools: "#4fa84f",     // the tools (their results are ipython messages, in the same green)
  logic: "#dcdcdc",     // Boolean operators (not, and, or): light grey, with dark labels (dark: true)
  dispatch: "#e8dbff",  // append tool result: pale violet (Jim, 2026-12-07; it was the control pieces' light orange, then #a4a1ff, #dcc9ff), with a dark label
  scope: "#ffa1c5",     // only last message: light pink (Jim, 2026-12-07; it was the control pieces' light orange), with a dark label
  outline: "#8c8c8c",   // every piece's outline, so that connected pieces don't blend together
};

export const PIECES = {
  new_transcript: {
    label: "new transcript", shape: "oval", color: COLORS.control, dark: true,
    inputs: [], output: { type: "Transcript" }, params: [],
    canStart: true,
    run: () => emptyTranscript(),
  },
  add_system_prompt: {
    label: "append system prompt", shape: "rect", color: COLORS.system, dark: true,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" },
    params: [{ name: "TEXT", kind: "textbox" }],
    run: ([transcript], { TEXT }) => addMessage(transcript, "system", TEXT),
  },
  add_user_input: {
    label: "append user input", shape: "rect", color: COLORS.user,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" }, params: [],
    run: async ([transcript], params, outside) => addMessage(transcript, "user", await outside.askUser()),
  },
  // f applied again and again: x, f(x), f(f(x)), … until the condition in its "until" notch is true
  // (after a time around), and then that transcript is its output. With no condition, forever.
  repeat: {
    label: "repeat", shape: "c", color: COLORS.control, dark: true,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" }, params: [],
    body: { name: "BODY", type: "Transcript" },
    stop: { name: "UNTIL", type: "Boolean", label: "until" },
    control: "repeat",
  },
  // repeat, with no "until" (Day 2's toolbox, before stopping conditions): f applied again and again,
  // forever (until pause). It has no output, so nothing goes below it. The machine runs it as a repeat
  // whose condition is empty (machine.js).
  repeat_forever: {
    label: "repeat", shape: "c", color: COLORS.control, dark: true,
    inputs: [{ name: "IN", type: "Transcript" }], params: [],
    body: { name: "BODY", type: "Transcript" },
    control: "repeat",
  },
  // The function in its mouth, if the predicate (in the notch on the right of its top arm) is true;
  // otherwise the transcript goes through as it is. "if … else" has a second mouth, for when it's false.
  // The machine runs them (machine.js).
  if_then: {
    label: "if", shape: "c", color: COLORS.control, dark: true,
    inputs: [{ name: "IN", type: "Transcript" }, { name: "IF", type: "Boolean", side: "right", pred: true }],
    output: { type: "Transcript" }, params: [],
    body: { name: "THEN", type: "Transcript" },
    control: "if",
  },
  if_else: {
    label: "if", shape: "e", color: COLORS.control, dark: true,
    inputs: [{ name: "IN", type: "Transcript" }, { name: "IF", type: "Boolean", side: "right", pred: true }],
    output: { type: "Transcript" }, params: [],
    body: { name: "THEN", type: "Transcript" },
    orelse: { name: "ELSE", type: "Transcript", label: "else" },
    control: "if",
  },
  // A Boolean that isn't a pure function: in a repeat's "until" condition, it's false until the repeat
  // has gone around N times, and then true. Alone in the notch, the repeat goes around exactly N
  // times; with "or", at most N; with "and", at least N. The machine counts (machine.js).
  times: {
    label: "", shape: "rect", color: COLORS.stop, dark: true,
    inputs: [], output: { type: "Boolean", side: "left" },
    params: [{ name: "N", kind: "counter", inline: true, suffix: "times", value: 1, min: 1, max: 1000000 }],
    control: "count",
  },
  // The function in its mouth, applied once, and then only its result's last message is kept: the
  // output is the transcript going in plus that message (so what the function did to get there, such
  // as reasoning or tool calls, doesn't stay in the conversation, just what it led to). The machine
  // runs it (machine.js).
  only_last: {
    label: "only last message", shape: "c", color: COLORS.scope, dark: true,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" }, params: [],
    body: { name: "BODY", type: "Transcript" },
    control: "only_last",
  },
  // Whether the last LLM completion (assistant message) in the transcript of the condition it's in
  // contains the text: in a repeat's "until", that time around's; in an if's predicate, the one going
  // into the if (Jim, 2026-12-08: it looks at what it's ultimately connected to, as "times" does). No
  // assistant message: false.
  contains: {
    label: "last message contains", shape: "rect", color: COLORS.stop, dark: true,
    inputs: [], output: { type: "Boolean", side: "left" },
    params: [
      { name: "TEXT", kind: "textbox", fitRows: true, required: "contains what?" },   // (on a row of its own, as wide as the label: Jim)
      { name: "WORD", kind: "checkbox", suffix: "whole word" },
      { name: "CASE", kind: "checkbox", suffix: "case-sensitive" },
    ],
    run: (inputs, { TEXT, WORD, CASE }, outside, peek) => {
      const t = (peek && peek.transcript) || [];
      let m = null;
      for (let i = t.length - 1; i >= 0 && !m; i--) if (t[i].role === "assistant") m = t[i];
      return !!m && !!findFirst({ str: TEXT, word: WORD === "TRUE", cs: CASE === "TRUE" }, m.text);
    },
  },
  // Boolean operators: Booleans go right to left, into a notch on the right of "not", or into the left
  // walls of the gaps of "and" and "or"
  not: {
    label: "not", shape: "rect", color: COLORS.logic, dark: true,
    inputs: [{ name: "IN", type: "Boolean", side: "right" }], output: { type: "Boolean", side: "left" }, params: [],
    run: ([b]) => !b,
  },
  and: {
    label: "and", shape: "w", color: COLORS.logic, dark: true,
    inputs: [{ name: "A", type: "Boolean", side: "gap" }, { name: "B", type: "Boolean", side: "gap" }],
    output: { type: "Boolean", side: "left" }, params: [],
    run: ([a, b]) => a && b,
  },
  or: {
    label: "or", shape: "w", color: COLORS.logic, dark: true,
    inputs: [{ name: "A", type: "Boolean", side: "gap" }, { name: "B", type: "Boolean", side: "gap" }],
    output: { type: "Boolean", side: "left" }, params: [],
    run: ([a, b]) => a || b,
  },
  add_llm_completion: {
    label: "append LLM completion", shape: "rect", color: COLORS.llm,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" },
    params: [
      { name: "MODEL", kind: "dropdown", options: MODELS.map((m) => [m.replace(/^[^/]*\//, ""), m]) },
      { name: "TEMP", kind: "number", label: "temperature", value: 0.7, min: 0, max: 2, precision: 0.1 },
    ],
    // One whole message (the model's next turn); the view shows it as it streams in.
    // So that a loop can't use up the class's credits: after MAX_UNANSWERED completions with no user
    // or system message since, there's no call (no cost), just an empty assistant message, as if the
    // model had lost interest. (A canned conversation of up to that many completions still works.)
    run: async ([transcript], { MODEL, TEMP }, outside) => {
      if (completionsSincePrompt(transcript) >= MAX_UNANSWERED) return addMessage(transcript, "assistant", "");
      let cut = false;   // (at the length limit: the view says so, the model isn't told)
      outside.preview(addMessage(transcript, "assistant", "", { streaming: true }));   // (it's coming)
      let text;
      try {
        text = await chat({
          messages: chatMessages(transcript), model: MODEL, temperature: TEMP, signal: outside.signal,
          onText: (t) => outside.preview(addMessage(transcript, "assistant", t, { streaming: true })),
          onFinish: (reason) => { cut = reason === "length"; },
        });
      } catch (e) {
        outside.preview(transcript);   // (no message after all)
        throw e;
      }
      return addMessage(transcript, "assistant", text, cut ? { cut: true } : undefined);
    },
  },
  // If the transcript's last message is a tool call (toolcall.js), the tool in the gaps with that
  // name gets the call's arguments, and its result is added as an "ipython" message (or an error
  // is, if the call is malformed or there's no such tool). Its hook is true if the last message isn't
  // a tool call at all (and then the transcript goes through as it is), so that a repeat around an
  // LLM completion and this stops when the LLM answers instead of calling a tool. Not hooked to
  // anything, a message that isn't a tool call is an error too. The machine runs it (machine.js).
  add_tool_result: {
    label: "append tool result", shape: "e", color: COLORS.dispatch, dark: true,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" }, params: [],
    gaps: { prefix: "TOOL", type: "FunctionResult" },
    secondary: { name: "HOOK", type: "Boolean", hook: true },
    control: "tools",
  },
  // the tools (tools.js): each one takes a call's arguments (its slot is bound to them, as a C's
  // body's first slot is) and returns the text of the result message (a tool can take a while, e.g.
  // downloading a book: the piece glows meanwhile)
  ...Object.fromEntries(Object.entries(TOOLS).map(([name, tool]) => ["tool_" + name, {
    label: tool.signature, shape: "rect", color: COLORS.tools,
    inputs: [{ name: "ARGS", type: "FunctionArguments" }], output: { type: "FunctionResult" }, params: [],
    tool: name,
    run: async ([args]) => {
      try { return formatResult(await tool.run(args)); } catch (e) { return formatError(e.message); }
    },
  }])),
};

// A piece's first slot on top (the one a chain's spine goes up through: as in machine.js), if any.
export const firstTopDef = (piece) => (piece ? piece.inputs.find((d) => !d.side) : undefined);
const predDef = (piece) => piece.inputs.find((d) => d.pred);
// A C's condition: a repeat's "until", an if's predicate ({ name } of its notch), or null.
export function condOf(c) {
  const p = c.piece;
  if (!p || !p.body) return null;
  if (p.stop) return { name: p.stop.name };
  const d = predDef(p);
  return d ? { name: d.name } : null;
}
// The spine that feeds a C's condition, from the bottom up: a repeat's body (from its last piece
// up), an if's top (from the piece on its first slot up). Following first slots; not above a C
// (what's above it is the C's business). Empty for a C without a condition.
export function feedSpine(c) {
  const p = c.piece, cond = condOf(c);
  if (!cond) return [];
  let b = c.getInputTargetBlock(p.stop ? p.body.name : firstTopDef(p).name);
  const out = [];
  while (b && b.piece) {
    out.push(b);
    if (b.piece.body) break;
    const f = firstTopDef(b.piece);
    b = f ? b.getInputTargetBlock(f.name) : null;
  }
  return out;
}
export const hasHook = (b) => !!(b.piece && b.piece.secondary && b.piece.secondary.hook);
// Where the hooks ("append tool result"'s) on the spine that feeds a C's condition go: from the bottom
// up, into the condition's empty Boolean slots, left to right ({ hook, block, name }), or, with no
// condition, the first one into the empty notch itself ({ hook, notch: true }) (render.js, machine.js).
export function hookPairs(c) {
  const cond = condOf(c);
  if (!cond) return [];
  const hooks = feedSpine(c).filter(hasHook);
  if (!hooks.length) return [];
  const expr = c.getInputTargetBlock(cond.name);
  if (!expr) return [{ hook: hooks[0], notch: true }];
  return emptyBoolSlots(expr).slice(0, hooks.length).map((s, k) => ({ hook: hooks[k], block: s.block, name: s.name }));
}
// a condition's empty Boolean slots, left to right ({ block, name }); the renderer lists their
// positions in the same order (render.js dfEmptyBools)
export function emptyBoolSlots(cond) {
  const out = [];
  const walk = (b) => {
    for (const d of b.piece.inputs) {
      if (d.type !== "Boolean" || !d.side) continue;
      const c = b.getInputTargetBlock(d.name);
      if (!c) out.push({ block: b, name: d.name });
      else if (c.piece) walk(c);
    }
  };
  if (cond && cond.piece) walk(cond);
  return out;
}
// whether a C stops (and so has an output): with a condition in its "until" notch, or a hook in it
export const stops = (block) => !!(block.getInputTargetBlock(block.piece.stop.name) || hookPairs(block).some((p) => p.notch));

// LLM completions (assistant messages) since the last user or system message (Jim, 2026-12-07: a
// system prompt counts the same as the user's, so a reasoning loop's prompts each reset the count)
const MAX_UNANSWERED = 100;   // (it was 10 until 2026-12-07: Jim)
const PROMPTS = ["user", "system"];
function completionsSincePrompt(transcript) {
  let n = 0;
  for (let i = transcript.length - 1; i >= 0 && !PROMPTS.includes(transcript[i].role); i--) if (transcript[i].role === "assistant") n++;
  return n;
}

// The widgets for constant parameters.
let TextBox = null;   // (made in definePieces, once the multiline field is loaded)
let CheckBox = null;
let ToggleLabel = null;
let Counter = null;
let Menu = null;
const ARROWS = 13;    // a counter's arrows: their column's width
const CHECKBOX = 18;  // a checkbox's size: big enough for an easy-to-see ×
const CROSS = 9;      // the ×'s width and height, centered in the box
const WIDGETS = {
  textbox: (p) => {
    const f = new TextBox(p.value || "");
    f.maxDisplayLength = Infinity;   // the piece grows to show all of it
    f.maxWidth = p.maxWidth || TEXTBOX_MAX_W;
    f.fitRows = !!p.fitRows;
    return f;
  },
  dropdown: (p) => new Menu(p.options),
  number: (p) => new B.FieldNumber(p.value, p.min, p.max, p.precision),
  counter: (p) => new Counter(p.value, p.min, p.max, 1),
  checkbox: (p) => new CheckBox(p.value ? "TRUE" : "FALSE", undefined, { checkCharacter: "\u00d7" }),
};
const TEXTBOX_MIN_W = 140;   // so that an empty one is still a box to click in
const TEXTBOX_MAX_W = 480;   // wider than this, its text wraps (at spaces, or anywhere in a long word)
const TEXTBOX_TOOLBOX_MAX_W = 240;   // (in the toolbox: so that prefilled text doesn't make it wide)

// Whether a slot is one whose chain gets a binding from above (a C's mouths, an "e" piece's gaps:
// the plug pointing down from the mouth's or gap's top goes into the first empty slot at the top of
// the chain in it).
function isBinding(block, name) {
  const p = block.piece;
  if (!p || !name) return false;
  if ((p.body && p.body.name === name) || (p.orelse && p.orelse.name === name)) return true;
  return !!(p.gaps && name.startsWith(p.gaps.prefix) && /^\d+$/.test(name.slice(p.gaps.prefix.length)));
}
// whether the chain ending at block (following first slots up) has an empty slot at its top
// (an insertion marker counts as empty: it's where the piece being dragged would go)
function openTop(block) {
  for (let b = block; b; ) {
    const f = firstTopDef(b.piece);
    if (!f) return false;
    const t = b.getInputTargetBlock(f.name);
    if (!t || t.isInsertionMarker()) return true;
    b = t;
  }
  return true;
}
// whether a piece is on the spine of a chain in a mouth or gap (down through first slots to one)
function inMouth(block) {
  for (let c = block; ;) {
    const p = c.getParent(), inp = p && p.piece && p.getInputWithBlock(c);
    if (!inp) return false;
    if (isBinding(p, inp.name)) return true;
    const f = firstTopDef(p.piece);
    if (!f || f.name !== inp.name) return false;
    c = p;
  }
}

// whether a Boolean expression has a "times" in it
const hasTimes = (b) => b.getDescendants(false).some((d) => d.piece && d.piece.control === "count" && !d.isInsertionMarker());
// what a Boolean slot ends up in, following Boolean pieces down: "until" (a repeat's), "pred" (an if's
// predicate), or null (neither, yet)
function condContext(block, name) {
  for (let b = block, n = name; b && b.piece;) {
    if (b.piece.body) {
      if (b.piece.stop && b.piece.stop.name === n) return "until";
      const pd = predDef(b.piece);
      return pd && pd.name === n ? "pred" : null;
    }
    const out = b.outputConnection && b.outputConnection.targetConnection;
    if (!out || !out.getParentInput()) return null;
    n = out.getParentInput().name;
    b = out.getSourceBlock();
  }
  return null;
}

// Dragging only connects what fits, as the shapes say:
// - nothing below a C whose "until" is empty (it would never get anything);
// - a chain goes into a mouth (or a gap) only if there's an empty slot at its top, for the plug
//   pointing down from the mouth's top: not a chain that starts with "new transcript" (Jim). So no C
//   closes around one, and no piece without a slot on top goes on top of a chain that's in a mouth;
// - "times" only goes where it ends up in a repeat's "until" (it counts that repeat's times around),
//   not in an if's predicate.
// Only drags are checked, so loading and undo connect whatever was connected.
export class DragChecker extends B.ConnectionChecker {
  doDragChecks(a, b, distance) {
    if (!super.doDragChecks(a, b, distance)) return false;
    const T = B.ConnectionType;
    const out = a.type === T.OUTPUT_VALUE ? a : b.type === T.OUTPUT_VALUE ? b : null;
    const block = out && out.getSourceBlock();
    if (block && block.piece && block.piece.stop && !stops(block)) return false;
    const inp = out === a ? b : a;
    if (!out || !inp || inp.type !== T.INPUT_VALUE) return true;
    const parent = inp.getSourceBlock(), name = inp.getParentInput() && inp.getParentInput().name;
    if (!parent || !parent.piece) return true;
    const boolean = (out.getCheck() || []).includes("Boolean");
    if (boolean && hasTimes(block) && condContext(parent, name) === "pred") return false;
    const occupant = inp.targetBlock();
    const orphan = occupant && !occupant.isInsertionMarker() && occupant !== block ? occupant : null;
    // into a mouth or gap: (what's there now goes on the top of the chain, if it can)
    if (isBinding(parent, name)) return openTop(block) && (!orphan || openTop(orphan));
    // onto the top of a chain in a mouth or gap
    const f = firstTopDef(parent.piece);
    if (f && f.name === name && inMouth(parent)) return openTop(block);
    return true;
  }
}
B.registry.register(B.registry.Type.CONNECTION_CHECKER, "botChecker", DragChecker, true);

// a line of text broken into lines no wider than max: at spaces, or anywhere in a word too long
function wrap(line, max, width) {
  if (width(line) <= max) return [line];
  const out = [];
  let cur = "";
  for (const word of line.split(/(?<= )/)) {   // (each word keeps its trailing space)
    if (width(cur + word) <= max || !cur) cur += word;
    else { out.push(cur); cur = word; }
    while (width(cur) > max && cur.length > 1) {   // a word too long for a line
      let k = cur.length - 1;
      while (k > 1 && width(cur.slice(0, k)) > max) k--;
      out.push(cur.slice(0, k));
      cur = cur.slice(k);
    }
  }
  out.push(cur);
  return out;
}

// Blockly block types, made from PIECES.
export function definePieces() {
  if (B.Blocks.new_transcript) return;
  BlocklyMultiline.registerFieldMultilineInput();
  B.FieldMultilineInput = BlocklyMultiline.FieldMultilineInput;
  B.FieldMultilineInput.showHint = false;      // no "⏎ newline / ⇧⏎ commit" bar
  B.FieldMultilineInput.enterCommits = false;  // Enter makes a new line
  // a checkbox with a bigger box and its × centered in it (the box's color is in bot.css). The × is
  // drawn as two strokes, not a character, so that it's exactly centered whatever the font.
  // a checkbox's label: clicking it clicks the checkbox (dragging it drags the piece, as usual)
  ToggleLabel = class extends B.FieldLabel {
    constructor(text, target) { super(text); this.target = target; this.EDITABLE = true; this.SERIALIZABLE = false; }
    showEditor_() {
      const block = this.getSourceBlock(), box = block && block.getField(this.target);
      if (box) box.setValue(box.getValue() === "TRUE" ? "FALSE" : "TRUE");
    }
  };
  CheckBox = class extends B.FieldCheckbox {
    initView() {
      super.initView();
      const c = CHECKBOX / 2, r = CROSS / 2;
      this.cross = B.utils.dom.createSvgElement("path", { class: "dfCross", d: `M ${c - r} ${c - r} L ${c + r} ${c + r} M ${c + r} ${c - r} L ${c - r} ${c + r}` }, this.fieldGroup_);
      this.showCross();
    }
    doValueUpdate_(v) { super.doValueUpdate_(v); this.showCross(); }
    showCross() {   // (Blockly shows and hides its character; the character stays hidden, the × shows instead)
      if (this.textElement_) this.textElement_.style.display = "none";
      if (this.cross) this.cross.style.display = this.getValueBoolean() ? "" : "none";
    }
    updateSize_() {
      super.updateSize_();
      this.size_.width = this.size_.height = CHECKBOX;
      if (this.borderRect_) { this.borderRect_.setAttribute("width", CHECKBOX); this.borderRect_.setAttribute("height", CHECKBOX); }
    }
  };
  // a whole number, with arrows on its right that count it up and down (clicking the number edits it)
  // A drop-down whose box opens the browser's own menu, in place (Jim, 2026-12-08: Blockly's opened a
  // pop-up card with a pointer, below it). An invisible <select> is put over the box and its picker
  // opened; if the browser can't (no showPicker), Blockly's menu opens instead.
  Menu = class extends B.FieldDropdown {
    showEditor_(e) {
      const root = this.getSvgRoot(), r = root && (this.borderRect_ || root).getBoundingClientRect();
      if (!r || typeof HTMLSelectElement.prototype.showPicker !== "function") return super.showEditor_(e);
      const sel = document.createElement("select");
      sel.className = "dfMenu";
      for (const [text, value] of this.getOptions(false)) sel.add(new Option(text, value, false, value === this.getValue()));
      Object.assign(sel.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
      document.body.appendChild(sel);
      let gone = false;
      const done = () => { if (!gone) { gone = true; setTimeout(() => sel.remove(), 0); } };   // (not during its own events)
      sel.addEventListener("change", () => { if (sel.value !== this.getValue()) this.setValue(sel.value); done(); });
      sel.addEventListener("blur", done);
      sel.focus();
      try { sel.showPicker(); } catch (err) { done(); super.showEditor_(e); }
    }
  };
  Counter = class extends B.FieldNumber {
    initView() {
      super.initView();
      const svg = (tag, attrs, parent) => B.utils.dom.createSvgElement(tag, attrs, parent);
      this.arrows_ = svg("g", { class: "dfArrows" }, this.fieldGroup_);
      this.arrowParts_ = [+1, -1].map((dir) => {
        const g = svg("g", { class: "dfArrow" }, this.arrows_);
        const hit = svg("rect", { fill: "transparent" }, g), tip = svg("path", {}, g);
        g.addEventListener("pointerdown", (e) => {
          const block = this.getSourceBlock();
          if (!block || block.isInFlyout || !this.isCurrentlyEditable()) return;   // (in the toolbox: a drag)
          e.stopPropagation();
          e.preventDefault();
          this.setValue(Number(this.getValue()) + dir);
        });
        return { dir, hit, tip };
      });
    }
    updateSize_(margin) {
      super.updateSize_(margin);
      const x = this.size_.width, h = this.size_.height;
      this.size_.width = x + ARROWS;
      if (this.borderRect_) this.borderRect_.setAttribute("width", String(this.size_.width));
      for (const { dir, hit, tip } of this.arrowParts_ || []) {
        const y = dir > 0 ? 0 : h / 2, cx = x + ARROWS / 2 - 2, cy = y + h / 4 + (dir > 0 ? 1 : -1);
        hit.setAttribute("x", x - 2); hit.setAttribute("y", y); hit.setAttribute("width", ARROWS); hit.setAttribute("height", h / 2);
        tip.setAttribute("d", `M ${cx - 4},${cy + 2 * dir} L ${cx + 4},${cy + 2 * dir} L ${cx},${cy - 2.5 * dir} Z`);
      }
    }
  };
  // the textbox: grows with its text, up to TEXTBOX_MAX_W, and then wraps it
  const measure = document.createElement("canvas").getContext("2d");
  TextBox = class extends B.FieldMultilineInput {
    // the text as shown: each line wrapped to fit (spaces shown as non-breaking, as Blockly does)
    getDisplayText_() {
      const text = this.getText();
      if (!text) return B.Field.NBSP;
      const c = this.getConstants();
      measure.font = `${c.FIELD_TEXT_FONTWEIGHT} ${c.FIELD_TEXT_FONTSIZE}pt ${c.FIELD_TEXT_FONTFAMILY}`;
      const max = this.maxW() - 2 * c.FIELD_BORDER_RECT_X_PADDING;
      return text.split("\n").flatMap((line) => wrap(line, max, (t) => measure.measureText(t).width))
        .map((l) => l.replace(/\s/g, B.Field.NBSP)).join("\n");
    }
    // how wide this has to be for its row to be as wide as the piece's other rows
    widthOfRows() {
      const block = this.getSourceBlock(), rows = block ? block.inputList : [];
      const i = rows.findIndex((inp) => inp.fieldRow.includes(this));
      if (i < 0) return 0;
      const rowWidth = (fields) => fields.reduce((s, f) => s + f.getSize().width, 0) + Math.max(0, fields.length - 1) * 6;
      let w = 0;
      for (const inp of rows) if (inp !== rows[i] && !inp.connection) w = Math.max(w, rowWidth(inp.fieldRow.filter((f) => f.isVisible())));
      const others = rows[i].fieldRow.filter((f) => f !== this && f.isVisible());
      return w - rowWidth(others) - (others.length ? 6 : 0);
    }
    maxW() {
      const block = this.getSourceBlock();
      return block && block.isInFlyout ? Math.min(this.maxWidth, TEXTBOX_TOOLBOX_MAX_W) : this.maxWidth;
    }
    updateSize_() {
      super.updateSize_();
      this.setWidth_(Math.min(this.maxW(), Math.max(this.fitRows ? 0 : TEXTBOX_MIN_W, this.size_.width)));
    }
    // (measured each time the piece is laid out: the other rows may be measured after this)
    getSize() {
      const size = super.getSize();
      if (this.fitRows) this.setWidth_(Math.max(size.width, this.widthOfRows()));
      return this.size_;
    }
    setWidth_(w) {
      if (w === this.size_.width) return;
      this.size_.width = w;
      if (this.borderRect_) this.borderRect_.setAttribute("width", String(w));
    }
  };

  for (const [type, piece] of Object.entries(PIECES)) {
    B.Blocks[type] = {
      piece,
      isStart_: false,
      init() {
        for (const inp of piece.inputs) this.appendValueInput(inp.name).setCheck(inp.type);
        let row = this.appendDummyInput("LABEL");   // (an inline first param goes right of the label)
        if (piece.label) row.appendField(piece.label);
        if (piece.body) { this.appendValueInput(piece.body.name).setCheck(piece.body.type); row = null; }
        if (piece.orelse) this.appendValueInput(piece.orelse.name).setCheck(piece.orelse.type);
        for (const p of piece.params) {
          if (!p.inline || !row) row = this.appendDummyInput("P_" + p.name);
          if (p.label) row.appendField(p.label);
          row.appendField(WIDGETS[p.kind](p), p.name);
          if (p.suffix) row.appendField(p.kind === "checkbox" ? new ToggleLabel(p.suffix, p.name) : p.suffix);
        }
        if (piece.gaps) { this.dfGaps = 0; this.setGaps(1); }
        if (piece.stop) this.appendValueInput(piece.stop.name).setCheck(piece.stop.type);
        if (piece.output) this.setOutput(true, piece.output.type);
        this.setStyle(type);
      },
      // A C with an empty "until" repeats forever, so nothing goes below it: dragging a piece there
      // won't connect (DragChecker), and what was there comes off when the condition is taken out,
      // moving clearly away with everything attached to it, as part of the same change (so one undo
      // puts it all back; undo and redo themselves are left alone).
      //
      // An "e" piece's gaps follow the pieces in them: the pieces move up to fill empty gaps, and
      // there's one empty gap after them (also as part of the same change).
      //
      // (Blockly tells pieces about changes after the fact, in batches, so this looks at the piece as
      // it is once the batch is done, and files what it does under the latest change that moved
      // something into or out of it.)
      onchange(e) {
        if (!(piece.stop || piece.gaps) || this.isInFlyout || !e || e.isUiEvent || !e.recordUndo || this.dfTidying) return;
        this.dfTidying = true;
        setTimeout(() => { this.dfTidying = false; if (!this.isDisposed()) this.tidy(); }, 0);
      },
      tidy() {
        const stopsBadly = piece.stop && this.outputConnection && this.outputConnection.targetBlock() && !stops(this);
        const gaps = piece.gaps && this.gapInputs(), inside = gaps && gaps.map((g) => g.connection.targetBlock());
        const gapsBadly = gaps && inside.findIndex((b) => !b) !== inside.length - 1;   // (right: just the last one empty)
        if (!stopsBadly && !gapsBadly) return;
        const undo = this.workspace.getUndoStack();
        let group = null;
        for (let i = undo.length - 1; i >= 0 && !group; i--) if (undo[i].oldParentId === this.id || undo[i].newParentId === this.id) group = undo[i].group;
        if (!group && undo.length) group = undo[undo.length - 1].group;
        const old = B.Events.getGroup();
        B.Events.setGroup(group || true);
        try {
          if (stopsBadly) {
            const lower = this.outputConnection.targetBlock().getRootBlock();
            this.outputConnection.disconnect();
            lower.moveBy(30, 60);
          }
          if (gapsBadly) {
            let k = 0;
            for (let j = 0; j < gaps.length; j++) {
              if (!inside[j]) continue;
              if (j !== k) { inside[j].outputConnection.disconnect(); gaps[k].connection.connect(inside[j].outputConnection); }
              k++;
            }
            const before = JSON.stringify(this.saveExtraState());
            this.setGaps(k + 1);
            if (k + 1 !== gaps.length) B.Events.fire(new (B.Events.get(B.Events.BLOCK_CHANGE))(this, "mutation", null, before, JSON.stringify(this.saveExtraState())));
          }
        } finally { B.Events.setGroup(old); }
      },
      gapInputs() { return this.inputList.filter((i) => i.name.startsWith(piece.gaps.prefix) && /^\d+$/.test(i.name.slice(piece.gaps.prefix.length))); },
      setGaps(n) {
        n = Math.max(1, n | 0);
        const { prefix, type } = piece.gaps;
        while (this.dfGaps < n) {
          this.appendValueInput(prefix + this.dfGaps).setCheck(type);
          if (piece.stop) this.moveInputBefore(prefix + this.dfGaps, piece.stop.name);
          this.dfGaps++;
        }
        while (this.dfGaps > n) this.removeInput(prefix + --this.dfGaps);
        if (this.rendered) this.queueRender();
      },
      // the START piece (see canStart)
      setStart(on) {
        this.isStart_ = !!(on && piece.canStart);
        if (this.rendered) this.queueRender();
      },
      saveExtraState() {
        const s = {};
        if (this.isStart_) s.start = true;
        if (piece.gaps && this.dfGaps > 1) s.gaps = this.dfGaps;
        return Object.keys(s).length ? s : null;
      },
      loadExtraState(state) {
        this.setStart(state && state.start);
        if (piece.gaps) this.setGaps((state && state.gaps) || 1);
      },
      // START can't be deleted, nor can a piece that START feeds (deleting it would take START along)
      isDeletable() {
        return B.BlockSvg.prototype.isDeletable.call(this) && !this.isStart_ && !this.getDescendants(false).some((b) => b.isStart_);
      },
      // the box around this piece and everything plugged into it, including the pieces stacked above it
      // (Blockly's leaves those out: the trash can's list and "Clean up" would overlap them)
      getBoundingRectangle() {
        const r = B.BlockSvg.prototype.getBoundingRectangleWithoutChildren.call(this);
        for (const d of this.getDescendants(false)) {
          if (d === this) continue;
          const q = B.BlockSvg.prototype.getBoundingRectangleWithoutChildren.call(d);
          r.top = Math.min(r.top, q.top); r.bottom = Math.max(r.bottom, q.bottom);
          r.left = Math.min(r.left, q.left); r.right = Math.max(r.right, q.right);
        }
        return r;
      },
    };
  }
}

// The values of a piece's parameters.
export const paramsOf = (block) => Object.fromEntries(block.piece.params.map((p) => [p.name, block.getFieldValue(p.name)]));

// The toolbox's sections, and the pieces in each, in order. (Every program has its one "new
// transcript": START.)
export const CATEGORIES = {
  "Append Messages": ["add_system_prompt", "add_user_input", "add_llm_completion", "add_tool_result", "only_last"],
  "Control Structures": ["repeat", "if_then", "if_else"],
  "Stopping Conditions": ["times", "contains"],
  "Boolean Operators": ["not", "and", "or"],
  "Tools": Object.keys(TOOLS).map((name) => "tool_" + name),
};
// The simpler toolboxes of Days 2 and 3 (their "Toolbox" tab; "Full Toolbox" has everything): the pieces, with no sections.
// (Day 2's has no "append system prompt": Jim, 2026-12-14; it's still in its Full Toolbox.)
export const DAY2_PIECES = ["add_user_input", "add_llm_completion", "repeat_forever"];
export const DAY3_PIECES = ["add_system_prompt", "add_user_input", "add_llm_completion", "add_tool_result", "only_last", "repeat", ...CATEGORIES.Tools];
// all of it, each section under a label (ui.js draws the rules on either side of it); or, given a list
// of pieces, just those
export const toolbox = (types) => ({ kind: "flyoutToolbox", contents: [{ kind: "sep", gap: 14 }, ...(types
  ? types.flatMap((type) => [{ kind: "block", type }, { kind: "sep", gap: 20 }])
  : Object.entries(CATEGORIES).flatMap(([name, types]) => [
    { kind: "label", text: name, "web-class": "dfCategory" },
    ...types.map((type) => ({ kind: "block", type })),
  ]))] });

export const theme = () => B.Theme.defineTheme("dataflow", {
  base: B.Themes.Classic,
  blockStyles: Object.fromEntries(Object.entries(PIECES).map(([type, p]) => [type, { colourPrimary: p.color, colourSecondary: p.color, colourTertiary: COLORS.outline }])),
  componentStyles: {
    workspaceBackgroundColour: "#fff", toolboxBackgroundColour: "#fff", toolboxForegroundColour: "#333",
    flyoutBackgroundColour: "#fff", flyoutOpacity: 1,
  },
  fontStyle: { family: '"Helvetica Neue", Helvetica, Arial, sans-serif', size: 11 },
});

// A saved program from an older version of the language, brought up to date:
// - "last message" is gone (2026-12-08: "contains" looks at the last LLM completion itself), so it's
//   taken out of its chain: what was above it goes where it was
// - repeat had an "only last message" checkbox (ONLY_LAST); now that's a C of its own, so a repeat
//   with it checked becomes that C with the repeat inside
// - there were "begin / continue / end reasoning" pieces (user messages with editable text); now a
//   reasoning loop uses "append system prompt", so each becomes one with the same text
const REASONING = ["begin_reasoning", "continue_reasoning", "end_reasoning"];
export function upgradeProgram(json) {
  const up = (b) => {   // (returns what goes in b's place)
    if (!b || typeof b !== "object") return b;
    for (const [name, inp] of Object.entries(b.inputs || {})) if (inp.block) {
      inp.block = up(inp.block);
      if (!inp.block) delete b.inputs[name];
    }
    if (b.next && b.next.block) b.next.block = up(b.next.block);
    const gaps = PIECES[b.type] && PIECES[b.type].gaps;
    if (gaps && b.inputs) {   // (if a tool was dropped from a gap: the others move up, and one gap stays empty)
      const re = new RegExp("^" + gaps.prefix + "(\\d+)$");
      const full = Object.keys(b.inputs).filter((k) => re.test(k)).sort((x, y) => re.exec(x)[1] - re.exec(y)[1]);
      const moved = full.map((k) => b.inputs[k]);
      full.forEach((k) => delete b.inputs[k]);
      moved.forEach((inp, i) => { b.inputs[gaps.prefix + i] = inp; });
      const n = moved.length + 1;
      b.extraState = { ...(b.extraState || {}) };
      if (n > 1) b.extraState.gaps = n; else delete b.extraState.gaps;
      if (!Object.keys(b.extraState).length) delete b.extraState;
    }
    if (REASONING.includes(b.type)) b.type = "add_system_prompt";
    if (/^tool_/.test(b.type) && !(b.type.slice(5) in TOOLS)) return null;   // (a tool that's gone, e.g. count, 2026-12-09)
    if (b.type === "last_message") {
      const above = b.inputs && b.inputs.IN && b.inputs.IN.block;
      if (above && "x" in b) { above.x = b.x; above.y = b.y; }   // (a program's last piece: the one above it is now)
      return above || null;
    }
    if (b.type === "repeat" && b.fields && "ONLY_LAST" in b.fields) {
      const on = b.fields.ONLY_LAST === "TRUE";
      delete b.fields.ONLY_LAST;
      if (on) {
        const c = { type: "only_last", inputs: { BODY: { block: b } } };
        if (b.inputs && b.inputs.IN) { c.inputs.IN = b.inputs.IN; delete b.inputs.IN; }
        for (const k of ["x", "y"]) if (k in b) { c[k] = b[k]; delete b[k]; }
        return c;
      }
    }
    return b;
  };
  if (json && json.blocks && Array.isArray(json.blocks.blocks)) json.blocks.blocks = json.blocks.blocks.map(up).filter(Boolean);
  return json;
}

// a new program: just START
export const newProgram = () => ({ blocks: { languageVersion: 0, blocks: [
  { type: "new_transcript", x: 40, y: 40, extraState: { start: true } },
] } });
