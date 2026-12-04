# Notes

Read this before working here. Update it when decisions change; add to `log.md` (append-only) as you go.

## What this is

Browser-only applets for Jim Pivarski's four tutorial sessions that follow the lecture in `../ai-in-5-demos` (`index.html`, `video-transcript.txt`). 50–100 students use them at once, all from the same static site.

- **Day 1** (60 min lecture, 30 min exercises): base-LLM completion (few-shot, etc.). `day1/`: the demo5 completion box from `../ai-in-5-demos/demo5-few-shot/1-complete.html`, without presets. Jim provides prompts to copy-paste in the exercise description.
- **Day 2** (30/60): plain-text playscript on an instruct LLM; build a bot from a transcript + completion loop in the block language; system prompt; swapping models mid-stream.
- **Day 3** (30/60): tools: time, calculator, web search, counting "r" in "strawberry"; hallucination with/without Project Gutenberg.
- **Day 4** (30/60): reasoning loop, multi-hop problems, length of the reasoning trace vs. correctness.
- **dev-test** (`dev-test/`): the MVP of the block language, for Jim to judge the UI and the language before the day 2–4 pages are made. Not for students.

Style: minimal, like ai-in-5-demos. Hardly any explanatory text on the pages. Jim will decide what text goes on the tutorial pages.

## Layout

```
index.html               links to the entry points
common/stage.{js,css}    1600x900 scaled stage (from ai-in-5-demos), used by day1
common/llm-host.js       base model: phases check → download → gpu → ready/error
common/model-fetch.js    preflight + robust chunked download into WebLLM's caches
common/llm-worker.js     WebLLM worker
lib/web-llm/             WebLLM 0.2.89 + Llama-3.2-3B-Instruct GPU libs (same architecture as base)
lib/blockly/             Blockly 13.5.0 + multiline field (see VERSION)
bot/                     the block language, shared by dev-test and (later) days 2–4
  pieces.js      the piece registry (the only place pieces are defined), theme, toolbox
  render.js      the "dataflow" Blockly renderer (slots on top, plug on the bottom, staircase)
  machine.js     the step-able evaluator         transcript.js  the transcript type + its view
  ui.js          page wiring                     openrouter.js  key + raw completions
  text.js        string matching (used by openrouter.js's stop matching)
  tools.js       time, calculator (not used yet; for Day 3)
serve-llm.sh             local llama.cpp fallback for day1 (no WebGPU → localhost:8080)
```

## Base model loading (day1)

- Weights: 58 shards in `tensor-cache.json` (WebLLM 0.2.89's manifest name), 1.81 GB, the largest 197 MB. WebLLM's `ArtifactCache` (`lib/web-llm/web-llm.js` ~6629) skips any URL already in Cache Storage, so `model-fetch.js` fills the **same** caches with the **same** URL keys first: `webllm/config` ← `mlc-chat-config.json`; `webllm/model` ← `tokenizer.json`, `tensor-cache.json`, every `params_shard_*.bin` (base `…/resolve/main/`). Then WebLLM only loads them onto the GPU.
- Download: 16 MB `Range` requests, 4 in flight; each finished range is saved in cache `build-a-bot/partial` (key `url?part=a-b`), so reloads and dropped connections only lose ranges in flight; whole shards are assembled into `webllm/model` and the parts deleted. Retries are unlimited with exponential backoff and jitter (≤30 s); there's a 30 s stall watchdog; it waits for `online` while offline; the first requests start after a random 0–3 s delay; Web Locks make only one tab download.
- Preflight (before downloading): secure context + Cache API, `navigator.gpu`, adapter (null on Linux → chrome://flags message), limits WebLLM needs (maxBufferSize ≥ 256 MB, maxStorageBufferBindingSize ≥ 128 MB, workgroup storage ≥ 32 KB), a compute shader read back, allocating `vram_required_MB` under an out-of-memory error scope, then `storage.persist()` and a quota check.
- If preflight fails, the page probes `localhost:8080/v1/models` once (serve-llm.sh) and uses it if it answers; `?endpoint=URL` names another OpenAI-compatible server. (On an https page, Chrome may ask the student's permission for that local-network probe; it only happens after the model has failed to load.)

## Day 1 page layout (Jim's spec, 2026-12-03)

- Wide text box; bottom row, left to right: `complete` (the same fixed-size button becomes `stop`), `temperature`, `max tokens`, the base-LLM / instruct-LLM switch (two stacked buttons), then errors in the rest of the row. No gear/settings.
- Loading the base model is a modal dialog with a progress bar; everything behind it is `inert`. The base/instruct switch sits above the dialog's shade, so it can always be used (e.g. to switch to instruct while the base model downloads, or after it fails).
- instruct-LLM = `meta-llama/llama-3.3-70b-instruct` through OpenRouter's raw `/completions`, still just text in/out (no stop match; blank max tokens → the 1000-token cap in `bot/openrouter.js`). Without a stored key, a dialog of the same style asks for it (shared with dev-test: `localStorage["build-a-bot-openrouter-key"]`).
- The base model always starts loading when the page opens, whichever mode is selected.
- **Chat tokens (instruct mode).** Llama 3's template is `<|begin_of_text|><|start_header_id|>user<|end_header_id|>\n\n…<|eot_id|><|start_header_id|>assistant<|end_header_id|>\n\n…`, all single special tokens. On the page: `«` = `<|start_header_id|>`, `»` = `<|end_header_id|>`, `∎` = `<|eot_id|>` (Jim preferred bracket-like characters to Control Pictures ␁␂␄). They are assumed to be used **only** as tokens: `bot/openrouter.js` (`SPECIALS`, `toTokens`) replaces every one of them for llama-3.3-70b, in dev-test too. `<|begin_of_text|>` is prepended silently. In the model's output, « » ∎ are replaced with `<<` `>>` `[]` (`fromModel`), so a reply can't create tokens; only the student (or Day 1's end-of-turn ∎) can. Roles are lowercase `system`, `user`, `assistant` (`ipython` for tool results), no colon. Whitespace after » or ∎ is cosmetic: `toTokens` sends exactly `\n\n` after `<|end_header_id|>` and nothing after `<|eot_id|>`, as in the template. Three buttons insert them at the caret (`execCommand("insertText")`, so undo works), laid out `« »` over `∎`, 3 px apart like the mode buttons. They appear only in instruct mode.
- **Coloring (instruct mode)** is reactive, from the characters (Jim's choice, not who wrote the text): « » ∎ and role names grey; an assistant turn (after `«assistant»` up to ∎ or the next «) blue; everything else black. A plain playscript without tokens stays black. It uses the CSS Custom Highlight API (`CSS.highlights`), so no DOM changes: caret and undo are unaffected. Instruct completions are plain text nodes (no span); leading whitespace in a reply is trimmed; when the model ends its turn (`finish_reason: "stop"`), `∎\n` is appended (plus Chrome's invisible trailing `\n`, with the caret before it, so the caret shows on the new line). Leading-whitespace trimming is instruct-only (for the base model it's often the right continuation).
- **Two text boxes**, one per mode, in the same place; each keeps its own text (switching modes shows the other). Both are plain-text `contenteditable` and colored with the Highlight API, never with spans.
- **Coloring (base mode)** is strictly by authorship: blue = what the model inserted, black = what the student typed, even right after or inside a completion. `b.gen` holds the model's `[start, end)` character ranges; every `input` event diffs the text against the previous text (common prefix/suffix, with the caret settling where the change is inside a run of equal characters) and shifts/splits the ranges; inserted text counts as typed (so an undo that restores deleted model text makes it black).
- **Key cycling:** a 401 from OpenRouter (on `GET /key` when a page opens, or on any completion) forgets the stored key and calls `onKeyLost` listeners: Day 1 shows the key dialog ("this key no longer works: enter the new one"), dev-test shows the key field. A used-up budget or a network error keeps the key.
- Chrome keeps an invisible extra `\n` at the end of the box after Enter (a single trailing newline isn't rendered). `complete()` drops it from the box and the prompt, in both modes: before, Enter Enter sent three newlines, and the completion visibly jumped a line.
- The key fields (day1 dialog, dev-test header) are `type="text"` masked with `-webkit-text-security: disc`, `autocomplete="off"`, plus password-manager ignore attributes, so browsers don't offer to save the key as a password (with the temperature as the username).
- Not done: an md5 check (records carry `md5sum`; only lengths are checked; a SHA-256 spot check matched HF exactly).

## The block language (dev-test)

**Redesigned 2026-12-03 (Jim): a purely functional dataflow language**, replacing the Scratch-like single-transcript language. That one (stack + threaded transcript, `input` reporter, examples) is gone; it's in git history (Jim commits it himself).

- **Values flow between pieces.**
  - A piece is a function: its inputs arrive in female slots on its top, its output leaves through a male plug on its bottom, and its constant parameters are widgets in its body.
  - Linear sequences are vertical, like control flow. Nothing nests horizontally.
  - Slot labels are optional, only for pieces with more than one input or output.
- **The transcript view** (bottom-left) is a probe, not a side effect: it shows whichever transcript was returned most recently, so a bot's private deliberations show while stepping and disappear when the main transcript is returned again.
- **User input** is a function whose input comes from outside (the user). There will be no "update" effects.
- **Repetition** will be formally recursive.
- **Colors** (`COLORS` in pieces.js, Jim): a piece that adds a message has that message's color in the transcript view: "add system prompt" light yellow (#fbe68a, with a dark label: `dark: true` → class `dfDark`), "add user input" blue (#1f7aec), "add LLM completion" purple (#8a63d2; assistant balloons are purple with white text). Control orange (new transcript, repeat); very light blue (#d4e9fb, dark label) for taking a message out of a transcript (last message; its stems too); green (#4fa84f) for tests on text (contains). On light (`dark`) pieces, drop-down arrows are dark too (Blockly draws them in the piece's color). Every piece has a grey outline (`colourTertiary`), so connected pieces don't blend together.
- **Highlights in front** (Jim): the selected piece (yellow) and the running piece (white, with a soft dark halo so it shows on white) are drawn as copies of their outlines in Blockly's bubble layer (`.dfHighlights`, `drawHighlights()` in ui.js), in front of every piece: otherwise a piece's outline is covered by the pieces stacked on it, which are its children in the SVG. Redrawn after every render (`afterRender` hook in render.js) and change; the selection's is hidden during a drag. The waiting input box gets a matching white ring.
- **Types are shapes** (Jim): Transcript = trapezoid notch/plug; Message = square; Boolean = a triangle on a piece's left side pointing left (into a repeat's "until" notch). They're Blockly connection checks, so a plug only fits its own type's slot; a type no slot takes is `"Nothing"`.
- **Types** (`bot/transcript.js`):
  - Transcript = frozen list of frozen `{ persona, text }`, with persona ∈ system / assistant / user / tool.
  - Pieces return new transcripts (`addMessage`); they never change one.
- **Pieces** (`bot/pieces.js`, the only place pieces are defined): `{ label, shape: rect|oval, color, inputs: [{ name, type, label? }], output: { type, label? }, params: [{ name, kind }], run(inputs, params), canStart? }`.
  - `definePieces()` makes the Blockly blocks: value inputs with `setCheck(type)`, `setOutput(true, type)`, params in dummy inputs.
  - A type is a Blockly connection check.
  - Now: `new_transcript` (orange oval, no inputs), `add_system_prompt` (one Transcript input, a textbox that grows up to 320 px and then wraps its text, at spaces or inside a word too long; the editor wraps the same way), and `add_user_input` (same color; waits for the user and appends a `user` message).
  - `add_llm_completion` (purple): params: a model drop-down (unlabeled; `MODELS` in openrouter.js, shown without the vendor) and "temperature" (labeled number box, 0–2, default 0.7). **Cost rule (Jim):** after 10 LLM completions (assistant messages) with no user message since, there's no call: it just adds an empty assistant message, as if the model lost interest (`MAX_UNANSWERED` in pieces.js). A canned conversation of up to 10 completions still works, and a loop with no user input can't use up the class's credits. (This replaced an earlier rule: no call right after an assistant message.) Otherwise it asks for **one whole message** (Jim: message-level granularity, no stop condition) with OpenRouter's chat API (`chat()` in openrouter.js: `/chat/completions`, streamed; the provider applies the model's own chat template, so no provider pinning; capped at 1000 tokens). `chatMessages()` maps personas to roles; a `tool` message goes as a `user` message prefixed `[tool]` for now (the chat API's tool role needs a tool call to answer).
  - `repeat` (control orange, shape "c"): one Transcript input on top, and a **body**: a chain of pieces (a function Transcript → Transcript) in its C-shaped mouth. No output for now: it repeats forever (until pause). Later, a stop condition will plug into the inward-pointing triangular notch on the right of the C's bottom bar (15 px deep, 20 px tall, labeled "until" (in the same font and size as the piece's label: class `blocklyText`) from `stop: { label }` in the registry; the C is at least 156 px wide to fit them), and then the repeat will get an output plug: the result when the condition stops it.
  - **How the body is bound:** in Blockly's tree, the body can't connect back to the repeat (the repeat already owns it through the mouth's bottom slot; a second connection would be a cycle). So the plug pointing down from the mouth's top is a binding, not a connection: the first empty slot at the top of the body's chain (following first inputs up from the body's last piece) receives the transcript each time around. Blockly only connects the body's last piece to the mouth's bottom slot (`body: { name: "BODY", type }` in the registry). A body whose top doesn't need it (e.g. starts with new transcript) just ignores it.
  - `last_message`: Transcript in; out: the same Transcript (bottom left) and, as a **second output** (`secondary: { name, type, of(output, params) }`), a square Message plug on the far right of its bottom: the last message of the chosen persona (any / system / user / assistant / tool), or null. `minWidth: 184` so that the plug clears a repeat's "until" label and notch.
  - `contains` (green): a square Message slot on top that's **fed from above** (`fromAbove: true`: no plug goes in it), a textbox right of its label (`inline`; `fitBelow`: wide enough that its row is as wide as the rows below; max width 320 px like the system prompt's, then it wraps), and checkboxes "whole word" and "case-sensitive" on two rows (FieldCheckbox subclass: 18 px box in a lighter shade of the piece, a bold dark ×). Output: Boolean, on its left. Matching is `findFirst({ str, word, cs })` from text.js; no message → false.
  - **Boolean operators** (light grey #dcdcdc, with dark labels: `dark: true`): Booleans go right to left. `not` takes its input in a notch on its right edge (`side: "right"`). `and` / `or` are "w" pieces (an E turned 90° counterclockwise): two gaps opening upward, each taking a Boolean on its left wall (`side: "gap"`; the right wall is straight, and what's in a gap fits it snugly, with no margin), with the label on the bottom bar between them. Every Boolean piece's top is level, so a condition's square slots all face up. Each records `dfBoolW` / `dfBoolH` (it with everything plugged into it) and `dfFromAboveXs` (where its square slots are, left to right).
  - **Square slots in a condition** (Jim's design: "last message contains 'yes' or last message contains 'no'"): left to right, they get the messages of the pieces with square plugs on the repeat body's *spine* (its last piece, the one above it, …: following first inputs up), from the bottom up. The repeat lines them up: it makes itself wide enough, and stretches those pieces (`dfStretch`, read back in their layout via `stretchOf()`), so that each plug is right above its slot; a plug that isn't on the last piece reaches down past the pieces below it with a stem (drawn by the repeat). Re-rendering a stretched piece is deferred to the next frame (Blockly ignores render requests during a render pass); pieces no longer stretched go back to their own width. In the machine, the k-th square slot of a condition (`fromAbove(k)`) reads the k-th entry of the body schedule's `spine` (indices of its pieces with second outputs, bottom up); too few is "missing input!" at that slot.
  - **repeat until:** the repeat's "until" notch is a real Blockly value input (`stop: { name: "UNTIL", type: "Boolean", label }`), so a Boolean piece snaps into it and hangs to the right of the bottom bar (the bar grows to its height). Its square slot reads the second output of the piece directly above it, which is the body's last piece; the C is made exactly wide enough that the slot meets that piece's square plug. Blockly's tree can't do it otherwise: the body's last piece already has a parent (the mouth's slot), so its second output can't be a real connection. With a condition, the repeat has an output plug. Without one, nothing can be dragged below it (`DragChecker`, a ConnectionChecker whose `doDragChecks` refuses; loading and undo aren't drags, so they're unaffected), and taking the condition out detaches what was below and moves it 60 px down, 30 px right, with everything attached to it, in the same event group, so one undo puts it all back (the repeat's `onchange` skips undo/redo replays: `!e.recordUndo`). (An earlier version changed the output's check to "Nothing"; that broke loading and undo.)
  - Param kinds: `textbox`, `dropdown` (options), `number` (value, min, max, precision), `checkbox`; `suffix` (a label after the widget), `inline` (same row as the previous param); an optional `label` goes before the widget. Rows are left-aligned, and the widest sets the piece's width.
  - `run(inputs, params, outside)`: `outside.askUser()` is a promise of what the user sends (Jim: user input is a function whose input comes from outside the system); `outside.signal` aborts when the run is started over (↺, an edit); `outside.preview(transcript)` shows a value still being made (the reply as it streams in).
  - The textbox is a `FieldMultilineInput` subclass: `showHint = false`, `enterCommits = false` (Enter = new line), `maxDisplayLength = Infinity` (the piece grows; nothing is hidden), min width 140. It's saved by the autosave on change and blur.
- **START:** a `new_transcript` with extraState `{ start: true }`, with "START" on a `textPath` along its dome. There's exactly one per program:
  - added if missing (new tabs, old saves);
  - pasted or duplicated copies lose the flag;
  - `isDeletable()` is false for START and for any piece it feeds (deleting that would take START along).
- **Renderer** (`bot/render.js`): a `Blockly.blockRendering.Renderer` subclass that overrides `render(block)` with its own layout and draw.
  - Value connections go on the top and bottom edges (`setOffsetInBlock`), so Blockly's `tighten` puts producers above consumers, and dragging a piece carries everything that feeds it.
  - **Several inputs:** a staircase descending left to right. The rightmost slot is on the body; slot *i* is on an arm that clears everything feeding the slots to its right (`dfExtentAbove` = what's stacked above a piece). Children render before parents.
  - Verified with a console-defined two-input piece: it matches Jim's diagram.
  - Blockly's own `getBlocksBoundingBox` misses pieces stacked above, so `fit()` unions every block.
- **Machine** (`bot/machine.js`):
  - The root is `START.getRootBlock()`. The schedule is post-order, inputs left to right (= top to bottom), memoized per block (DAG-ready). It's built with an explicit stack, with no JS recursion, so depth never uses up the JS stack.
  - **Frames:** (kinds main / body / cond) a body is compiled into its own schedule, with its bound slot marked `BOUND`. Reaching a repeat is a step (the repeat glows; it shows the transcript going in) that pushes a frame. When the body is done, going around again is a step too (the repeat glows; it shows the body's result), and the new frame *replaces* the old one: a tail call. So repeating forever takes constant memory (verified: 2 frames after any number of iterations); nested repeats nest frames. With a condition, each time around ends with the condition's own frame (its fromAbove slot = the body's last piece's second output); if it's true, the repeat's output is that time's transcript and the program goes on below it.
  - **Checked before it starts** (Jim): `check()` walks the schedule in running order, bodies and conditions included, and the first problem stops the program at ▶ / ▶| before anything runs: an empty slot, an empty repeat mouth, or a fromAbove slot with nothing to give (the condition's repeat body doesn't end in a piece with a second output). All say just "missing input!". A param with `required: message` that's empty stops it too, with that message, pointing at the widget (`site: "field:NAME"`): "contains what?".
  - `ProgramError(message, block, site)`: `site` = a slot's (or mouth's) name, "fromAbove", or nothing (the piece).
  - `step(begin)` runs one piece (`run` may be async); `begin(block)` is called first, so a piece glows while it waits. Starting over while a piece waits rejects it with `Cancelled`.
  - Pieces not under START's root don't run.
- **Controls:**
  - ▶/⏸ (in the bar), ▶| step, ↺ clear everything and wait (Jim's choice: it doesn't run). At the end (or at an error), ▶ starts over and runs, but ▶| does nothing, so it can be pressed many times to walk through a program (Jim);
  - then fit, +, −, in one column at top right.
  - States: idle → running ⇄ paused → done / error. Finishing shows nothing but ⏸ turning back into ▶ (no "done" message, Jim).
  - Each step takes ≥ 50 ms while running.
  - The computed piece glows (`.bot-current`: a drop-shadow on its path). If it returned a Transcript, the view shows it.
  - Editing the program while it's not idle resets it to idle.
  - **Waiting for the user** (`add_user_input`): the input box (and the piece) glow, and the state stays "running" (⏸ stays ⏸). Enter or the send button sends; Shift+Enter makes a new line (Jim's hidden feature). If the user paused, or is stepping, sending finishes that one step and stays paused. Runs are driven by one loop (`drive()`), which first waits for a step that's under way, so ▶ / ⏸ / ▶| can be pressed while a piece waits.
  - The send button is Jim's paper-plane shape (not his stop circle), blue when it can send, sticking out of the input box's right edge the way ▶/⏸ sticks out of the bar; the text never runs under it (padding).
  - Ctrl/⌘+Enter = play/pause, Esc = pause.
- **Layout:**
  - No right panel.
  - The left panel (≥ 300 px, and at least as wide as the widest tab's flyout) has toolbox tabs from `CATEGORIES` in pieces.js: **AI** (new transcript, add system prompt, add user input, add LLM completion), **Tools** (empty for now), **Util** (repeat, last message, contains, not, and, or). They look like the program tabs (the chosen one is the toolbox's grey and joins it); the choice is saved (`…:tooltab`). The toolbox flyout fills only its top part (the `Flyout.position()` override; the trash can's flyout is untouched).
  - A draggable divider (ratio saved in `…:split`), then the transcript feed and the input box, which is disabled unless the program is at a piece that asks the user.
  - The whole panel's width is draggable too: a 7 px divider on its right edge, styled like the horizontal one, is part of the panel (the flyout extends under it, so the workspace starts after it; `z-index` 30, above Blockly's flyout at 25). Saved in `…:width`; at least the toolbox's natural width and 200 px, at most 60% of the window.
  - The toolbox's background is a plain rectangle (`setBackgroundPath` override; Blockly rounds its outer corners). Speech balloons have a small corner on the tail's side, and the tail overlaps it, so they join without a seam.
- **Kept from before:** program tabs (+, ⧉, × undoable, rename, drag to reorder; no example tabs now), autosave (new prefix `build-a-bot-dev-test-v2`; old saves ignored, not deleted), undo/redo, the trash can, the unbounded workspace, pan / wheel zoom, fit, the fixed-scale toolbox, and the key dialog.
- **Errors** show as a jagged speech balloon (`#oops`, drawn in ui.js: 44 spikes around an ellipse, red on pale; it sits above the site, and its tail is the bottom spike halfway between the bottom middle and the site's direction, stretched to the site) pointing right at the problem: a slot, the square slot fed from above, a C's mouth, or the piece (its top right). It scales with the zoom like the pieces. The piece is *selected* (via `getFocusManager().focusNode`, Blockly 13's selection), not glowing. No Blockly warning icons. It follows panning and zooming (UI events, resize) and disappears at any real change (any non-UI event). Errors at no piece go in the status line. Errors while running (e.g. from OpenRouter) use the balloon too, pointing at their piece.
- **The transcript view** redraws only what changed: messages are shared between transcripts (adding one copies the list, not the messages), so it keeps the common prefix by identity and appends the rest; a streamed reply replaces only the last message. It follows the end unless the reader has scrolled up. So a transcript that grows without end (a repeat) stays cheap to show.
- **Open issues:**
  - Fan-out (one output feeding several slots) and pieces with several outputs: Jim wants branching-rejoining DAGs, but Blockly's tree gives each output exactly one slot. This needs a design; the machine already evaluates a DAG node once.
  - Order in a DAG isn't unique; any reasonable order is fine (Jim), and the glow shows it.

## OpenRouter findings

- Raw completions work on `meta-llama/llama-3.3-70b-instruct` (provider CoreWeave): it continues the playscript and also writes the next `User:` turns itself, so a stop match is necessary.
- Providers differ: for llama-3.1-8b (Groq), llama-4-scout (DeepInfra), and mistral-small (Venice), the output looked chat-templated (no leading space, ends the turn); llama-3.2-3b, qwen-2.5-72b, gemma-3-27b, and mistral-nemo continued raw. If this matters for Day 2, pin providers with OpenRouter's `provider: { order, allow_fallbacks: false }`.
- Cost is tiny: ~$6e-5 for 84 tokens on llama-3.3-70b.

- **Providers for llama-3.3-70b (tested 2026-12-03, /completions):**

| Provider | Raw prompt | Special tokens in text | Adds BOS |
|---|---|---|---|
| DeepInfra, CoreWeave | continued raw | parsed | no |
| Parasail | continued raw | parsed | yes |
| AkashML, Cloudflare, Groq, Bedrock | wrapped in their own chat template ("The capital of France is" → "The capital of France is Paris.") | — | — |

  So `bot/openrouter.js` `ROUTES` pins `provider: { order: ["deepinfra/turbo", "coreweave/fp16"], allow_fallbacks: false }` and prepends `<|begin_of_text|>`. Before this, dev-test went to whichever provider OpenRouter picked, which is probably why its runs differed. **Still to do:** check providers for the other models in `MODELS` before Day 2.
- With the pin and BOS, the model at the end of an `Assistant:` turn in a plain playscript sometimes writes `\nUser:` and sometimes ends its turn (eot, finish "stop") without it. The dev-test examples assume `User:` comes back; if it doesn't, the next turn is appended without `User:`. Consider appending `\nUser:` when the transcript doesn't end with it, or using `onFinish`.

## For later (days 3–4)

- Project Gutenberg: requests only to `gutenberg.pglaf.org`, never `www.gutenberg.org` (bot policy; see cyanheads/gutenberg-mcp-server#1). Fetch raw text only, split into chapters, cache (Cache Storage or IndexedDB), and search the cache. **CORS: checked 2026-12-03, and `gutenberg.pglaf.org` sends no `Access-Control-Allow-Origin`** (e.g. `/cache/epub/98/pg98.txt` → 200 text/plain, no CORS headers), so a browser page **can't** read it directly. Options: (a) mirror a curated set of public-domain texts plus a small catalog into this repo, fetched from pglaf.org once by a script (same-origin, robust under 100 students, and no load on Gutenberg); (b) a tiny CORS proxy (e.g. a Cloudflare Worker) that only talks to pglaf.org and caches. (a) seems better for a class. Ask Jim.
- Web search, the strawberry letter-count tool, reasoning loops.
- **Arithmetic without tools (for the calculator and reasoning exercises), llama-3.3-70b via DeepInfra, temperature 0, 20 random problems each, 2026-12-03:**

| Problem | Answer only | "Work it out step by step" |
|---|---|---|
| 3-digit × 3-digit | 2/20 right | 18/20 right |
| 4-digit × 4-digit | 0/20 | 12/20 |
| 5-digit × 5-digit | 0/20 | not run |

  Answer-only replies have the right size and are usually off by a few hundred. No tools are involved: raw `/completions` sends no tool definitions, OpenRouter adds none (web search etc. only with `:online` or `plugins`), and the providers only run the model. Even Llama's built-in tool format (`<|python_tag|>` calls, `ipython` role) only produces text for the client to execute. A good Day 3/4 demonstration (script: `mult.py` in the session scratchpad, not kept).
- The day 2–4 pages will reuse `bot/` with a reduced toolbox (`toolbox()` could take a list of categories/blocks).
