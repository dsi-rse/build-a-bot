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
  blocks.js  definitions, theme, toolbox    interp.js   interpreter
  text.js    match/part/test/template       tools.js    time, calculator
  openrouter.js  key + raw completions      ui.js       page wiring    examples.js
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

Decided with Jim: **stack + threaded value** (Scratch-like, on Blockly, zelos renderer), not a wired node graph.

- One string, the transcript, flows down a stack from the `start with` hat. Stack blocks map it to a new one (`append`, `replace with`); C-blocks carry it (`forever`, `repeat until`, `if`, `if/else`); `stop` ends the run. No variables.
- Reporters (round): text literal (multiline), `input` (the value arriving at the enclosing stack block), `join`, `template` (inputs grow from `{name}`; `{{`/`}}` literal), `text [after last|before last|after first|before first] <match> in (text)` (not found: "before" → whole text, "after" → ""), `trim`, `complete`, `ask user`, `time`, `calculate`.
- Matches (square): `[str] word ☐ Aa ☐` (`\n`, `\t` escapes; whole word only constrains a side that is a word character), `<a> or <b>`. Conditions (hexagon): `(text) [ends with|contains|starts with] <match>`, `not`.
- `complete (text) model temperature stop at <match>`: raw `POST https://openrouter.ai/api/v1/completions`, streamed; the client checks the stop match on the accumulated text and aborts the stream; **the returned text includes the stop text** (so `ends with` can tell which stop fired, e.g. `User:` vs a tool call). Hidden cap: max_tokens 1000. **Open question for Jim:** include or exclude the stop text? Including it makes tools easy and keeps the transcript a playscript that always ends in `User:` before asking; but showing the reply needs a nested `text before last <User:> in (text after last <Assistant:> in input)`.
- `ask user (prompt)`: the prompt appears as a chat bubble (trimmed; empty → none), and the reply is returned.
- UI (Jim's layout, 2026-12-03), all in `bot/ui.js` + `bot/bot.css`:
  - No header. One white bar: toolbox tabs **Control / Text / AI** (solid in their block colors, white text; Text = text + match blocks, AI = complete + ask user + tools) over the toolbox, then program tabs (browser-like: `+` new, ⧉ duplicate, × delete without asking (undo brings it back: deletions are stamped with the same sequence numbers as undoable Blockly events, and undo restores the latest deleted tab when nothing on the shown tab's undo stack is newer; in memory only, not across reloads), double-click to rename, drag sideways to reorder (examples too); the order is saved), then a round run/stop button (green ▶ / red ■) a little bigger than the bar.
  - The toolbox is a `flyoutToolbox` per tab (`toolboxes()` in blocks.js) swapped with `updateToolbox`. A `VerticalFlyout` subclass fixes its scale (0.75, not the workspace's zoom) and its width (the widest tab's, measured at startup) so the tabs don't move. The three widest Text blocks are two rows (`input_end_row`).
  - Workspace: white, no scrollbars and no edges (a `MetricsManager` subclass returns huge scroll bounds; Blockly turns `moveOptions.drag` off without scrollbars, so it's set back to true after inject). Dragging the background pans, the wheel zooms. Top right: fit (shows everything, at most full size), +, −. Bottom right: trash can, lifted 44 px (its `position` is wrapped), with "⌘Z undo" and "⌘Y redo" buttons side by side below it (redo right under the can), out of the way of the lid opening; each is greyed out when there's nothing to undo/redo.
  - Undo: Blockly's own undo/redo shortcuts are unregistered; ⌘/Ctrl+Z undo, ⌘/Ctrl+Y or ⌘/Ctrl+Shift+Z redo (not while typing in a field). `MAX_UNDO` 10000 events per program; each tab keeps its own undo/redo stacks and view (in memory) across tab switches.
  - Programs: examples are tabs that can't be deleted or changed (`setIsReadOnly`; "example: duplicate it to edit"), only duplicated. Everything else autosaves to localStorage (`build-a-bot-dev-test:tabs` = order, names, active tab; `build-a-bot-dev-test:prog:<id>` = each program's Blockly JSON); localStorage rather than IndexedDB because programs are small and it's synchronous. The earlier one-program save (`build-a-bot-dev-test`) is imported once as "bot 1" (the same naming as new programs). Switching tabs stops a run and clears the transcript, chat, and watches.
  - Key: a modal dialog (as on Day 1) when there's no key, or when the stored one stops working (`onKeyLost`).
  - Right panel unchanged: transcript, pinned watches (right-click → watch), chat. Status/errors: small text at the bottom of the workspace.
- Examples: chatbot, chatbot + time (`[time]`), chatbot + calculator (`[calculate …]` → ` RESULT: …`).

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
