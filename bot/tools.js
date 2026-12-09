// The tools a bot can call (see toolcall.js for how an LLM calls them). Each one's run(args) takes
// the call's keyword arguments and returns a value (which goes back to the LLM as JSON, or as it is if
// it's raw(text)) or a promise of one, or throws an Error whose message says what's wrong, as
// helpfully as it can: the LLM reads it and can try again.
import { raw } from "./toolcall.js";
import { gutenberg, regexSpans } from "../common/gutenberg.js";

export const TOOLS = {
  // the current time, in UTC (ISO 8601): it takes no arguments, and anything given is ignored
  time: {
    signature: "time()",
    run: () => new Date().toISOString(),
  },
  // arithmetic on numbers: + - * / ** % and parentheses (as in Python)
  calculator: {
    signature: "calculator(expression)",
    run: (args) => {
      for (const k of Object.keys(args)) if (k !== "expression") throw new Error(`unexpected argument '${k}': the only argument is 'expression'`);
      if (!("expression" in args)) throw new Error("missing argument 'expression'");
      if (typeof args.expression !== "string") throw new Error("'expression' must be a string, like expression='1 + 2'");
      return calculate(args.expression);
    },
  },
  // how many times a regex matches in a string: count(string='strawberry', regex='r') → 3. The regex is
  // matched as gutenberg's is (regexSpans in common/gutenberg.js: a JavaScript regex, case-sensitive,
  // empty matches skipped, in a worker with a time limit)
  count: {
    signature: "count(string, regex)",
    run: async (args) => {
      for (const k of Object.keys(args)) if (k !== "string" && k !== "regex") throw new Error(`unexpected argument '${k}': the arguments are 'string' and 'regex'`);
      for (const k of ["string", "regex"]) {
        if (!(k in args)) throw new Error(`missing argument '${k}'`);
        if (typeof args[k] !== "string") throw new Error(`'${k}' must be a string, like ${k}='${k === "string" ? "strawberry" : "r"}'`);
      }
      if (!args.regex) throw new Error("'regex' is empty");
      try { new RegExp(args.regex, "gu"); } catch (e) { throw new Error("invalid regex: " + e.message); }
      return (await regexSpans(args.string, args.regex)).length / 2;
    },
  },
  // verbatim passages from Project Gutenberg books that match a regex (common/gutenberg.js, which
  // also has GUTENBERG_PROMPT, the rules to put in a system prompt)
  gutenberg: {
    signature: "gutenberg(author, title, regex, N)",
    run: async (args) => raw(await gutenberg(args)),
  },
};

// The value of an arithmetic expression: numbers, + - * / ** % (with Python's meanings: / always
// divides exactly, % has the sign of the divisor, ** is right-associative and binds tighter than a
// minus on its left), parentheses, and + or - in front of a number. A syntax error ends with
// "after '<the part of the expression that was fine>'".
export function calculate(text) {
  const s = String(text);
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const after = (at) => {
    const ok = s.slice(0, at).trim();
    return ok ? ` after '${ok}'` : " at the beginning";
  };
  const fail = (msg) => { throw new Error(msg); };
  const peek = () => { ws(); return s[i]; };
  const isPow = () => peek() === "*" && s[i + 1] === "*";
  function expr() {
    let v = term();
    for (let c; (c = peek()) === "+" || c === "-";) { i++; v = c === "+" ? v + term() : v - term(); }
    return v;
  }
  function term() {
    let v = factor();
    for (let c; ((c = peek()) === "*" && !isPow()) || c === "/" || c === "%";) {
      i++;
      const r = factor();
      if (c === "*") v *= r;
      else if (r === 0) fail("division by zero");
      else v = c === "/" ? v / r : v - r * Math.floor(v / r);
    }
    return v;
  }
  function factor() {
    const c = peek();
    if (c === "-") { i++; return -factor(); }
    if (c === "+") { i++; return factor(); }
    const b = atom();
    if (isPow()) {
      i += 2;
      const e = factor();
      if (b === 0 && e < 0) fail("division by zero");   // (0 ** -1)
      const v = Math.pow(b, e);
      if (Number.isNaN(v)) fail("a negative number to a fractional power isn't a real number");
      return v;
    }
    return b;
  }
  function atom() {
    const c = peek();
    if (c === undefined) fail(s.trim() ? "the expression ends too soon" + after(i) : "empty expression");
    if (c === "(") {
      i++;
      const v = expr();
      if (peek() !== ")") fail((i < s.length ? `unexpected '${s[i]}'` : "missing ')'") + after(i));
      i++;
      return v;
    }
    const num = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(s.slice(i));
    if (num) { i += num[0].length; return Number(num[0]); }
    fail(`unexpected '${c}'` + after(i));
  }
  const v = expr();
  if (peek() !== undefined) fail(`unexpected '${s[i]}'` + after(i));
  if (!Number.isFinite(v)) fail("the result is too large");
  return v;
}
