// The transcript data type, and its view in the bottom-left panel.
//
// A transcript is a list of messages; a message is a role and a string. Both are frozen: pieces
// never change a transcript, they return a new one. The roles are the chat API's (Llama's): "ipython"
// is the role of a tool's result (Llama is trained to read tool results under that header).

export const ROLES = ["system", "user", "assistant", "ipython"];

export const emptyTranscript = () => Object.freeze([]);

// (more: notes for the view, not for the LLM: { cut: true } if it was cut off at the length limit,
// { streaming: true } while it's still coming in, { stopped: true } if the program was stopped while it was, or { stopped: why })
export function addMessage(transcript, role, text, more) {
  if (!ROLES.includes(role)) throw new Error("unknown role: " + role);
  return Object.freeze([...transcript, Object.freeze({ role, text: String(text), ...more })]);
}

export const isTranscript = (v) => Array.isArray(v) && v.every((m) => m && ROLES.includes(m.role));

// An SMS-style feed: "user" on the right, "assistant" and "ipython" (tool results) on the left
// (speech balloons), and "system" in a centered box. The view only watches the program: it shows
// whichever transcript was returned most recently.
//
// Transcripts share their messages (adding one copies the list, not the messages), so only the
// messages after what the new transcript has in common with the shown one are redrawn: a transcript
// that grows without end (a repeat) stays cheap to show. If the reader has scrolled up, the view
// stays there; otherwise it follows the end.
//
// The view can start with a "beginning of execution" line (markLine(el, …, "begin")), which stays
// until clearTranscript(); an "end of execution" line after the messages goes at the next render.
export function renderTranscript(el, transcript) {
  const t = transcript || [], shown = el.dfShown || [];
  const following = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  const head = el.firstChild && el.firstChild.classList.contains("begin") ? 1 : 0;
  let keep = 0;
  while (keep < t.length && keep < shown.length && t[keep] === shown[keep]) keep++;
  while (el.childNodes.length > head + keep) el.lastChild.remove();
  for (let i = keep; i < t.length; i++) {
    const m = t[i], d = document.createElement("div");
    d.className = "msg " + m.role;
    d.textContent = m.text;
    if (m.streaming) d.appendChild(Object.assign(document.createElement("span"), { className: "dots" }));   // (animated: bot.css)
    const note = m.cut ? "✂ cut off here: the reply reached the length limit" : m.stopped ? "■ stopped here: " + (typeof m.stopped === "string" ? m.stopped : "the program was changed") : "";
    if (note) { const n = document.createElement("div"); n.className = "cut"; n.textContent = note; d.appendChild(n); }
    d.appendChild(copyButton(m.text));
    el.appendChild(d);
  }
  el.dfShown = t;
  if (following || !keep) el.scrollTop = el.scrollHeight;
}

export function clearTranscript(el) {
  el.textContent = "";
  el.dfShown = [];
}

// A line across the view, its text centered on a rule: "beginning of execution" (kind "begin", at the
// top, when a run starts) or "end of execution" (kind "end", after the messages, when it finishes).
// They aren't messages: no model sees them.
export function markLine(el, text, kind) {
  const following = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  const d = document.createElement("div");
  d.className = "mark " + kind;
  d.textContent = text;
  if (kind === "begin") el.prepend(d); else el.appendChild(d);
  if (following) el.scrollTop = el.scrollHeight;
}

// a button on a message's bottom edge (shown while the pointer is over the message) that copies its text
function copyButton(text) {
  const b = document.createElement("button");
  b.className = "copy";
  b.textContent = "copy";
  b.title = "copy this message";
  b.addEventListener("click", async (e) => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(text); b.textContent = "copied"; }
    catch (err) { b.textContent = "can't copy"; }
    setTimeout(() => { b.textContent = "copy"; }, 1200);
  });
  return b;
}

// the send button's icon (Jim's paper plane): the block pages' input box and the Day 3 chat page's
export const SEND_ICON = '<svg viewBox="0 0 111.02 111.48"><path transform="translate(-38.425,-84.136)" stroke-width="10" stroke-linejoin="round" ' +
  'd="M 52.567223,151.75928 43.425096,190.61331 144.44559,139.87452 43.425096,89.135727 l 9.142127,38.854033 91.878367,11.88476 z"/></svg>';
