// The transcript data type, and its view in the bottom-left panel.
//
// A transcript is a list of messages; a message is a persona and a string. Both are frozen: pieces
// never change a transcript, they return a new one.

export const PERSONAS = ["system", "assistant", "user", "tool"];

export const emptyTranscript = () => Object.freeze([]);

export function addMessage(transcript, persona, text) {
  if (!PERSONAS.includes(persona)) throw new Error("unknown persona: " + persona);
  return Object.freeze([...transcript, Object.freeze({ persona, text: String(text) })]);
}

export const isTranscript = (v) => Array.isArray(v) && v.every((m) => m && PERSONAS.includes(m.persona));

// An SMS-style feed: "user" and "tool" on the right, "assistant" on the left (speech balloons), and
// "system" in a centered box. The view only watches the program: it shows whichever transcript was
// returned most recently.
//
// Transcripts share their messages (adding one copies the list, not the messages), so only the
// messages after what the new transcript has in common with the shown one are redrawn: a transcript
// that grows without end (a repeat) stays cheap to show. If the reader has scrolled up, the view
// stays there; otherwise it follows the end.
export function renderTranscript(el, transcript) {
  const t = transcript || [], shown = el.dfShown || [];
  const following = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  let keep = 0;
  while (keep < t.length && keep < shown.length && t[keep] === shown[keep]) keep++;
  while (el.childNodes.length > keep) el.lastChild.remove();
  for (let i = keep; i < t.length; i++) {
    const m = t[i], d = document.createElement("div");
    d.className = "msg " + m.persona;
    d.textContent = m.text;
    el.appendChild(d);
  }
  el.dfShown = t;
  if (following || !keep) el.scrollTop = el.scrollHeight;
}
