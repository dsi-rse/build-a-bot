// The Day 3 chat page: an ordinary chatbot (a transcript you scroll, an input box at the bottom), with
// a model, a temperature, and "Use Project Gutenberg". With it checked, the system prompt (shown first,
// and editable) is the transcript's first message, and the bot works exactly like one built of blocks:
//
//     START → append system prompt → repeat { append user input →
//         repeat { append LLM completion → append tool result [gutenberg] } until (its hook) }
//
// a reply that's a tool call gets the tool's result as an "ipython" message, and the LLM goes again;
// a reply that isn't one is the answer. Unchecked, there's no system prompt and no tool: just
// user and assistant messages. Changing it starts a new conversation. The tool's messages are never
// hidden.
import { addMessage, renderTranscript, clearTranscript, markLine, SEND_ICON } from "./transcript.js";
import { MODELS, chat, chatMessages } from "./openrouter.js";
import { TOOLS } from "./tools.js";
import { toolCall, runToolCall } from "./toolcall.js";
import { installKeyDialog } from "./keydialog.js";

const MAX_ROUNDS = 8;   // tool calls in one turn, at most (then the turn stops: see the note it leaves)
const STOP_ICON = '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

// opts: { settingsKey, prompt (the default system prompt) }
export function startChat(opts) {
  const KEY = opts.settingsKey;
  const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
  const cfg = { model: MODELS.includes(saved.model) ? saved.model : MODELS[0], temperature: saved.temperature ?? 0.7, prompt: saved.prompt ?? opts.prompt };
  const save = () => localStorage.setItem(KEY, JSON.stringify(cfg));
  const $ = (id) => document.getElementById(id);

  document.body.insertAdjacentHTML("afterbegin", `
<main class="chat">
  <header id="chathead">
    <button id="newchat" title="forget the conversation and start a new one">restart</button>
    <label>model <select id="model"></select></label>
    <label>temperature <input id="temp" type="number" min="0" max="2" step="0.1"></label>
    <label class="gut"><input type="checkbox" id="usegut"> Project Gutenberg tool</label>
  </header>
  <div id="chatscroll">
    <div id="column">
      <div id="sysbox" class="msg system">
        <div class="syshead"><span>system prompt</span><button id="resetprompt" title="put back the prompt this page started with">reset</button></div>
        <textarea id="sysprompt" spellcheck="false"></textarea>
      </div>
      <div id="feed"></div>
    </div>
  </div>
  <div id="compose">
    <textarea id="reply"></textarea>
    <button id="send" title="send (Enter)"></button>
  </div>
</main>`);
  const main = document.querySelector("main"), feed = $("feed"), scroll = $("chatscroll"), reply = $("reply"), sendBtn = $("send");
  const useGut = $("usegut"), model = $("model"), temp = $("temp"), sysbox = $("sysbox"), sysprompt = $("sysprompt");
  installKeyDialog({ behind: main, lost: () => stop() });

  // ---------------------------------------------------------------- settings
  for (const m of MODELS) model.add(new Option(m.replace(/^[^/]*\//, ""), m, false, m === cfg.model));
  model.addEventListener("change", () => { cfg.model = model.value; save(); });
  temp.value = cfg.temperature;
  temp.addEventListener("change", () => {
    const v = Math.min(2, Math.max(0, parseFloat(temp.value)));
    cfg.temperature = Number.isFinite(v) ? v : 0.7;
    temp.value = cfg.temperature;
    save();
  });
  // the system prompt: grows with its text; saved as it's edited
  const fitPrompt = () => { sysprompt.style.height = "auto"; sysprompt.style.height = sysprompt.scrollHeight + 2 + "px"; };
  sysprompt.value = cfg.prompt;
  sysprompt.addEventListener("input", () => { cfg.prompt = sysprompt.value; save(); fitPrompt(); });
  $("resetprompt").addEventListener("click", () => { sysprompt.value = cfg.prompt = opts.prompt; save(); fitPrompt(); });
  const gutOn = () => useGut.checked;
  // (without the tool, there's no system prompt at all: it isn't shown)
  const showGut = () => { sysbox.style.display = gutOn() ? "" : "none"; if (gutOn()) fitPrompt(); };
  useGut.addEventListener("change", () => { newConversation(); showGut(); });
  showGut();
  new ResizeObserver(fitPrompt).observe(sysbox);

  // ---------------------------------------------------------------- the conversation
  // msgs: the transcript without the system prompt (that's the box above it), so the view shows msgs
  let msgs = Object.freeze([]), running = null;   // running: an AbortController while a turn is under way
  const following = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60;
  function show(t) {
    const f = following();
    renderTranscript(feed, t);
    if (f) scroll.scrollTop = scroll.scrollHeight;
  }
  function newConversation() {
    stop();
    msgs = Object.freeze([]);
    clearTranscript(feed);
    reply.focus();
  }
  $("newchat").addEventListener("click", newConversation);
  function note(text) { const f = following(); markLine(feed, text, "end"); if (f) scroll.scrollTop = scroll.scrollHeight; }

  // One turn: the user's message, then the LLM's replies (and, with Project Gutenberg, the tool's
  // results), until a reply isn't a tool call.
  async function turn(text) {
    const ctl = new AbortController(), signal = ctl.signal;
    running = ctl;
    setRunning(true);
    const gut = gutOn(), system = gut ? [{ role: "system", text: sysprompt.value }] : [];
    msgs = addMessage(msgs, "user", text);
    show(msgs);
    try {
      for (let round = 0; ; round++) {
        if (round > MAX_ROUNDS) { note(`stopped after ${MAX_ROUNDS} tool calls in a row`); break; }
        let cut = false, sofar = "";
        show(addMessage(msgs, "assistant", "", { streaming: true }));
        let answer;
        try {
          answer = await chat({
            messages: chatMessages([...system, ...msgs]), model: cfg.model, temperature: cfg.temperature, signal,
            onText: (t) => { sofar = t; if (!signal.aborted) show(addMessage(msgs, "assistant", t, { streaming: true })); },
            onFinish: (r) => { cut = r === "length"; },
          });
        } catch (e) {
          if (signal.aborted) { if (sofar) msgs = addMessage(msgs, "assistant", sofar, { stopped: "you stopped it" }); show(msgs); return; }
          throw e;
        }
        msgs = addMessage(msgs, "assistant", answer, cut ? { cut: true } : undefined);
        show(msgs);
        if (!gut || toolCall(answer).none) break;   // (not a tool call: that was the answer)
        // (the tool's message, while it works: an empty green box with the moving dots)
        show(addMessage(msgs, "ipython", "", { streaming: true }));
        const result = await runToolCall(answer, { gutenberg: TOOLS.gutenberg });
        if (signal.aborted) { show(msgs); return; }
        msgs = addMessage(msgs, "ipython", result);
        show(msgs);
      }
    } catch (e) {
      show(msgs);
      if (!e.keyLost) note("error: " + e.message);
    } finally {
      if (running === ctl) { running = null; setRunning(false); }
    }
  }
  function stop() { if (running) { running.abort(); running = null; setRunning(false); } }

  // ---------------------------------------------------------------- the input box
  // Enter sends, Shift+Enter makes a new line. As in the block pages, the box has a blue ring when
  // it's the user's turn and is grey (and can't be typed in) while the chatbot's turn is under way;
  // then the send button stops it (so does Esc). The box grows with its text, up to a third of the
  // window, and then scrolls.
  function setRunning(on) {
    sendBtn.innerHTML = on ? STOP_ICON : SEND_ICON;
    sendBtn.title = on ? "stop (Esc)" : "send (Enter)";
    sendBtn.classList.toggle("stop", on);
    reply.disabled = on;
    reply.classList.toggle("bot-current", !on);
    if (!on) reply.focus();
  }
  function fitReply() {
    const max = Math.floor(window.innerHeight / 3);
    reply.style.height = "auto";
    const want = reply.scrollHeight + 2;
    reply.style.height = Math.min(want, max) + "px";
    reply.style.overflowY = want > max ? "auto" : "hidden";
  }
  function send() {
    if (running) { stop(); return; }
    const text = reply.value;
    if (!text.trim()) return;
    reply.value = "";
    fitReply();
    turn(text);
  }
  reply.addEventListener("input", fitReply);
  reply.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!running) send(); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") stop(); });
  sendBtn.addEventListener("click", send);
  setRunning(false);
  fitReply();
  fitPrompt();
  reply.focus();
  window.chatPage = { get msgs() { return msgs; }, turn, stop, newConversation, cfg };
}
