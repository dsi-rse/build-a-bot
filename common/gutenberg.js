// Verbatim text from Project Gutenberg books, for a tool that an LLM calls:
//
//     gutenberg({ author, title, regex, N }) → a promise of the result text
//
// It finds the books whose author and title match (in the catalog), searches each one's text for the
// regular expression, and returns each match with the sentences around it, verbatim:
//
//     Carroll, Lewis, 1832-1898; Alice's Adventures in Wonderland; lines 52-55 of 3763:
//     ```
//     …the book's own text, line breaks and all…
//     ```
//
// The data is Jim's snapshot of Gutenberg on Cloudflare R2 (made for CORS: Gutenberg's own servers
// and mirrors send no CORS headers). Both the catalog and the books are immutable, so each is
// downloaded once and kept in memory. The catalog is a Parquet file, read with hyparquet; only three
// of its columns are downloaded, with HTTP Range requests. The books are stored Brotli-compressed with
// "Content-Encoding: br", so the browser decompresses them itself.
//
// The search is a JavaScript regular expression (case-insensitive) on a normalized copy of the book's
// text (see prepare), so that the rules are easy to explain to an LLM (GUTENBERG_PROMPT), and it runs
// in a Web Worker with a time limit, so that a regex that takes forever can't freeze the page.
//
// No Blockly here: Day 1 and the bot pages share it. Errors are thrown with messages for the LLM to
// read (they say what to change).
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects } from "../lib/hyparquet/index.js";

const BASE = "https://pub-a835f667d17f4b6691fafec7e9ede33d.r2.dev/gutenberg/snapshot-2026-11-08";
export const CATALOG_URL = BASE + "/pg_catalog.parquet";
export const bookUrl = (id) => `${BASE}/data-brotli/${id}/pg${id}.txt.br`;

const MAX_BOOKS = 10;        // books searched in one call (a vague title can match hundreds)
const MAX_MATCHES = 10;      // passages returned in one call
const MAX_SENTENCES = 15, DEFAULT_SENTENCES = 3;
const REGEX_MS = 3000;       // a regex search that takes longer than this is stopped
const PARALLEL = 4;          // books downloaded at once
const MAX_SPANS = 100000;    // matches found in one book, at most (more than enough to say how many)

// ---------------------------------------------------------------- the tool

// The README of the tool, for a system prompt.
export const GUTENBERG_PROMPT = `You can search the full text of public-domain books from Project Gutenberg. To search, write a message that is only a tool call like this one, with nothing before or after it, and then stop:

[gutenberg(author='Jane Austen', title='Pride and Prejudice', regex='universally acknowledged', N=3)]

- author and title choose the books: every word you give has to be in the author's name and in the title (case and punctuation don't matter). Every edition that matches is searched (10 at most).
- regex is a JavaScript regular expression, and it's case-insensitive. In the text it searches, a line break inside a paragraph is a single space, paragraphs are separated by \\n\\n, all quotes are straight (' and "), and underscores (italics) are left out.
- N is how many sentences you get for each match: the sentence with the match and the ones around it (3: one before and one after).
- The answer comes back as a RESULT: for each match, a line "authors; title; lines first-last of total:" and then the book's exact text between \`\`\` fences. Quote it exactly. If there are no matches, search again with fewer words or other words that the book would use. If it's an ERROR, change the call and try again.
- A message with a tool call has nothing else in it. Never write a RESULT yourself.`;

// The Day 3 chat page's system prompt: from Jim's (2026-12-09), shortened and without the ``` fences
// around the example call (qwen copied them into its own calls, which then weren't calls). Tested on
// three questions and "Hello!", 8 runs each: llama-3.3-70b 23/24, qwen-2.5-72b 21/24, gemma-3-27b
// 16/24 (Jim's: 23, 8, 7). See notes/README.md, "The gutenberg tool".
export const DAY3_GUTENBERG_PROMPT = `If asked about a book, search its text by replying with only a function call in square brackets, like this:

[gutenberg(author='Jane Austen', title='Pride and Prejudice', regex='universally acknowledged', N=3)]

\`regex\` is case-insensitive, and \`N\` is the number of sentences in each match. If nothing matches or there are too many matches, reply with only another call. Once you have found the passage, answer the user with exact quotes from it. If not asked about a book, respond normally.`;

const ARGS = ["author", "title", "regex", "N"];

export async function gutenberg(args) {
  args = args || {};
  for (const k of Object.keys(args)) if (!ARGS.includes(k)) throw new Error(`unexpected argument '${k}': the arguments are ${ARGS.join(", ")}`);
  for (const k of ["author", "title", "regex"]) {
    if (!(k in args)) throw new Error(`missing argument '${k}'`);
    if (typeof args[k] !== "string") throw new Error(`'${k}' must be a string, like ${k}='…'`);
  }
  const n = args.N ?? DEFAULT_SENTENCES;
  if (!Number.isInteger(n) || n < 1 || n > MAX_SENTENCES) throw new Error(`'N' (a number of sentences) must be a whole number from 1 to ${MAX_SENTENCES}`);
  if (!args.regex) throw new Error("'regex' is empty");
  if (!words(args.author).length && !words(args.title).length) throw new Error("give an author or a title (or both)");
  try { new RegExp(args.regex, "gimu"); } catch (e) { throw new Error("invalid regex: " + e.message); }

  const all = await findBooks(args.author, args.title);
  const chosen = all.slice(0, MAX_BOOKS);
  const texts = await mapLimit(chosen, PARALLEL, (row) => loadBook(row.id));
  const books = chosen.map((row, i) => ({ row, book: texts[i] })).filter((b) => b.book);
  if (!books.length) throw new Error(`the catalog lists ${describe(chosen)}, but there's no text for ${chosen.length > 1 ? "them" : "it"} (an audio book?)`);

  const passages = [];
  for (const { row, book } of books) {
    for (const w of await searchBook(book, args.regex, n)) passages.push({ row, book, ...w });
  }
  const head = (row) => `${row.authors.join(" & ")}; ${row.title}`;
  let out;
  if (!passages.length) out = books.map(({ row }) => `no matches for /${args.regex}/ in ${head(row)}`).join("\n");
  else {
    out = passages.slice(0, MAX_MATCHES).map((p) => `${head(p.row)}; lines ${p.first}-${p.last} of ${p.book.total}:\n\`\`\`\n${p.text}\n\`\`\``).join("\n\n");
    if (passages.length > MAX_MATCHES) out += `\n\n(${passages.length - MAX_MATCHES} more matches not shown; use a more specific regex)`;
  }
  if (all.length > MAX_BOOKS) out += `\n\n(searched the first ${MAX_BOOKS} of ${all.length} matching books; give more of the title or the author to search the others)`;
  return out;
}
const describe = (rows) => rows.map((r) => `"${r.title}" (#${r.id})`).join(", ");

// ---------------------------------------------------------------- the catalog

// a name or a title as words: lowercase, without accents, without "'s", apostrophes or punctuation
export function words(s) {
  return String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['’]s\b/g, "").replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

let catalog = null;   // a promise of the rows: { id, title, authors, titleWords, authorWords }
export function loadCatalog() {
  if (!catalog) {
    catalog = (async () => {
      const file = await asyncBufferFromUrl({ url: CATALOG_URL });
      // (the footer is ~4 KB; hyparquet would fetch the last 512 KB by default)
      const metadata = await parquetMetadataAsync(file, { initialFetchSize: 16384 });
      const rows = await parquetReadObjects({ file, metadata, columns: ["Text#", "Title", "Authors"] });
      return rows.map((r) => {
        const title = String(r.Title ?? "").replace(/\s+/g, " ").trim(), authors = (r.Authors || []).filter(Boolean);
        return { id: r["Text#"], title, authors, titleWords: words(title), authorWords: authors.map(words) };
      });
    })();
    catalog.catch(() => { catalog = null; });   // (so that the next call tries again)
  }
  return catalog;
}

// The books whose title has every word of `title` and one of whose authors has every word of
// `author`: exact titles first, then shorter titles, then by number. None: an error that helps.
export async function findBooks(author, title) {
  const rows = await loadCatalog();
  const aw = words(author), tw = words(title), exact = tw.join(" ");
  const has = (have, want) => want.every((w) => have.includes(w));
  const byAuthor = rows.filter((r) => (aw.length ? r.authorWords.some((a) => has(a, aw)) : true));
  if (!byAuthor.length) throw new Error(`no author matching '${author}' in the catalog`);
  const found = byAuthor.filter((r) => has(r.titleWords, tw));
  if (!found.length) {
    const some = byAuthor.slice(0, MAX_BOOKS).map((r) => `"${r.title}"`).join(", ");
    throw new Error(`no book titled '${title}' by an author matching '${author}'; titles by that author include: ${some}${byAuthor.length > MAX_BOOKS ? ", …" : ""}`);
  }
  const key = (r) => [r.titleWords.join(" ") === exact ? 0 : 1, r.titleWords.length, r.id];
  return found.sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
}

// ---------------------------------------------------------------- the books

const books = new Map();   // Text# → a promise of the prepared book (null: there's no text)
export function loadBook(id) {
  if (!books.has(id)) {
    const p = (async () => {
      const res = await fetch(bookUrl(id));
      if (res.status === 404 || res.status === 403) return null;
      if (!res.ok) throw new Error(`couldn't download book #${id} (HTTP ${res.status}); try again`);
      return prepare(await res.text());
    })();
    books.set(id, p);
    p.catch(() => books.delete(id));   // (an error isn't kept: the next call tries again)
  }
  return books.get(id);
}

// A book ready to search:
//   text       the file, with "\n" line breaks
//   lineStarts where each line starts in text; total: the number of lines
//   norm       the searched part (between the "*** START OF" and "*** END OF" lines, or all of it)
//              normalized: in a paragraph, line breaks and runs of spaces are one space; paragraphs
//              (separated by blank lines) are joined by "\n\n"; curly quotes are straight; "_" is
//              left out
//   map        where each character of norm came from in text
//   starts     where each sentence starts in norm: after [.!?] (and closing quotes or brackets) and
//              a space, or after a paragraph break
export function prepare(raw) {
  const text = String(raw).replace(/\r\n?/g, "\n");
  const lineStarts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) if (i + 1 < text.length) lineStarts.push(i + 1);
  const total = lineStarts.length;
  const lineEnd = (k) => (k + 1 < total ? lineStarts[k + 1] - 1 : text.length - (text.endsWith("\n") ? 1 : 0));
  let first = 0, last = total;   // (lines [first, last) are searched)
  for (let k = 0; k < total; k++) {
    const line = text.slice(lineStarts[k], lineEnd(k));
    if (first === 0 && /^\*\*\* ?START OF/.test(line)) first = k + 1;
    else if (/^\*\*\* ?END OF/.test(line)) { last = k; break; }
  }
  const QUOTES = { "“": '"', "”": '"', "‘": "'", "’": "'" };
  const out = [], map = [];
  let inPara = false, gap = false;   // (a blank line since the last text)
  for (let k = first; k < last; k++) {
    const a = lineStarts[k], b = lineEnd(k);
    if (!text.slice(a, b).trim()) { if (inPara) gap = true; continue; }
    if (gap) { out.push("\n", "\n"); map.push(a - 1, a - 1); gap = false; }
    else if (inPara && out[out.length - 1] !== " ") { out.push(" "); map.push(a - 1); }
    inPara = true;
    for (let i = a; i < b; i++) {
      let c = text[i];
      if (c === "_") continue;
      if (/\s/.test(c)) {
        const prev = out[out.length - 1];
        if (prev === " " || prev === "\n" || prev === undefined) continue;
        c = " ";
      } else c = QUOTES[c] || c;
      out.push(c); map.push(i);
    }
  }
  while (out.length && /\s/.test(out[out.length - 1])) { out.pop(); map.pop(); }   // (no trailing space)
  const norm = out.join("");
  const starts = [0];
  for (const m of norm.matchAll(/[.!?]+["')\]]* |\n\n/g)) if (m.index + m[0].length < norm.length) starts.push(m.index + m[0].length);
  return { text, lineStarts, total, norm, map: Int32Array.from(map), starts };
}

// ---------------------------------------------------------------- searching

// The passages of a book that match: [{ first, last, text }] (1-indexed lines, and the verbatim text),
// each the sentences with a match and n - 1 around it (as many before as after, or one more after);
// passages that overlap or touch are one passage.
export async function searchBook(book, regex, n) {
  const spans = await regexSpans(book.norm, regex);
  const { starts, norm, map, text, lineStarts } = book;
  const before = Math.floor((n - 1) / 2), after = n - 1 - before;
  const sentenceAt = (pos) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1; } return lo; };
  const windows = [];
  for (let k = 0; k < spans.length; k += 2) {
    const w0 = Math.max(0, sentenceAt(spans[k]) - before), w1 = Math.min(starts.length - 1, sentenceAt(spans[k + 1] - 1) + after);
    const prev = windows[windows.length - 1];
    if (prev && w0 <= prev[1] + 1) prev[1] = Math.max(prev[1], w1);
    else windows.push([w0, w1]);
  }
  const lineAt = (pos) => { let lo = 0, hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1; } return lo; };
  return windows.map(([w0, w1]) => {
    let end = w1 + 1 < starts.length ? starts[w1 + 1] : norm.length;
    while (end > starts[w0] && /\s/.test(norm[end - 1])) end--;
    const o0 = map[starts[w0]], o1 = map[end - 1] + 1;
    return { first: lineAt(o0) + 1, last: lineAt(o1 - 1) + 1, text: text.slice(o0, o1) };
  });
}

// Where a regex matches in a text: [start, end, start, end, …] (empty matches are skipped). In a
// Web Worker with a time limit if there are workers (browsers), otherwise right here (Node, tests).
const WORKER_URL = new URL("./gutenberg-worker.js", import.meta.url);
let worker = null, queue = Promise.resolve();
export function regexSpans(text, source) {
  if (typeof Worker === "undefined") return Promise.resolve(findSpans(text, source));
  const run = () => new Promise((resolve, reject) => {
    if (!worker) worker = new Worker(WORKER_URL, { type: "module" });
    const w = worker;
    const done = () => { clearTimeout(timer); w.onmessage = w.onerror = null; };
    const kill = () => { w.terminate(); if (worker === w) worker = null; };
    const timer = setTimeout(() => { done(); kill(); reject(new Error("the regex took too long; make it simpler")); }, REGEX_MS);
    w.onmessage = ({ data }) => { done(); if (data.ok) resolve(data.spans); else reject(new Error("invalid regex: " + data.error)); };
    w.onerror = (e) => { done(); kill(); reject(new Error("the search failed: " + (e.message || "the worker stopped"))); };
    w.postMessage({ text, source });
  });
  const p = queue.then(run, run);   // (one search at a time: the worker has one job)
  queue = p.catch(() => {});
  return p;
}

export function findSpans(text, source) {
  const re = new RegExp(source, "gimu"), out = [];   // (case-insensitive, Jim; ^ and $ at paragraph edges too: 2026-12-09)
  for (let m; out.length < 2 * MAX_SPANS && (m = re.exec(text));) {
    if (!m[0].length) { re.lastIndex += text.codePointAt(re.lastIndex) > 0xffff ? 2 : 1; continue; }
    out.push(m.index, m.index + m[0].length);
  }
  return Int32Array.from(out);
}

// f on each item, at most `limit` at a time; the results in order
async function mapLimit(items, limit, f) {
  const results = new Array(items.length);
  let next = 0;
  const lane = async () => { while (next < items.length) { const i = next++; results[i] = await f(items[i]); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}
