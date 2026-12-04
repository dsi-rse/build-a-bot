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
export function renderTranscript(el, transcript) {
  el.textContent = "";
  for (const m of transcript || []) {
    const d = document.createElement("div");
    d.className = "msg " + m.persona;
    d.textContent = m.text;
    el.appendChild(d);
  }
  el.scrollTop = el.scrollHeight;
}
