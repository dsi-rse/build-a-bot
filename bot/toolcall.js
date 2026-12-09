// Tool calls, as an LLM writes them: a whole message that is one call, in brackets, with Python-style
// keyword arguments:
//
//     [name_of_tool(argument1='something', argument2=123)]
//
// An argument's value is a string ('…' or "…", with backslash escapes), a number, True, False, or
// None. The answer goes back to the LLM as a message (role "ipython"): "RESULT: " and the tool's value
// as JSON, or "ERROR: " and what went wrong.

// toolCall(text) → { none: true } (not a tool call: the trimmed text isn't in brackets),
//                  { bad: true } (in brackets, but not a well-formed call), or { name, args }
export function toolCall(text) {
  const s = String(text).trim();
  if (!(s.startsWith("[") && s.endsWith("]"))) return { none: true };
  try {
    return parseCall(s.slice(1, -1));
  } catch (e) {
    if (e instanceof Malformed) return { bad: true };
    throw e;
  }
}

// (a tool's value is JSON, unless it's raw(text): text with lines of its own, e.g. quotes from a book,
// which goes on the lines after "RESULT:" as it is, not as one long escaped string)
class Raw { constructor(text) { this.text = String(text); } }
export const raw = (text) => new Raw(text);
export const formatResult = (value) => (value instanceof Raw ? "RESULT:\n" + value.text : "RESULT: " + JSON.stringify(value));
export const formatError = (message) => "ERROR: " + message;
export const BAD_CALL = formatError("incorrectly formatted tool call");
export const UNKNOWN_TOOL = formatError("tool not recognized");

class Malformed extends Error {}

function parseCall(s) {
  let i = 0;
  const bad = () => { throw new Malformed(); };
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const ident = () => {
    ws();
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
    if (!m) bad();
    i += m[0].length;
    return m[0];
  };
  const expect = (c) => { ws(); if (s[i] !== c) bad(); i++; };
  function value() {
    ws();
    const q = s[i];
    if (q === "'" || q === '"') {
      let out = "";
      for (i++; ; i++) {
        if (i >= s.length) bad();
        const c = s[i];
        if (c === q) { i++; return out; }
        if (c !== "\\") { out += c; continue; }
        const e = s[++i];
        if (e === undefined) bad();
        const simple = { n: "\n", t: "\t", r: "\r", "\\": "\\", "'": "'", '"': '"', "0": "\0" };
        if (e in simple) out += simple[e];
        else if (e === "u" && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 1, i + 5))) { out += String.fromCharCode(parseInt(s.slice(i + 1, i + 5), 16)); i += 4; }
        else out += "\\" + e;   // (as Python does with an unknown escape)
      }
    }
    const num = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(s.slice(i));
    if (num) { i += num[0].length; return Number(num[0]); }
    const word = /^[A-Za-z_]\w*/.exec(s.slice(i));
    const consts = { True: true, False: false, None: null };
    if (word && word[0] in consts) { i += word[0].length; return consts[word[0]]; }
    bad();
  }
  const name = ident();
  expect("(");
  const args = {};
  ws();
  if (s[i] === ")") i++;
  else {
    for (;;) {
      const key = ident();
      expect("=");
      if (Object.hasOwn(args, key)) bad();   // the same argument twice
      args[key] = value();
      ws();
      if (s[i] === ",") { i++; ws(); if (s[i] === ")") { i++; break; } continue; }   // (a trailing comma is fine)
      if (s[i] === ")") { i++; break; }
      bad();
    }
  }
  ws();
  if (i < s.length) bad();
  return { name, args };
}

// What a message that might be a tool call gets back: null if it isn't one (the conversation goes on
// without a tool), or the text of the tool's result message: RESULT, or ERROR (a malformed call, a tool
// that isn't in `tools`, or the tool's own error). tools: { name: { run(args) } } (tools.js).
// (The same as "append tool result" with its hook in a condition: machine.js. Used by the Day 3 chat page.)
export async function runToolCall(text, tools) {
  const call = toolCall(text);
  if (call.none) return null;
  if (call.bad) return BAD_CALL;
  const tool = Object.hasOwn(tools, call.name) ? tools[call.name] : null;
  if (!tool) return UNKNOWN_TOOL;
  try { return formatResult(await tool.run(call.args)); } catch (e) { return formatError(e.message); }
}
