// The pieces of the language: this registry is the only place where a piece is defined.
//
// The language is purely functional. A piece is a function: its inputs arrive in slots on its top
// (from the pieces above it), its output leaves through the plug on its bottom (to the piece below),
// and its constant parameters are widgets in its body. The renderer (render.js) draws pieces from
// these definitions, the machine (machine.js) runs them, and nothing else knows what they do.
//
//   label    the piece's name, drawn in its body
//   shape    "rect", "oval" (no inputs), "c" (with a body), or "w" (two gaps for Boolean inputs, its
//            label on its bottom bar between them)
//   color    its fill (dark: true if it's light, so that its label is dark)
//   inputs   [{ name, type, label?, fromAbove?, side? }]: the slots on top, left to right. A label is
//            only for when there's more than one (a lone input's meaning is obvious). A fromAbove slot
//            has no plug in it: it gets a second output from above (in a repeat's "until" condition,
//            the square slots, left to right, get the messages of the pieces with square plugs at the
//            bottom of the repeat's body, from the bottom up; the repeat lines them up). Boolean
//            inputs come from the side: side "right" (a notch on the piece's right edge) or "gap" (a
//            notch on the left wall of one of a "w" piece's gaps).
//   output   { type, label?, side? }: the plug on the bottom (none: the piece is where a program
//            ends). side: "left" for a Boolean, a triangle pointing left (into an "until" notch).
//   secondary { name, type, of(output, params) }: a second output, as a plug on the far right of the
//            bottom, computed from the piece's output
//   minWidth so that a second plug is far enough right
//   body     { name, type }: a function from type to type, given as a chain of pieces in the
//            piece's C-shaped mouth (the C's top feeds the chain's first slot; its last piece plugs
//            into the C's bottom). Such a piece is control: the machine runs it (machine.js), not run.
//   stop     { name, type, label }: a C's notch for a stop condition (a Boolean), on the right of its
//            bottom bar. Until it's filled, the C repeats forever and has no output.
//   params   [{ name, kind, label?, suffix?, inline?, ... }]: constants set in the body, top to
//            bottom, left-aligned; a label goes before its widget and a suffix after it; inline puts
//            it on the same row as the one before (for the first one: right of the piece's label). Kinds (see WIDGETS): "textbox"; "dropdown" with
//            options: [[shown, value], …]; "number" with value, min, max, precision; "checkbox".
//            required: a message; left empty, the program stops before it starts, with that error.
//            A textbox grows with its text and wraps it past maxWidth (default TEXTBOX_MAX_W;
//            Infinity: never); with fitBelow, it's at least wide enough that its row is as wide as
//            the rows of controls below it.
//
// Types are shapes: a Transcript is a trapezoid, a Message a square, and a Boolean a triangle on the
// left (see render.js).
//   run      (inputs, params, outside) => output, or a promise of it. `outside` is what comes from
//            outside the program: outside.askUser() is a promise of what the user types,
//            outside.signal aborts when the program is started over, and outside.preview(value)
//            shows a value that's still being made (a message as it streams in).
//   canStart a piece that can be the program's START (there's exactly one in each program)
//
// Types are Blockly connection checks: an output only plugs into a slot of the same type.
import { emptyTranscript, addMessage, PERSONAS } from "./transcript.js";
import { findFirst } from "./text.js";
import { MODELS, chat, chatMessages } from "./openrouter.js";

const B = window.Blockly;

// (the pieces that add messages have the colors of those messages in the transcript view: see bot.css)
export const COLORS = {
  control: "#d9a02b",   // new transcript, repeat
  system: "#fbe68a",    // add system prompt: light, so its label is dark (dark: true)
  user: "#1f7aec",      // add user input
  llm: "#8a63d2",       // add LLM completion
  message: "#d4e9fb",   // taking a message out of a transcript (last message): very light blue, so its label is dark
  text: "#4fa84f",      // tests on text (contains)
  logic: "#dcdcdc",     // Boolean operators (not, and, or): light grey, with dark labels (dark: true)
  outline: "#8c8c8c",   // every piece's outline, so that connected pieces don't blend together
};

export const PIECES = {
  new_transcript: {
    label: "new transcript", shape: "oval", color: COLORS.control,
    inputs: [], output: { type: "Transcript" }, params: [],
    canStart: true,
    run: () => emptyTranscript(),
  },
  add_system_prompt: {
    label: "add system prompt", shape: "rect", color: COLORS.system, dark: true,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" },
    params: [{ name: "TEXT", kind: "textbox" }],
    run: ([transcript], { TEXT }) => addMessage(transcript, "system", TEXT),
  },
  add_user_input: {
    label: "add user input", shape: "rect", color: COLORS.user,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" }, params: [],
    run: async ([transcript], params, outside) => addMessage(transcript, "user", await outside.askUser()),
  },
  // f applied again and again: x, f(x), f(f(x)), … until the condition in its "until" notch is true
  // (after a time around), and then that transcript is its output. With no condition, forever.
  repeat: {
    label: "repeat", shape: "c", color: COLORS.control,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" }, params: [],
    body: { name: "BODY", type: "Transcript" },
    stop: { name: "UNTIL", type: "Boolean", label: "until" },
    control: "repeat",
  },
  // the same transcript, and (on the far right) its last message from a persona (or any)
  last_message: {
    label: "last message", shape: "rect", color: COLORS.message, dark: true,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" },
    params: [{ name: "PERSONA", kind: "dropdown", inline: true, options: [["any", "any"], ...PERSONAS.map((p) => [p, p])] }],
    secondary: { name: "MSG", type: "Message", of: (t, { PERSONA }) => [...t].reverse().find((m) => PERSONA === "any" || m.persona === PERSONA) || null },
    run: ([transcript]) => transcript,
  },
  // whether a message contains the text (no message: false)
  contains: {
    label: "contains", shape: "rect", color: COLORS.text,
    inputs: [{ name: "MSG", type: "Message", fromAbove: true }], output: { type: "Boolean", side: "left" },
    params: [
      { name: "TEXT", kind: "textbox", inline: true, fitBelow: true, required: "contains what?" },
      { name: "WORD", kind: "checkbox", suffix: "whole word" },
      { name: "CASE", kind: "checkbox", suffix: "case-sensitive" },
    ],
    run: ([message], { TEXT, WORD, CASE }) => !!message && !!findFirst({ str: TEXT, word: WORD === "TRUE", cs: CASE === "TRUE" }, message.text),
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
    label: "add LLM completion", shape: "rect", color: COLORS.llm,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" },
    params: [
      { name: "MODEL", kind: "dropdown", options: MODELS.map((m) => [m.replace(/^[^/]*\//, ""), m]) },
      { name: "TEMP", kind: "number", label: "temperature", value: 0.7, min: 0, max: 2, precision: 0.1 },
    ],
    // One whole message (the model's next turn); the view shows it as it streams in.
    // So that a loop can't use up the class's credits: after MAX_UNANSWERED completions with no user
    // message since, there's no call (no cost), just an empty assistant message, as if the model had
    // lost interest. (A canned conversation of up to that many completions still works.)
    run: async ([transcript], { MODEL, TEMP }, outside) => {
      if (completionsSinceUser(transcript) >= MAX_UNANSWERED) return addMessage(transcript, "assistant", "");
      const text = await chat({
        messages: chatMessages(transcript), model: MODEL, temperature: TEMP, signal: outside.signal,
        onText: (t) => outside.preview(addMessage(transcript, "assistant", t)),
      });
      return addMessage(transcript, "assistant", text);
    },
  },
};

// LLM completions (assistant messages) since the last user message
const MAX_UNANSWERED = 10;
function completionsSinceUser(transcript) {
  let n = 0;
  for (let i = transcript.length - 1; i >= 0 && transcript[i].persona !== "user"; i--) if (transcript[i].persona === "assistant") n++;
  return n;
}

// The widgets for constant parameters.
let TextBox = null;   // (made in definePieces, once the multiline field is loaded)
let CheckBox = null;
const CHECKBOX = 18;  // a checkbox's size: big enough for an easy-to-see ×
const WIDGETS = {
  textbox: (p) => {
    const f = new TextBox("");
    f.maxDisplayLength = Infinity;   // the piece grows to show all of it
    f.maxWidth = p.maxWidth || TEXTBOX_MAX_W;
    f.fitBelow = !!p.fitBelow;
    return f;
  },
  dropdown: (p) => new B.FieldDropdown(p.options),
  number: (p) => new B.FieldNumber(p.value, p.min, p.max, p.precision),
  checkbox: (p) => new CheckBox(p.value ? "TRUE" : "FALSE", undefined, { checkCharacter: "\u00d7" }),
};
const TEXTBOX_MIN_W = 140;   // so that an empty one is still a box to click in
const TEXTBOX_MAX_W = 320;   // wider than this, its text wraps (at spaces, or anywhere in a long word)

// Dragging won't connect a piece below a C whose "until" is empty (it would never get anything).
// Only drags are checked, so loading and undo connect whatever was connected.
export class DragChecker extends B.ConnectionChecker {
  doDragChecks(a, b, distance) {
    if (!super.doDragChecks(a, b, distance)) return false;
    const out = a.type === B.ConnectionType.OUTPUT_VALUE ? a : b.type === B.ConnectionType.OUTPUT_VALUE ? b : null;
    const block = out && out.getSourceBlock();
    return !(block && block.piece && block.piece.stop && !block.getInputTargetBlock(block.piece.stop.name));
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
  // a checkbox with a bigger box and its × centered in it (the box's color is in bot.css)
  CheckBox = class extends B.FieldCheckbox {
    updateSize_() {
      super.updateSize_();
      this.size_.width = this.size_.height = CHECKBOX;
      if (this.borderRect_) { this.borderRect_.setAttribute("width", CHECKBOX); this.borderRect_.setAttribute("height", CHECKBOX); }
      if (this.textElement_) {
        this.textElement_.setAttribute("x", CHECKBOX / 2);
        this.textElement_.setAttribute("y", CHECKBOX / 2 + 1);
        this.textElement_.setAttribute("text-anchor", "middle");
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
      const max = this.maxWidth - 2 * c.FIELD_BORDER_RECT_X_PADDING;
      return text.split("\n").flatMap((line) => wrap(line, max, (t) => measure.measureText(t).width))
        .map((l) => l.replace(/\s/g, B.Field.NBSP)).join("\n");
    }
    // how wide this has to be for its row to be as wide as the rows of controls below it
    widthBelow() {
      const block = this.getSourceBlock(), rows = block ? block.inputList : [];
      const i = rows.findIndex((inp) => inp.fieldRow.includes(this));
      if (i < 0) return 0;
      const rowWidth = (fields) => fields.reduce((s, f) => s + f.getSize().width, 0) + Math.max(0, fields.length - 1) * 6;
      let w = 0;
      for (const inp of rows.slice(i + 1)) if (!inp.connection) w = Math.max(w, rowWidth(inp.fieldRow.filter((f) => f.isVisible())));
      const others = rows[i].fieldRow.filter((f) => f !== this && f.isVisible());
      return w - rowWidth(others) - (others.length ? 6 : 0);
    }
    updateSize_() {
      super.updateSize_();
      this.setWidth_(Math.min(this.maxWidth, Math.max(this.fitBelow ? 0 : TEXTBOX_MIN_W, this.size_.width)));
    }
    // (measured each time the piece is laid out: the controls below may be measured after this)
    getSize() {
      const size = super.getSize();
      if (this.fitBelow) this.setWidth_(Math.max(size.width, this.widthBelow()));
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
        for (const inp of piece.inputs) if (!inp.fromAbove) this.appendValueInput(inp.name).setCheck(inp.type);
        let row = this.appendDummyInput("LABEL").appendField(piece.label);   // (an inline first param goes right of the label)
        if (piece.body) { this.appendValueInput(piece.body.name).setCheck(piece.body.type); row = null; }
        for (const p of piece.params) {
          if (!p.inline || !row) row = this.appendDummyInput("P_" + p.name);
          if (p.label) row.appendField(p.label);
          row.appendField(WIDGETS[p.kind](p), p.name);
          if (p.suffix) row.appendField(p.suffix);
        }
        if (piece.stop) this.appendValueInput(piece.stop.name).setCheck(piece.stop.type);
        if (piece.output) this.setOutput(true, piece.output.type);
        this.setStyle(type);
      },
      // A C with an empty "until" repeats forever, so nothing goes below it: dragging a piece there
      // won't connect (DragChecker), and what was there comes off when the condition is taken out,
      // moving clearly away with everything attached to it, as part of the same change (so one undo
      // puts it all back; undo and redo themselves are left alone).
      onchange(e) {
        if (!piece.stop || this.isInFlyout || !e || e.isUiEvent || !e.recordUndo) return;
        const below = this.outputConnection && this.outputConnection.targetBlock();
        if (!below || this.getInputTargetBlock(piece.stop.name)) return;
        const old = B.Events.getGroup();
        if (e.group) B.Events.setGroup(e.group);
        try {
          const lower = below.getRootBlock();
          this.outputConnection.disconnect();
          lower.moveBy(30, 60);
        } finally { B.Events.setGroup(old); }
      },
      // the START piece (see canStart)
      setStart(on) {
        this.isStart_ = !!(on && piece.canStart);
        if (this.rendered) this.queueRender();
      },
      saveExtraState() { return this.isStart_ ? { start: true } : null; },
      loadExtraState(state) { this.setStart(state && state.start); },
      // START can't be deleted, nor can a piece that START feeds (deleting it would take START along)
      isDeletable() {
        return B.BlockSvg.prototype.isDeletable.call(this) && !this.isStart_ && !this.getDescendants(false).some((b) => b.isStart_);
      },
    };
  }
}

// The values of a piece's parameters.
export const paramsOf = (block) => Object.fromEntries(block.piece.params.map((p) => [p.name, block.getFieldValue(p.name)]));

// The toolbox's tabs, and the pieces in each, in order.
export const CATEGORIES = {
  AI: ["new_transcript", "add_system_prompt", "add_user_input", "add_llm_completion"],
  Tools: [],
  Util: ["repeat", "last_message", "contains", "not", "and", "or"],
};
export const toolbox = (category) => ({ kind: "flyoutToolbox", contents: CATEGORIES[category].map((type) => ({ kind: "block", type })) });

export const theme = () => B.Theme.defineTheme("dataflow", {
  base: B.Themes.Classic,
  blockStyles: Object.fromEntries(Object.entries(PIECES).map(([type, p]) => [type, { colourPrimary: p.color, colourSecondary: p.color, colourTertiary: COLORS.outline }])),
  componentStyles: {
    workspaceBackgroundColour: "#fff", toolboxBackgroundColour: "#fff", toolboxForegroundColour: "#333",
    flyoutBackgroundColour: "#fff", flyoutOpacity: 1,
  },
  fontStyle: { family: '"Helvetica Neue", Helvetica, Arial, sans-serif', size: 11 },
});

// a new program: just START
export const newProgram = () => ({ blocks: { languageVersion: 0, blocks: [
  { type: "new_transcript", x: 40, y: 40, extraState: { start: true } },
] } });
