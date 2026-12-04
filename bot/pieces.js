// The pieces of the language: this registry is the only place where a piece is defined.
//
// The language is purely functional. A piece is a function: its inputs arrive in slots on its top
// (from the pieces above it), its output leaves through the plug on its bottom (to the piece below),
// and its constant parameters are widgets in its body. The renderer (render.js) draws pieces from
// these definitions, the machine (machine.js) runs them, and nothing else knows what they do.
//
//   label    the piece's name, drawn in its body
//   shape    "rect", "oval" (no inputs), or "c" (with a body)
//   color    its fill
//   inputs   [{ name, type, label? }]: the slots on top, left to right. A label is only for when
//            there's more than one (a lone input's meaning is obvious).
//   output   { type, label? }: the plug on the bottom (none: the piece is where a program ends)
//   body     { name, type }: a function from type to type, given as a chain of pieces in the
//            piece's C-shaped mouth (the C's top feeds the chain's first slot; its last piece plugs
//            into the C's bottom). Such a piece is control: the machine runs it (machine.js), not run.
//   stop     { label }: a C's notch for a stop condition, on the right of its bottom bar
//   params   [{ name, kind, label?, ... }]: constants set in the body, top to bottom, left-aligned; a
//            label goes before its widget. Kinds (see WIDGETS): "textbox"; "dropdown" with
//            options: [[shown, value], …]; "number" with value, min, max, precision.
//   run      (inputs, params, outside) => output, or a promise of it. `outside` is what comes from
//            outside the program: outside.askUser() is a promise of what the user types,
//            outside.signal aborts when the program is started over, and outside.preview(value)
//            shows a value that's still being made (a message as it streams in).
//   canStart a piece that can be the program's START (there's exactly one in each program)
//
// Types are Blockly connection checks: an output only plugs into a slot of the same type.
import { emptyTranscript, addMessage } from "./transcript.js";
import { MODELS, chat, chatMessages } from "./openrouter.js";

const B = window.Blockly;

export const COLORS = {
  control: "#d9a02b",
  system: "#607d8b",
  llm: "#8a63d2",
};

export const PIECES = {
  new_transcript: {
    label: "new transcript", shape: "oval", color: COLORS.control,
    inputs: [], output: { type: "Transcript" }, params: [],
    canStart: true,
    run: () => emptyTranscript(),
  },
  add_system_prompt: {
    label: "add system prompt", shape: "rect", color: COLORS.system,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" },
    params: [{ name: "TEXT", kind: "textbox" }],
    run: ([transcript], { TEXT }) => addMessage(transcript, "system", TEXT),
  },
  add_user_input: {
    label: "add user input", shape: "rect", color: COLORS.system,
    inputs: [{ name: "IN", type: "Transcript" }], output: { type: "Transcript" }, params: [],
    run: async ([transcript], params, outside) => addMessage(transcript, "user", await outside.askUser()),
  },
  // f applied again and again: x, f(x), f(f(x)), … forever (until pause). (A stop condition, later,
  // will plug into the notch on the right of its bottom, and then it will have an output.)
  repeat: {
    label: "repeat", shape: "c", color: COLORS.control,
    inputs: [{ name: "IN", type: "Transcript" }], output: null, params: [],
    body: { name: "BODY", type: "Transcript" },
    stop: { label: "until" },   // the stop condition's notch (nothing plugs into it yet)
    control: "repeat",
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
const WIDGETS = {
  textbox: () => {
    const f = new TextBox("");
    f.maxDisplayLength = Infinity;   // the piece grows to show all of it
    return f;
  },
  dropdown: (p) => new B.FieldDropdown(p.options),
  number: (p) => new B.FieldNumber(p.value, p.min, p.max, p.precision),
};
const TEXTBOX_MIN_W = 140;   // so that an empty one is still a box to click in

// Blockly block types, made from PIECES.
export function definePieces() {
  if (B.Blocks.new_transcript) return;
  BlocklyMultiline.registerFieldMultilineInput();
  B.FieldMultilineInput = BlocklyMultiline.FieldMultilineInput;
  B.FieldMultilineInput.showHint = false;      // no "⏎ newline / ⇧⏎ commit" bar
  B.FieldMultilineInput.enterCommits = false;  // Enter makes a new line
  TextBox = class extends B.FieldMultilineInput {
    updateSize_() {
      super.updateSize_();
      if (this.size_.width < TEXTBOX_MIN_W) {
        this.size_.width = TEXTBOX_MIN_W;
        if (this.borderRect_) this.borderRect_.setAttribute("width", String(TEXTBOX_MIN_W));
      }
    }
  };

  for (const [type, piece] of Object.entries(PIECES)) {
    B.Blocks[type] = {
      piece,
      isStart_: false,
      init() {
        for (const inp of piece.inputs) this.appendValueInput(inp.name).setCheck(inp.type);
        this.appendDummyInput("LABEL").appendField(piece.label);
        if (piece.body) this.appendValueInput(piece.body.name).setCheck(piece.body.type);
        for (const p of piece.params) {
          const row = this.appendDummyInput("P_" + p.name);
          if (p.label) row.appendField(p.label);
          row.appendField(WIDGETS[p.kind](p), p.name);
        }
        if (piece.output) this.setOutput(true, piece.output.type);
        this.setStyle(type);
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

export const toolbox = () => ({ kind: "flyoutToolbox", contents: Object.keys(PIECES).map((type) => ({ kind: "block", type })) });

export const theme = () => B.Theme.defineTheme("dataflow", {
  base: B.Themes.Classic,
  blockStyles: Object.fromEntries(Object.entries(PIECES).map(([type, p]) => [type, { colourPrimary: p.color, colourSecondary: p.color, colourTertiary: p.color }])),
  componentStyles: {
    workspaceBackgroundColour: "#fff", toolboxBackgroundColour: "#fff", toolboxForegroundColour: "#333",
    flyoutBackgroundColour: "#f0f0f0", flyoutOpacity: 1,
  },
  fontStyle: { family: '"Helvetica Neue", Helvetica, Arial, sans-serif', size: 11 },
});

// a new program: just START
export const newProgram = () => ({ blocks: { languageVersion: 0, blocks: [
  { type: "new_transcript", x: 40, y: 40, extraState: { start: true } },
] } });
