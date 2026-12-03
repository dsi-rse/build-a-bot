// The blocks of the language, and the toolbox (palette) that offers them.
//
// One string, the transcript, flows down a stack: each stack block takes it in and passes a new one
// on, and loops carry it from one pass to the next. Reporters (round) compute strings, matches
// (square) describe text to look for, and conditions (hexagonal) are true or false. `input` is the
// transcript as it arrives at the stack block it's part of.
import { templateVars } from "./text.js";
import { MODELS } from "./openrouter.js";

const B = window.Blockly;
const ROUND = 2, SQUARE = 3;

export const STYLES = {
  control: "#d9a02b",
  text: "#4fa84f",
  match: "#3e9bb8",
  llm: "#8a63d2",
  user: "#4c84d9",
  tools: "#11a383",
};

export const theme = () => B.Theme.defineTheme("bot", {
  base: B.Themes.Zelos,
  blockStyles: Object.fromEntries([
    ...Object.entries(STYLES).map(([k, c]) => [k, { colourPrimary: c }]),
    ["hat", { colourPrimary: STYLES.control, hat: "cap" }],
  ]),
  categoryStyles: Object.fromEntries(Object.entries(STYLES).map(([k, c]) => [k, { colour: c }])),
  componentStyles: {
    workspaceBackgroundColour: "#fff", toolboxBackgroundColour: "#fff", toolboxForegroundColour: "#333",
    flyoutBackgroundColour: "#f0f0f0", flyoutOpacity: 1, scrollbarColour: "#ccc", scrollbarOpacity: 0.6,
  },
  fontStyle: { family: '"Helvetica Neue", Helvetica, Arial, sans-serif', size: 11 },
  startHats: true,
});

const stmt = { previousStatement: null, nextStatement: null };
const str = (name) => ({ type: "input_value", name, check: "String" });
const match = (name) => ({ type: "input_value", name, check: "Match" });
const cond = (name) => ({ type: "input_value", name, check: "Boolean" });
const ROW = { type: "input_end_row" };   // the rest of the block goes on the next row

const DEFS = [
  // ---------------------------------------------------------------- control
  { type: "bot_start", message0: "start with %1", args0: [str("TEXT")], nextStatement: null, style: "hat" },
  { type: "bot_forever", message0: "forever", message1: "%1", args1: [{ type: "input_statement", name: "DO" }],
    previousStatement: null, style: "control" },
  { type: "bot_repeat_until", message0: "repeat until %1", args0: [cond("COND")],
    message1: "%1", args1: [{ type: "input_statement", name: "DO" }], ...stmt, style: "control" },
  { type: "bot_if1", message0: "if %1", args0: [cond("COND")], message1: "%1", args1: [{ type: "input_statement", name: "DO" }],
    ...stmt, style: "control" },
  { type: "bot_if", message0: "if %1", args0: [cond("COND")], message1: "%1", args1: [{ type: "input_statement", name: "DO" }],
    message2: "else", message3: "%1", args3: [{ type: "input_statement", name: "ELSE" }], ...stmt, style: "control" },
  { type: "bot_stop", message0: "stop", previousStatement: null, style: "control" },

  // ---------------------------------------------------------------- text
  { type: "bot_append", message0: "append %1", args0: [str("TEXT")], ...stmt, style: "text" },
  { type: "bot_replace", message0: "replace with %1", args0: [str("TEXT")], ...stmt, style: "text" },
  { type: "bot_input", message0: "input", output: "String", outputShape: ROUND, style: "text" },
  { type: "bot_text", message0: "%1", args0: [{ type: "field_multilinetext", name: "TEXT", text: "", spellcheck: false }],
    output: "String", outputShape: ROUND, style: "text" },
  { type: "bot_join", message0: "join %1 %2", args0: [str("A"), str("B")], inputsInline: true,
    output: "String", outputShape: ROUND, style: "text" },
  // (two rows, like "complete", so that the toolbox can be narrower: ROW ends the first)
  { type: "bot_part", message0: "text %1 %2", args0: [
      { type: "field_dropdown", name: "WHICH", options: [["after last", "after last"], ["before last", "before last"], ["after first", "after first"], ["before first", "before first"]] },
      ROW],
    message1: "%1 in %2", args1: [match("MATCH"), str("TEXT")], inputsInline: true, output: "String", outputShape: ROUND, style: "text" },
  { type: "bot_trim", message0: "trim %1", args0: [str("TEXT")], inputsInline: true, output: "String", outputShape: ROUND, style: "text" },

  // ---------------------------------------------------------------- matching
  { type: "bot_match", message0: "%1 word %2 Aa %3", tooltip: "word: only as a whole word · Aa: upper/lower case must match", args0: [
      { type: "field_input", name: "STR", text: "", spellcheck: false },
      { type: "field_checkbox", name: "WORD", checked: false },
      { type: "field_checkbox", name: "CASE", checked: false }],
    output: "Match", outputShape: SQUARE, style: "match" },
  { type: "bot_match_or", message0: "%1 %2", args0: [match("A"), ROW], message1: "or %1", args1: [match("B")], inputsInline: true,
    output: "Match", outputShape: SQUARE, style: "match" },
  { type: "bot_test", message0: "%1 %2 %3", args0: [str("TEXT"),
      { type: "field_dropdown", name: "HOW", options: [["ends with", "ends with"], ["contains", "contains"], ["starts with", "starts with"]] },
      ROW],
    message1: "%1", args1: [match("MATCH")], inputsInline: true, output: "Boolean", style: "match" },
  { type: "bot_not", message0: "not %1", args0: [cond("COND")], inputsInline: true, output: "Boolean", style: "match" },

  // ---------------------------------------------------------------- LLM
  { type: "bot_complete", message0: "complete %1", args0: [str("TEXT")],
    message1: "model %1", args1: [{ type: "field_dropdown", name: "MODEL", options: MODELS.map((m) => [m.replace(/^[^/]*\//, ""), m]) }],
    message2: "temperature %1", args2: [{ type: "field_number", name: "TEMP", value: 0.7, min: 0, max: 2, precision: 0.1 }],
    message3: "stop at %1", args3: [match("STOP")],
    output: "String", outputShape: ROUND, style: "llm" },

  // ---------------------------------------------------------------- user
  { type: "bot_ask", message0: "ask user %1", args0: [str("TEXT")], inputsInline: true, output: "String", outputShape: ROUND, style: "user" },

  // ---------------------------------------------------------------- tools
  { type: "bot_time", message0: "time", output: "String", outputShape: ROUND, style: "tools" },
  { type: "bot_calc", message0: "calculate %1", args0: [str("TEXT")], inputsInline: true, output: "String", outputShape: ROUND, style: "tools" },
];

// template [ ...{name}... ] with one input per {name}, made as the template is edited
const TEMPLATE = {
  init() {
    this.vars = [];
    this.appendDummyInput("T").appendField("template").appendField(
      new B.FieldMultilineInput("", (v) => { this.setVars(templateVars(v)); return v; }, { spellcheck: false }), "TEMPLATE");
    this.setOutput(true, "String");
    this.setOutputShape(ROUND);
    this.setStyle("text");
    this.setInputsInline(false);
  },
  saveExtraState() { return { vars: this.vars.slice() }; },
  loadExtraState(s) { this.setVars(s.vars || []); },
  setVars(vars) {
    if (vars.length === this.vars.length && vars.every((v, i) => v === this.vars[i])) return;
    const old = this.vars, kids = {};
    for (const v of old) { const c = this.getInput("V_" + v).connection.targetBlock(); if (c) kids[v] = c; }
    // a renamed {name} (same position, new name) keeps what was plugged into it
    vars.forEach((v, i) => { if (!(v in kids) && old[i] && !vars.includes(old[i]) && kids[old[i]]) kids[v] = kids[old[i]]; });
    for (const v of old) this.removeInput("V_" + v);
    for (const v of vars) {
      const inp = this.appendValueInput("V_" + v).setCheck("String").setAlign(B.inputs.Align.RIGHT).appendField(v + " =");
      inp.connection.setShadowState({ type: "bot_text", fields: { TEXT: "" } });
      if (kids[v] && !kids[v].isDisposed() && !kids[v].outputConnection.isConnected()) inp.connection.connect(kids[v].outputConnection);
    }
    this.vars = vars.slice();
  },
};

export function defineBlocks() {
  if (B.Blocks.bot_start) return;
  BlocklyMultiline.registerFieldMultilineInput();
  B.FieldMultilineInput = BlocklyMultiline.FieldMultilineInput;
  // spaces at the start or end of a line matter in a transcript, so show them (as faint dots)
  const P = B.FieldMultilineInput.prototype, display = P.getDisplayText_;
  P.getDisplayText_ = function () {
    const t = display.call(this);
    return this.getText() ? t.replace(/^\u00a0+|\u00a0+$/gm, (m) => "\u00b7".repeat(m.length)) : t;
  };
  B.common.defineBlocksWithJsonArray(DEFS);
  B.Blocks.bot_template = TEMPLATE;
}

// ------------------------------------------------------------------------------------------ toolbox
const sh = (type, fields) => ({ shadow: { type, fields } });
const T = (text = "") => sh("bot_text", { TEXT: text });
const M = (str = "") => sh("bot_match", { STR: str, WORD: false, CASE: false });
const blk = (type, inputs, fields) => ({ kind: "block", type, ...(inputs && { inputs }), ...(fields && { fields }) });

// The toolbox has three tabs. Each is a flyout of blocks, with gaps between kinds of blocks.
const GAP = { kind: "sep", gap: "36" };
export const TOOL_TABS = { Control: "control", Text: "text", AI: "llm" };   // tab name → its color (STYLES)
export function toolboxes() {
  const fly = (...contents) => ({ kind: "flyoutToolbox", contents });
  return {
    Control: fly(
      blk("bot_start", { TEXT: T() }),
      blk("bot_forever"),
      blk("bot_repeat_until"),
      blk("bot_if1"),
      blk("bot_if"),
      blk("bot_stop"),
    ),
    Text: fly(
      blk("bot_append", { TEXT: T() }),
      blk("bot_replace", { TEXT: T() }),
      blk("bot_input"),
      blk("bot_text"),
      blk("bot_template", null, { TEMPLATE: "" }),
      blk("bot_join", { A: T(), B: T() }),
      blk("bot_part", { MATCH: M(), TEXT: { block: { type: "bot_input" } } }),
      blk("bot_trim", { TEXT: T() }),
      GAP,
      blk("bot_match"),
      blk("bot_match_or", { A: M(), B: M() }),
      blk("bot_test", { TEXT: { block: { type: "bot_input" } }, MATCH: M() }),
      blk("bot_not"),
    ),
    AI: fly(
      blk("bot_complete", { TEXT: { block: { type: "bot_input" } }, STOP: M("User:") }),
      GAP,
      blk("bot_ask", { TEXT: T() }),
      GAP,
      blk("bot_time"),
      blk("bot_calc", { TEXT: T() }),
    ),
  };
}

// a new program: just the hat block
export const EMPTY_PROGRAM = { blocks: { languageVersion: 0, blocks: [
  { type: "bot_start", x: 40, y: 40, inputs: { TEXT: T() } },
] } };
