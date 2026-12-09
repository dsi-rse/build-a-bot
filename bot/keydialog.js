// The OpenRouter key dialog of the block pages and the Day 3 chat page (Day 1's is in
// common/completion.js, on its stage): a masked text field, not a password field, so that browsers
// don't offer to save the key. It asks when there's no stored key, and again when the stored one stops
// working (onKeyLost: e.g. Jim replaced the class key). Styles: transcript.css.
import { savedKey, checkKey, onKeyLost } from "./openrouter.js";

// behind: the element made inert while the dialog is shown; lost(): called when the key stops working
// (before asking again), e.g. to pause a running program
export function installKeyDialog({ behind, lost } = {}) {
  let shade = document.getElementById("shade");
  if (!shade) {
    shade = document.createElement("div");
    shade.id = "shade";
    shade.innerHTML = `<div id="dialog"><div class="title">OpenRouter key</div>
      <input id="keyinput" type="text" class="secret" placeholder="OpenRouter key" spellcheck="false" autocomplete="off"
             autocapitalize="off" data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other">
      <div class="note" id="keynote"></div></div>`;
    document.body.appendChild(shade);
  }
  const input = document.getElementById("keyinput"), note = document.getElementById("keynote");
  function ask(why) {
    shade.classList.add("on");
    if (behind) behind.inert = true;
    note.textContent = why || "";
    setTimeout(() => input.focus(), 0);
  }
  async function tryKey() {
    input.disabled = true;
    note.textContent = "checking…";
    const r = await checkKey(input.value);
    input.disabled = false;
    if (r.ok) { input.value = ""; shade.classList.remove("on"); if (behind) behind.inert = false; }
    else { note.textContent = r.why; input.focus(); input.select(); }
  }
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") tryKey(); });
  input.addEventListener("paste", () => setTimeout(tryKey, 0));
  onKeyLost((why) => { if (lost) lost(); ask(why); });
  if (!savedKey()) ask();
  else checkKey(savedKey());   // if it no longer works, onKeyLost asks for the new one
  return { ask };
}
