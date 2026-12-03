// Tools a bot can call: plain functions from strings to strings.

// "Thursday, December 3, 2026 at 11:58:02 AM CST"
export function timeNow() {
  return new Date().toLocaleString("en-US", {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
    hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short",
  });
}

// Arithmetic: numbers (1,000 and 1e6 are fine), + - * / % ^ (or × ÷ **), parentheses, unary minus,
// pi, e, and sqrt abs round floor ceil exp ln log sin cos tan of a parenthesized argument.
// Returns "RESULT: ..." or "ERROR: ...".
const FUNCS = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  exp: Math.exp, ln: Math.log, log: Math.log10, sin: Math.sin, cos: Math.cos, tan: Math.tan,
};
const CONSTS = { pi: Math.PI, e: Math.E };

export function calculate(expr) {
  let s = String(expr).trim().replace(/=\s*$/, "").replace(/\*\*/g, "^").replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
  s = s.replace(/(\d),(?=\d{3}(\D|$))/g, "$1");   // thousands separators
  if (!s) return "ERROR: empty expression";
  let i = 0;
  const fail = (msg) => { throw new Error(msg); };
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const peek = () => { ws(); return s[i]; };
  function expr_() {
    let v = term();
    for (let c; (c = peek()) === "+" || c === "-";) { i++; v = c === "+" ? v + term() : v - term(); }
    return v;
  }
  function term() {
    let v = unary();
    for (let c; (c = peek()) === "*" || c === "/" || c === "%";) {
      i++;
      const r = unary();
      if (c === "*") v *= r;
      else if (r === 0) fail("division by zero");
      else v = c === "/" ? v / r : v % r;
    }
    return v;
  }
  function unary() {
    const c = peek();
    if (c === "-") { i++; return -unary(); }
    if (c === "+") { i++; return unary(); }
    return power();
  }
  function power() {
    const b = primary();
    if (peek() === "^") { i++; return Math.pow(b, unary()); }
    return b;
  }
  function primary() {
    const c = peek();
    if (c === undefined) fail("the expression ends too soon");
    if (c === "(") {
      i++;
      const v = expr_();
      if (peek() !== ")") fail(`expected ")" at position ${i + 1}`);
      i++;
      return v;
    }
    const num = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(s.slice(i));
    if (num) { i += num[0].length; return parseFloat(num[0]); }
    const word = /^[A-Za-z]+/.exec(s.slice(i));
    if (word) {
      const w = word[0].toLowerCase();
      i += word[0].length;
      if (w in CONSTS) return CONSTS[w];
      if (w in FUNCS) {
        if (peek() !== "(") fail(`expected "(" after ${w}`);
        return FUNCS[w](primary());
      }
      fail(`unknown name "${word[0]}"`);
    }
    fail(`unexpected "${c}" at position ${i + 1}`);
  }
  try {
    const v = expr_();
    if (i < s.length) fail(`unexpected "${s[i]}" at position ${i + 1}`);
    if (!isFinite(v)) fail("the result is not a finite number");
    return "RESULT: " + formatNumber(v);
  } catch (e) {
    return "ERROR: " + e.message;
  }
}

function formatNumber(v) {
  if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
  const t = Number(v.toPrecision(15));
  return Math.abs(t) >= 1e15 || (Math.abs(t) < 1e-6 && t !== 0) ? t.toExponential() : String(t);
}
