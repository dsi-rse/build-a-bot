// String matching and templates: the pure-text pieces of the language.

// A match is { str, word, cs } (or { any: [match, ...] } for "or"). In str, \n and \t stand for a
// line break and a tab (the match field is one line).
export const unescape = (s) => s.replace(/\\(n|t|\\)/g, (_, c) => (c === "n" ? "\n" : c === "t" ? "\t" : "\\"));

const WORD = /[\p{L}\p{N}_]/u;
function regexOf(m) {
  const s = unescape(m.str);
  let src = s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // whole word: no letter or digit just outside the match, on a side where the match itself
  // begins/ends with one ("User:" as a whole word can't be inside "SuperUser:")
  if (m.word && s) {
    if (WORD.test(s[0])) src = "(?<![\\p{L}\\p{N}_])" + src;
    if (WORD.test(s[s.length - 1])) src += "(?![\\p{L}\\p{N}_])";
  }
  return new RegExp(src, "gu" + (m.cs ? "" : "i"));
}

// all occurrences of a match in text: [{ index, end }], in order
export function findAll(m, text) {
  if (!m) return [];
  if (m.any) return m.any.flatMap((x) => findAll(x, text)).sort((a, b) => a.index - b.index || b.end - a.end);
  if (!unescape(m.str)) return [];
  const out = [];
  const re = regexOf(m);
  for (let r; (r = re.exec(text));) {
    out.push({ index: r.index, end: r.index + r[0].length });
    if (r[0].length === 0) re.lastIndex++;
  }
  return out;
}
export const findFirst = (m, text) => findAll(m, text)[0] || null;
export function findLast(m, text) {
  const all = findAll(m, text);
  // of the matches that start last, the longest
  return all.length ? all.reduce((a, b) => (b.index > a.index || (b.index === a.index && b.end > a.end) ? b : a)) : null;
}

// "before first", "after first", "before last", "after last". Not found: "before" gives the whole
// text and "after" gives nothing.
export function part(text, which, m) {
  const f = which.endsWith("last") ? findLast(m, text) : findFirst(m, text);
  if (which.startsWith("before")) return f ? text.slice(0, f.index) : text;
  return f ? text.slice(f.end) : "";
}

export function test(text, how, m) {
  if (how === "contains") return !!findFirst(m, text);
  const all = findAll(m, text);
  if (how === "starts with") return all.some((f) => f.index === 0);
  if (how === "ends with") return all.some((f) => f.end === text.length);
  throw new Error("unknown test " + how);
}

// Templates: {name} is filled in; {{ and }} are literal { and }. Anything else is literal too.
// parseTemplate("a {x} {{b}} {y}") -> ["a ", {v: "x"}, " {b} ", {v: "y"}]
export function parseTemplate(t) {
  const out = [];
  let lit = "";
  for (let i = 0; i < t.length;) {
    if (t.startsWith("{{", i)) { lit += "{"; i += 2; continue; }
    if (t.startsWith("}}", i)) { lit += "}"; i += 2; continue; }
    const m = /^\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/.exec(t.slice(i));
    if (m) { if (lit) out.push(lit); lit = ""; out.push({ v: m[1] }); i += m[0].length; continue; }
    lit += t[i++];
  }
  if (lit) out.push(lit);
  return out;
}
export const templateVars = (t) => [...new Set(parseTemplate(t).filter((p) => typeof p !== "string").map((p) => p.v))];
export const fillTemplate = (t, values) => parseTemplate(t).map((p) => (typeof p === "string" ? p : values[p.v] ?? "")).join("");
