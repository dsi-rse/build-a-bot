// OpenRouter: the class's shared key; raw text completion (complete: no chat template on our side,
// the prompt is the whole transcript and the model continues it); and message-level completion
// (chat: the next message of a conversation, with the model's own chat template).
import { findFirst, unescape } from "./text.js";

const API = "https://openrouter.ai/api/v1";
const KEY = "build-a-bot-openrouter-key";
const MAX_TOKENS = 4000;   // a safety cap on any one completion (against a model that repeats itself without end)

// The models for message-level completions: all of them take tool results as "ipython" messages
// (checked 2026-12-03: llama-4-scout refuses that role, and llama-3.2-3b and mistral-nemo made poor use
// of the results).
export const MODELS = [
  "meta-llama/llama-3.3-70b-instruct",
  "meta-llama/llama-3.1-8b-instruct",
  "qwen/qwen-2.5-72b-instruct",
  "google/gemma-3-27b-it",
];

// How to reach each model. OpenRouter's providers differ: some wrap a raw prompt in their own chat
// template, so pin ones that continue it as-is (and that read Llama's special tokens in it). Neither
// DeepInfra nor CoreWeave adds <|begin_of_text|>, so it's prepended here. (Checked 2026-12-03.)
const ROUTES = {
  "meta-llama/llama-3.3-70b-instruct": {
    provider: { order: ["deepinfra/turbo", "coreweave/fp16"], allow_fallbacks: false },
    bos: "<|begin_of_text|>", specials: true,
  },
};

// Llama 3's chat-template tokens, written as « (start of a header) » (end of a header) and ∎ (end of a
// turn). These characters are taken to mean only that: every one is replaced. The whitespace around them
// is only for looks: the model always gets the template's exact "\n\n" after a header and nothing after ∎.
export const SPECIALS = { "\u00ab": "<|start_header_id|>", "\u00bb": "<|end_header_id|>\n\n", "\u220e": "<|eot_id|>" };
// A turn that wasn't ended: ∎ before every « that has text before it and isn't right after a ∎
// (whitespace between them doesn't count), so "«user»Hi «assistant»" is sent as "«user»Hi∎ «assistant»".
// (Day 2's «user» / «assistant» buttons: the students don't type ∎ themselves.)
export const closeTurns = (t) => t.replace(/([^\s\u220e])(?=\s*\u00ab)/g, "$1\u220e");
export const toTokens = (t) => t.replace(/([\u00bb\u220e])\s*|\u00ab/g, (m, c) => SPECIALS[c || m]);
// The model's own « » ∎ (French quotation marks, say) would become tokens in the next prompt, so its
// output gets look-alikes instead.
const LOOKALIKES = { "\u00ab": "<<", "\u00bb": ">>", "\u220e": "[]" };
export const fromModel = (t) => t.replace(/[\u00ab\u00bb\u220e]/g, (c) => LOOKALIKES[c]);

export const savedKey = () => localStorage.getItem(KEY) || "";
export const forgetKey = () => localStorage.removeItem(KEY);

// If OpenRouter says the stored key is invalid (401: e.g. Jim replaced the class key), it's forgotten and
// onKeyLost's listeners are told, so the page can ask for the new one. (Running out of budget or the
// network doesn't count: the key itself is still good.)
const lostListeners = new Set();
export const onKeyLost = (f) => lostListeners.add(f);
const LOST = "this key no longer works: enter the new one";
function lose(key) {
  if (savedKey() !== key) return;
  forgetKey();
  for (const f of lostListeners) f(LOST);
}

// checks that the key is active (and has budget left); stores it only if so
export async function checkKey(key) {
  key = key.trim();
  if (!key) return { ok: false, why: "no key" };
  let res;
  try { res = await fetch(API + "/key", { headers: { Authorization: "Bearer " + key } }); }
  catch (e) { return { ok: false, why: "can't reach OpenRouter" }; }
  if (res.status === 401) lose(key);
  if (res.status === 401 || res.status === 403) return { ok: false, why: "not a working key" };
  if (!res.ok) return { ok: false, why: "OpenRouter error " + res.status };
  const d = (await res.json()).data || {};
  if (d.limit_remaining != null && d.limit_remaining <= 0) return { ok: false, why: "today's budget is used up" };
  localStorage.setItem(KEY, key);
  return { ok: true, info: d };
}

// POSTs to OpenRouter; a 401 means the stored key stopped working (see lose)
async function post(path, body, signal) {
  const key = savedKey();
  if (!key) throw new Error("no OpenRouter key");
  const res = await fetch(API + path, {
    method: "POST", signal,
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 401) {
    lose(key);
    throw Object.assign(new Error(LOST), { keyLost: true });
  }
  if (!res.ok) {
    let msg = res.status + "";
    try { const j = await res.json(); msg = (j.error && j.error.message) || msg; } catch (e) { /* not JSON */ }
    throw new Error("OpenRouter: " + msg);
  }
  return res;
}
// the JSON objects in a streamed (server-sent events) response
async function* events(res) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += dec.decode(value, { stream: true });
    let k;
    while ((k = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, k).trim();
      buf = buf.slice(k + 1);
      if (!line.startsWith("data:")) continue;   // ": OPENROUTER PROCESSING" keep-alives
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      const j = JSON.parse(data);
      if (j.error) throw new Error("OpenRouter: " + (j.error.message || JSON.stringify(j.error)));
      yield j;
    }
  }
}
const cap = (maxTokens) => Math.min(MAX_TOKENS, maxTokens || MAX_TOKENS);

// Streams a completion of `prompt`. It ends when the model stops, at maxTokens (at most MAX_TOKENS), or as soon as
// the text contains the `stop` match; then the text up to and including the match is returned.
// onText(textSoFar) is called as it grows; onFinish(reason) at the end, with "stop" (the model ended its
// turn), "length" (max tokens), or "stop-match".
export async function complete({ prompt, model, temperature, stop, signal, onText, onFinish, maxTokens }) {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  if (signal) signal.addEventListener("abort", onAbort, { once: true });
  const route = ROUTES[model] || {};
  if (route.specials) prompt = toTokens(prompt);
  if (route.bos) prompt = route.bos + prompt;
  const body = { model, prompt, temperature: +temperature, max_tokens: cap(maxTokens), stream: true };
  if (route.provider) body.provider = route.provider;
  let text = "", stopped = false, finish = null;
  try {
    const res = await post("/completions", body, ctl.signal);
    for await (const j of events(res)) {
      const c = j.choices && j.choices[0];
      if (c && c.finish_reason) finish = c.finish_reason;
      const t = c ? c.text || "" : "";
      if (!t) continue;
      text += route.specials ? fromModel(t) : t;
      const f = stopAt(stop, text);
      if (f != null) { text = text.slice(0, f); stopped = true; if (onText) onText(text); ctl.abort(); if (onFinish) onFinish("stop-match"); return text; }
      if (onText) onText(text);
    }
    if (onFinish) onFinish(finish);
    return text;
  } catch (e) {
    if (stopped) return text;
    if (signal && signal.aborted) throw new DOMException("stopped", "AbortError");
    throw e;
  } finally {
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

// Streams the model's next message in a conversation, messages = [{ role, content }], with the
// model's own chat template (applied by the provider). It ends when the model ends its turn, or at
// maxTokens (at most MAX_TOKENS). onText(textSoFar) is called as it grows; the whole text is returned.
// onFinish(reason) is called at the end: "stop" (the model ended its turn) or "length" (cut off).
export async function chat({ messages, model, temperature, signal, onText, onFinish, maxTokens }) {
  // (an empty conversation, e.g. a completion right after "new transcript": OpenRouter refuses no
  // messages at all, "Input required: specify "prompt" or "messages"", so it gets one empty system
  // message; checked 2026-12-08 on all of MODELS)
  if (!messages.length) messages = [{ role: "system", content: "" }];
  const body = { model, messages, temperature: +temperature, max_tokens: cap(maxTokens), stream: true };
  const route = ROUTES[model];
  if (route && route.provider) body.provider = route.provider;   // (where "ipython" was checked)
  let text = "", finish = null;
  const res = await post("/chat/completions", body, signal);
  for await (const j of events(res)) {
    const c = j.choices && j.choices[0];
    if (c && c.finish_reason) finish = c.finish_reason;
    const t = c && c.delta ? c.delta.content || "" : "";
    if (!t) continue;
    text += t;
    if (onText) onText(text);
  }
  if (onFinish) onFinish(finish);
  return text;
}

// A transcript as chat messages: the roles are the same. (Llama's chat template has an "ipython" header
// for tool results; the providers pass the role through to it.)
export const chatMessages = (transcript) => transcript.map((m) => ({ role: m.role, content: m.text }));

// where to cut the text: the end of the first match, unless that match touches the end of the text
// and is a whole-word match that more letters could still turn into a longer word
function stopAt(stop, text) {
  if (!stop) return null;
  const f = findFirst(stop, text);
  if (!f) return null;
  if (f.end === text.length && wordAtEnd(stop)) return null;
  return f.end;
}
const wordAtEnd = (m) => (m.any ? m.any.some(wordAtEnd) : m.word && /[\p{L}\p{N}_]$/u.test(unescape(m.str)));
