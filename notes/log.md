# Log (append-only)

## 2026-12-03

- Repo set up from the plan: copied `common/stage.*`, `common/llm-*.js`, `lib/web-llm/`, `serve-llm.sh` from `../ai-in-5-demos`; vendored Blockly 13.5.0 (`lib/blockly/`, from `npm pack blockly`).
- Checked OpenRouter: key works (`GET /api/v1/key`, $3/day limit); raw `POST /api/v1/completions` on `meta-llama/llama-3.3-70b-instruct` (provider CoreWeave) continues a `User:`/`Assistant:` playscript *including inventing the next User turns* — so the stop match is essential, and that is itself a good teaching moment. ~6e-5 USD for 84 tokens.
- Model files (jpivarski/Llama-3.2-3B-base-q4f16_1-MLC): 58 shards, 1.81 GB total, the largest 197 MB; manifest is `tensor-cache.json` (WebLLM 0.2.89 name, not `ndarray-cache.json`). HF's CDN honors `Range` (206) with CORS.
- `common/model-fetch.js`: preflight (WebGPU, limits, a compute shader read back, allocating the model's GPU memory under an out-of-memory error scope, storage quota) + chunked prefetch into WebLLM's own caches. Tested in the MCP Chrome (no WebGPU there, so only the download half): full download 1.8 GB in 26 s unthrottled; under "Fast 4G", going Offline pauses ("offline — waiting for the network") and it resumes when back online; abort mid-shard keeps the finished 16 MB ranges in `build-a-bot/partial` and the next run resumes from them; reassembled `params_shard_0.bin` SHA-256 matches HF's `x-linked-etag` exactly.
- The MCP Chrome has no WebGPU (Linux, flags off), so the preflight's "WebGPU is off" message shows immediately, before any download.
- Day 1 end to end in headless Chrome with WebGPU (`--enable-unsafe-webgpu --enable-features=Vulkan --use-angle=vulkan`, puppeteer-core from `../ai-in-5-demos/prep/webllm-test/node_modules`; script in the session scratchpad, not the repo): fresh profile, preflight 2 s → download 44 s → GPU 4 s → ready; q4f32 chosen (no shader-f16 here); "trumpet, violin →" completes " instrument". A second visit: GPU load from the cache only, ready in 6 s.
- dev-test built (`bot/`, `dev-test/`). Tested in the MCP Chrome with the real key: the key check accepts the real key and rejects a fake one; all three examples ran end to end (chat 2 turns; time: model writes `[time]` and gets the clock; calculator: `[calculate 17.5 / 100 * 2348] RESULT: 410.9`, `[calculate 3 * 144 - 97] RESULT: 335`); stop mid-stream works; pinned watches update while streaming; template inputs grow, keep a plugged block on rename, and survive a save/load round-trip.
- The http.server is bound to 127.0.0.1 because `OPENROUTER_API_KEY.txt` sits in the served directory.
- gutenberg.pglaf.org has no CORS headers (see README, "For later").
- Observed: in "chatbot + time", Llama 3.3 sometimes calls `[time]` twice in one answer and repeats itself after the first; a prompt/protocol question for Jim to play with.
- Day 1 relayout per Jim: wide text box; bottom row complete/stop (fixed width, checked: 163 px both ways), temperature, max tokens, base-LLM/instruct-LLM switch, errors. Gear removed. The loading is now a modal dialog (shade + box with progress bar; covered controls `inert`); the mode switch stays above it. instruct-LLM mode asks for the OpenRouter key in the same kind of dialog and completes with llama-3.3-70b-instruct. `bot/openrouter.js` `complete()` gained `maxTokens`. Tested: error dialog (no WebGPU) in the MCP Chrome; key dialog rejects a fake key and accepts the real one; an instruct completion streams; base-LLM e2e in WebGPU Chrome (fresh profile: download ~16 s at ~70 MB/s, GPU 6 s, " instrument").

## 2026-12-03 — day1 instruct: chat tokens, reactive coloring, key fields

- Jim: no "save password?" for the key; instruct text must return to black after a reply; show Llama's turn tokens as characters with insert buttons and color by them.
- Tested OpenRouter providers for llama-3.3-70b with raw `/completions`: DeepInfra/CoreWeave/Parasail continue raw and parse `<|start_header_id|>` etc. in the prompt (DeepInfra and CoreWeave add no BOS; Parasail does); AkashML/Cloudflare/Groq/Bedrock apply their own chat template. Pinned DeepInfra → CoreWeave and prepended BOS in `bot/openrouter.js` (affects dev-test too). Streaming reports `finish_reason: "stop"` on eot; added `onFinish`.
- First used Control Pictures ␁ ␂ ␄; Jim asked for bracket-like characters instead: now « » ∎, replaced everywhere in the prompt (assumed never ordinary text).
- day1: « » ∎ buttons (instruct only), CSS Custom Highlight coloring, ∎ appended on eot, instruct output as plain text nodes, Chrome's invisible trailing `\n` dropped before completing, masked text key fields (also dev-test).
- Verified in MCP Chrome with real keystrokes: fake key rejected, real accepted, no password inputs; prompt sent = exact Llama template with BOS and the provider pin (DeepInfra answered); max tokens 8 → no ∎, blue continues; full turn → ∎ appended and text typed after it is black; base mode clears highlights and hides the buttons; dev-test chatbot example still runs.

## 2026-12-03 — day1 instruct: whitespace, button layout

- Jim: buttons as `« »` over `∎` (gaps equal); trim leading whitespace of replies; line break after ∎.
- `toTokens` now normalizes whitespace: `»\s*` → `<|end_header_id|>\n\n`, `∎\s*` → `<|eot_id|>`, so the page's spacing is cosmetic and the model always sees the exact template (likely cause of the leading whitespace: prompts without the `\n\n` after the header).
- Verified: "«user»Write a haiku about a dog.∎\n«assistant»" (no blank lines) is sent as the exact template; the reply has no leading whitespace; `∎\n` appended, the caret is on the new line, and text typed there is black.

## 2026-12-03 — is Llama using a calculator?

- Jim saw 3-digit multiplication come out right. Tested 20 random problems per size: answer only → 2/20 (3-digit), 0/20 (4- and 5-digit), wrong but close; "step by step" → 18/20 (3-digit), 12/20 (4-digit). So it's the written-out work, not a tool: nothing in our request enables tools, and the providers don't execute any. Recorded in README "For later".

## 2026-12-03 — key cycling; separate base/instruct boxes

- Jim asked whether replacing the class key re-prompts students. Before: dev-test re-checked on load but kept the dead key; day1 never re-checked. Now `bot/openrouter.js` forgets the stored key on a 401 (`checkKey` or `complete`) and notifies `onKeyLost` listeners; day1 checks the stored key on load. Verified both pages with a fake stored key on load and with a key swapped mid-session.
- Jim: base mode must not trim leading whitespace (it didn't: trimming was instruct-only) and its blue/black must follow who wrote what, not tokens. Day 1 now has two text boxes (one per mode, each keeps its text). Base coloring is position-tracked (`gen` ranges updated by diffing on every input) and painted with `::highlight(gen)`; the `.completion` span is gone, so nothing is sticky.
- Verified base mode with a fake streaming server (scratchpad `fake_llm.py`, `?endpoint=http://127.0.0.1:8099`): leading spaces in the completion kept; text typed right after a completion and in the middle of one is black and splits the blue; a second completion is blue; switching modes keeps each box's text. Instruct mode still works with the real key ("Mars∎").

## 2026-12-03 — "context window" wording

- Day 1's error now says "the text is longer than the model's context window (4096 tokens)" (was "memory"), to match Jim's lecture terminology. Checked: the base model's `mlc-chat-config.json` has `context_window_size: 4096` (no sliding window); Llama 3.2 itself supports 128K, so 4096 is this browser build's limit.

## 2026-12-03 — model output can't create tokens

- `bot/openrouter.js` `fromModel`: in output from models with `specials` (llama-3.3-70b), « » ∎ become << >> [] before anything sees the text (day1, dev-test, stop matching), so e.g. French quotation marks in a reply aren't sent back as header tokens. Day 1's own appended ∎ (end of turn) is added after this, so it stays a token. Verified: asked for a French quote → `Il a dit : << Je vais aller au cinéma ce soir >>.`

## 2026-12-03 — dev-test layout rewrite

- Jim's spec: toolbox tabs (Control/Text/AI) over always-open blocks that don't zoom; unbounded workspace without scrollbars; fit-to-everything button; wheel zooms; no header (program tabs + run button instead); key as a modal dialog; examples as undeletable, duplicable tabs; autosave; view controls top right; "⌘Z" undo over the trash can; large undo buffer. Then: two-row versions of the three widest Text blocks; solid colored toolbox tabs with white text; white workspace and bar.
- Implemented in `dev-test/index.html`, `bot/ui.js` (rewritten), `bot/bot.css`, `bot/blocks.js` (`toolboxes()`, `TOOL_TABS`, `EMPTY_PROGRAM`, two-row `bot_part`/`bot_test`/`bot_match_or`). Details in README.
- Bug found from Jim's report: background drag didn't pan because Blockly sets `moveOptions.drag = false` when scrollbars are off; set back to true after inject.
- Verified in MCP Chrome (simulated pointer/wheel events): toolbox tabs switch, flyout scale stays 0.75 when zooming, flyout width fixed (now 266 px, was 336); panning works on editable and example tabs; wheel zooms; fit; drag from the toolbox works in a user tab and is refused in an example; Ctrl+Z / ⌘Y; per-tab undo across tab switches; duplicate/add/rename/delete; reload restores tabs and programs; the old saved program became "my bot"; the key dialog appears for a dead key with the "no longer works" note.
- Not verified this time: a full run with the real key. `OPENROUTER_API_KEY.txt` is no longer in the repo (Jim removed it), so tests can't read the key; the interpreter code is unchanged.

## 2026-12-03 — tab deletion is undoable, no confirm

- Jim: don't ask before deleting a tab; undo should bring it back. `close()` keeps the tab, its program, and its undo history; each recorded Blockly event gets `botSeq`; undo restores the latest deleted tab if it's newer than the top of the shown tab's undo stack, otherwise undoes blocks. Verified: delete a tab with an edit → the neighbor is shown; an edit there is undone first, then the next undo restores the tab (same position, blocks, and its own undo history); no confirm dialog.

## 2026-12-03 — drag to reorder tabs

- Program tabs (examples included) reorder by dragging, browser-style: past 5 px the tab follows the pointer (translateX) and swaps with a neighbor when its middle passes the neighbor's; the order is saved on release. Pointer events on `#progtabs` (which survives re-rendering) so that pressing an inactive tab can activate it and keep dragging. Verified with synthetic pointer events: left by two places, right by two, a click without moving only switches tabs, and the stored order matches.

## 2026-12-03 — undo below the trash; "bot 1"

- Undo button moved below the trash can (Jim: the lid opens upward); the trash can's `position` is wrapped to lift it 44 px. Verified: dragging a block onto it still opens the lid and deletes; undo brings it back.
- The program imported from the old one-program save is now named "bot 1", matching new programs ("bot 2", …).

## 2026-12-03 — toolbox tabs don't pan the workspace

- Switching Control/Text/AI moved the blocks on screen (scrollX unchanged, but the workspace had been translated for the flyout's natural width before the fixed-width override widened it). The override now calls `ws.scroll(ws.scrollX, ws.scrollY, false)` after widening. Verified: a block's screen position is identical across eight tab switches.

## 2026-12-03 — undo/redo buttons

- The single "⌘Z" button became "⌘Z undo" + "⌘Y redo" side by side under the trash can (redo right-aligned with the can), each disabled when its stack is empty; the status line keeps clear of them. Verified: add a block → undo enabled, redo disabled; undo → the reverse; redo → back; screenshot.

## 2026-12-03 — new functional dataflow language (MVP)

- Jim's redesign: purely functional; inputs as female slots on top, output plug on the bottom, params in the body; multiple inputs staggered; no horizontal nesting; the transcript view as a probe; step-through instead of value histories.
- Removed `bot/blocks.js`, `bot/interp.js`, `bot/examples.js`, the right panel, watches, tooltips, examples. New: `bot/pieces.js` (registry), `bot/render.js` (renderer), `bot/machine.js` (evaluator), `bot/transcript.js` (type + view). Reworked `bot/ui.js`, `bot/bot.css`, `dev-test/index.html`. Two pieces: START/new transcript, add system prompt.
- Verified in MCP Chrome:
  - Producers render above consumers; dragging the bottom piece carries the column; dragging START out disconnects it.
  - START and the pieces it feeds can't be deleted; a pasted START is plain; a new tab gets START.
  - Textbox: no hint bar, Enter = newline, the piece grows.
  - Step, step, play: ≥ 50 ms per piece; pause; ↺ clears; feed shows centered system boxes.
  - A console-only two-input piece renders the staircase as in Jim's diagram, and an empty slot gives a warning and an error stop.
  - Editing while paused resets.
  - The divider resizes the flyout and the feed and is saved; undo/redo; deleting a tab.
  - No console errors.
- Bugs fixed on the way:
  - The trash flyout called `position()` before having a target workspace.
  - Starting a run reset the state to idle (split `clearRun` from `restart`).
  - The machine now uses `block.piece`.
  - The divider's `setPointerCapture` was guarded.
  - Blockly's field-rect CSS outranked ours (`!important`).

## 2026-12-03 — "add user input"; resizable panel width

- New piece `add_user_input` (system color): `run` awaits `outside.askUser()`. The input box glows like the pieces while waiting; the state stays "running"; Enter / send button sends; Shift+Enter is a new line; when paused or stepping, sending is one step. Send button: Jim's paper-plane path only (not the stop circle).
- Runner restructured: explicit `begin()`, `stepOnce()` keeps `pending`, `drive()` waits for a step under way before running more, `clearRun()` cancels a waiting question (`Cancelled`). The machine calls `begin(block)` before each piece so the waiting piece glows.
- Left panel is horizontally resizable (`#vdivider`, saved width).
- Verified (MCP Chrome): play waits at the user input (running, ⏸ shown, box + piece glowing), Enter sends and finishes; stepping onto it and sending (Shift+Enter kept the box open, send button sent two lines) is one step; pausing while waiting then sending stops after that piece, and ▶ goes on to the next; ↺ while waiting cancels and disables the box; width 300 → 420 px moved the flyout, feed, and tab together and was saved.

## 2026-12-03 — dividers and corners

- The width divider now looks like the horizontal one (full height, same colors); it had been hidden under the flyout (Blockly 13's flyout is z-index 25, so the divider is 30). The divider is part of the panel; grabbing it no longer jumps by the grab offset.
- Square toolbox background (no rounded corner at its bottom right); speech-balloon tails rebuilt (4 px corner on the tail side, tail overlapping it). Verified by screenshot (zoomed ×3 for the balloons) and a drag test.

## 2026-12-03 — clean T between the dividers

- The vertical divider's left border ran through the junction. The horizontal divider is now 1 px wider (over that border) and above the vertical one (z-index 31 vs 30), so the T has no extra line. Checked at ×8 zoom.

## 2026-12-03 — "add LLM completion"

- New piece `add_llm_completion`: one Transcript in and out; params: model drop-down (no label) and labeled "temperature" number box, left-aligned (the drop-down sets the width). One whole assistant message per call, via OpenRouter's chat API (new `chat()` + `chatMessages()`; `complete()` refactored onto shared `post()`/`events()` helpers, same behavior for Day 1). The reply streams into the transcript view (`outside.preview`); ↺ or an edit aborts the call (`outside.signal`).
- New param kinds `dropdown` and `number`, and optional param labels.
- Verified in MCP Chrome with a mocked `fetch` (no key here: `OPENROUTER_API_KEY.txt` is gone): request body = system + user messages, model, temperature 0.7, max_tokens 1000, stream; streaming shows a growing assistant balloon while the state stays "running"; the finished transcript has the full reply; ↺ mid-stream aborts and clears. **Not yet tried against the real API.**

## 2026-12-03 — no LLM call right after an assistant message

- Cost rule: `add_llm_completion` on a transcript that ends with an assistant message makes no call and adds an empty assistant message. Verified with a mocked fetch: system → user → LLM → LLM made 1 request; the transcript ends with "Arr!" then "".

## 2026-12-03 — cost rule: 10 completions without a user message

- Replaced the "no call right after an assistant message" rule: `add_llm_completion` makes no call once there are 10 assistant messages since the last user message (it adds an empty assistant message). Verified with a mocked fetch: system + 12 completions → 10 calls, the last 2 empty; system + 5 completions + user input + 7 completions → 12 calls.

## 2026-12-03 — "repeat" (forever)

- New C-shaped piece `repeat`: Transcript input on top, a body in its mouth (plug pointing down from the mouth's top, slot in the mouth's bottom), a triangular notch on the right of the bottom bar for a future stop condition, and no output yet (forever).
- The body's top is bound, not connected (Blockly's tree can't have the cycle): the first empty slot up the body's chain gets the transcript each time around.
- Machine rewritten with frames: bodies compiled separately; entering and going around are steps (the repeat glows); going around replaces the frame (tail call), so memory stays constant.
- The transcript view now redraws incrementally (common prefix by message identity).
- Verified (MCP Chrome, mocked fetch): the C renders with the body in its mouth; dragging a piece onto the mouth's slot snaps it in; system → repeat { user input → LLM } chats (3 turns, 3 calls, 6 messages sent on the last call, 2 frames throughout); system → repeat { LLM } stepped START, prompt, repeat, LLM, repeat, LLM…, and in 3 s of running made exactly 10 calls while the transcript grew to 33 messages, still 2 frames, pause stopped it; an empty repeat errors.

## 2026-12-03 — the "until" notch

- The repeat's stop-condition notch is deeper (15 × 20 px, was 8 × 14) and labeled "until" (in the slot-label style, just left of it); the C is at least 156 px wide and its bottom bar 36 px tall to fit. The label comes from the piece's `stop: { label }`.

## 2026-12-03 — "until" styled like "repeat"

- The "until" label now uses Blockly's `blocklyText` class (same font, size 11pt, and color as the piece's own label "repeat"), vertically centered on the notch. Checked: both compute to 14.67 px Helvetica Neue, white.

## 2026-12-03 — last message, contains, repeat until; wrapping text boxes

- Types are shapes: Transcript trapezoid, Message square, Boolean left-pointing triangle (renderer rewritten around `notch(type)` / `plug(type)`).
- New pieces: `last_message` (Transcript through, plus a second square Message output: the last message of a persona), `contains` (Message slot fed from above, textbox, "word" / "case-sensitive" checkboxes; Boolean out on its left).
- repeat's "until" is now a real Boolean input; the condition's Message comes from the body's last piece (a binding: Blockly's tree can't give that piece a second parent); the C's width is set so the square slot meets the square plug. With a condition the repeat gets an output (check "Transcript" vs "Nothing"; saved in extraState for loading).
- Machine: frames are main / body / cond; second outputs are kept per node (`extra`); fromAbove slots read them.
- Textboxes: "add system prompt" grows to 320 px, then wraps (display and editor); "contains" is at least as wide as its checkbox row and never wraps.
- Bugs found and fixed while testing: loading a saved "repeat until … → piece below" failed (output check "Nothing" during load; now from extraState), and a load failure now shows a message instead of an empty workspace; `updateStop` read `piece.stop.name` on pieces without one.
- Verified (MCP Chrome, mocked fetch): save + reload of the program; plug/slot aligned exactly; checkbox 18 px with a 17 px ×; contains' box = width of its checkbox row (179 px), a long match text stays one line (616 px); the system prompt wraps at 320 px; START → system → repeat { user input → LLM → last message (assistant) } until contains "bye" (word) → system "(after the loop)": the chat ended when the model said "Bye, matey!" and the program went on to the last piece and finished.
- (same day) `last_message`'s persona drop-down is on the label's row (`inline: true` on a first param now joins the label row). Still aligned with `contains` after reload.

## 2026-12-03 — errors: checked up front, shown in a jagged balloon

- Missing inputs (empty slots, empty repeat mouths, a fromAbove slot with no second output above it) are found by `check()` when the Machine is made, so ▶ and ▶| stop before running anything. The message is just "missing input!".
- Errors are a jagged speech balloon pointing at the site (slot / square slot / mouth / piece), not red status text or Blockly's warning triangle; it follows pan and zoom and goes away on any change.
- Fixed on the way: a duplicated `else` in `fail()`; `style.display = ""` fell back to the CSS `display: none` (now "block").
- Verified (MCP Chrome): contains in "until" under a body ending in "add LLM completion" → ▶ stops at once (feed empty, state error), balloon at the square slot, no warning icon, no status text; it moved with a pan; moving a piece removed it; ▶| also stops before starting; an empty repeat mouth gets a balloon pointing into the mouth.

## 2026-12-03 — until without a condition, balloon and contains tweaks

- Taking a repeat's condition out: what was below comes off and moves clearly away (60 px down, 30 right), in the same event group. The first version (output check "Nothing") made undo fail (the replay reconnected before the condition came back), so now the output is always "Transcript" and a `DragChecker` refuses only *drags* below a repeat with no condition. Verified: one undo brings back the condition and the piece below; redo takes both off; a drag below a forever repeat doesn't connect; with a condition it does; the saved program loads.
- Balloon: 44 spikes (same length), tail from the bottom (between the bottom middle and the site's direction), scales with the zoom (at ×0.5 it's half the size, 7 px text). The erroneous piece is selected (focus manager), not glowing.
- contains: textbox right of "contains" (min: its row as wide as the checkbox rows; max 320 px, wrapping), "whole word" and "case-sensitive" on two rows.

## 2026-12-03 — colors

- Grey outline on every piece (theme `colourTertiary` = #8c8c8c); "add system prompt" and "add user input" green (#4fa84f); "last message" teal like "contains" (#3e9bb8); the running highlight is white (stroke #fff, 3 px, with a dark drop-shadow halo so it also shows on white); the waiting input box uses the same white ring + halo. Checked by stepping onto the repeat: stroke white; other pieces' outline rgb(140,140,140).

## 2026-12-03 — colors match the transcript view; highlights in front

- Pieces that add messages match their messages: system prompt light yellow with a dark label (`dark: true`), user input blue, LLM purple (assistant balloons now purple, white text; system boxes the same yellow). Last message and contains green.
- Selection and running highlights are drawn in the bubble layer (in front of every piece), as copies of the pieces' outlines, redrawn after renders and changes; Blockly's own selected stroke CSS is gone.
- Verified (MCP Chrome, mocked fetch): system prompt label rgb(34,34,34), others white; selecting the repeat → one "dfSelected" path in the bubble layer; stepping adds "dfRunning"; feed colors system #fbe68a, user #1f7aec, assistant #8a63d2; the running LLM piece's highlight shows over the piece below it.

## 2026-12-03 — not, and, or

- `not` (input on its right edge), `and` / `or` ("w" shape: two upward gaps with notches on their left walls, label on the bottom bar). Gap right walls straight (Jim's correction).
- Multiple square slots in a condition pair with the body spine's square-plug pieces, bottom up; the repeat widens itself and stretches those pieces so plugs sit over slots, with stems for the ones further up. Machine: numbered fromAbove slots, `order.spine` for bodies.
- Bug on the way: stretched pieces didn't re-render (Blockly drops queueRender during a render pass) → deferred with requestAnimationFrame.
- Verified (MCP Chrome, mocked fetch): Jim's diagram (two "last message" pieces, or(contains yes, contains no)): plugs over slots (190/190, 372/372; widths 200 and 382), one stem; the loop ended on "Hmm, yes!" ("Perhaps not." doesn't match "no" as a whole word) and went on to the piece below; with one "last message" the second slot gets "missing input!" (and the removed piece returns to its own width); until not(contains "yes") ran through two "yes" replies and stopped at "Nay.".

## 2026-12-03 — snug gaps, white operators

- and/or gaps are exactly as wide as what's in them (checked: gap 1 ends at its contains' right edge; or = prongs 52 + 141 + 141); not/and/or are white with dark labels (`dfDark` is now applied to "w" pieces too).

## 2026-12-03 — light grey operators; stems without a seam

- not/and/or are light grey (#dcdcdc). A stem is now a fill plus an outline of only its sides and end, so it continues its square plug with no line across where it starts (checked at ×2.5).

## 2026-12-03 — "contains what?"; contains color

- Params can be `required: message`: an empty one is an up-front error with that message, the balloon pointing at the widget (site "field:NAME"). contains' text: "contains what?". Verified: ▶ stops at once, balloon at the empty box, contains selected.
- contains is #a3146a (Jim's suggestion; white text contrast ≈ 7:1, distinct from the orange repeat, green last message, and grey operators).

## 2026-12-03 — last message very light blue

- contains back to green; last message very light blue (#d4e9fb) with a dark label (Jim tried pink first). Drop-down arrows on light pieces are now dark (#555): Blockly fills them with the piece's color, invisible on a light piece.

## 2026-12-03 — toolbox tabs AI / Tools / Util

- `CATEGORIES` in pieces.js; `toolbox(category)`; tabs styled like the program tabs (grey, the chosen one in the toolbox's grey). Verified: each tab shows its pieces (Tools empty), switching doesn't move the workspace, the choice is remembered.

## 2026-12-03 — white panel

- The active toolbox tab, the toolbox (theme `flyoutBackgroundColour`), and the chat area (`#convo`) are white; the dividers separate them from the workspace.

## 2026-12-03 — bigger START

- The "START" text on the START piece's dome (`.dfStart` in bot.css) is now 13 px and weight 900 (it was bold 9 px). Its textPath's peak baseline is at y=12 in a 24 px dome, so 13 px fits. Not checked in a browser.

## 2026-12-03 — START fills the dome

- `.dfStart` is 16 px (weight 900), and its textPath is lower (`dy` 12 → 17 in `drawDecorations`), so the baseline's peak is at y=17 in the 24 px dome. Not checked in a browser.

## 2026-12-03 — START lower, oval piece shorter

- "START" follows the dome's own curve (full width, no inset), moved down by `dy = 21`. Before, it was on a narrower, more sharply curved path 17 px down, which jammed it against the top edge. `.dfStart` is 900 17px.
- Oval pieces (only `new_transcript`) pad their label by `G.OPADT` = 3 above and `G.OPADB` = 7 below, not `PADY` = 9 on both sides, so START is 50 px tall, not 58.
- Checked in headless Chrome against a `git archive HEAD` copy plus these two files, loaded from file:// with `--allow-file-access-from-files`. The live tree didn't load at the time because of other uncommitted work in progress (pieces.js imports `PERSONAS`, which transcript.js didn't export yet). Glyph rotations along the path are symmetric (−5.1°…+5.2°). The last T looks more tilted than the S only because the S is round.

## 2026-12-03 — tool calls: "add tool result", time and calculator, the ipython role, "only last message"

- **Roles:** "persona" is now "role" everywhere, and "tool" is "ipython" (Llama's tool-result header); `chatMessages()` passes roles through. ipython balloons are green, on the left. `upgradeProgram()` fixes old saves (last message's PERSONA → ROLE, "tool" → "ipython").
- **New files and pieces:**
  - New `bot/toolcall.js`: `toolCall()` parses `[name(key=value, …)]`, and there are the RESULT/ERROR formatters.
  - `bot/tools.js` is rewritten: `TOOLS` = time (UTC ISO), calculator (a Python-like arithmetic parser whose syntax errors end "after '…'").
  - Tool pieces `tool_time` and `tool_calculator` have a `||` slot and a `|` plug.
  - `add_tool_result` is an orange "e": the gaps grow, there's a hook, and it's `control: "tools"` in the machine.
- **Repeat:** an "only last message" checkbox in its foot.
- **Other changes:**
  - Toolbox: no "new transcript"; Tools = add tool result, time, calculator.
  - `MODELS` reduced to the four that take ipython.
  - llama-3.3-70b's chat requests are pinned to DeepInfra/CoreWeave.
- **Fixed while testing:**
  - The renderer's spine has to skip non-Message second outputs (the hook).
  - Gap bookkeeping was filed under the wrong undo group, because Blockly delivers events in batches after the fact. `onchange` now defers to `tidy()` and uses the group of the latest move into or out of the piece. The repeat's detach rule goes through `tidy()` too.
- **Verified** (Chrome, synthetic events, mocked and real OpenRouter):
  - Unit cases: toolCall (good, malformed, plain) and calculator (`2**10`, `(1+2)*3%4`, `-3/2`, `-2**2`, `7%-3`, `2+*3` → "unexpected '*' after '2+'", `(1+2` → "missing ')' after '(1+2'", `1/0`, …).
  - Gaps: they grow and shrink; pieces move up into an empty gap; undo/redo step by step; saving and reloading keeps them.
  - The hook reaches an empty "until" and the empty gap of an `or` next to a `contains`.
  - Repeat rules: removing the hook piece detaches what was below the repeat (undoable), and a hooked repeat accepts a piece below.
  - Stepping goes dispatcher → tool → dispatcher. Plain text without the hook, a malformed call and an unknown tool each give their error.
  - "Only last message" leaves just the answer after the loop.
  - Real llama-3.3-70b answers "what's 12345*6789?" and "what time is it?" through the tools. qwen-2.5-72b is fine.
  - gemma-3-27b and llama-3.1-8b put a made-up RESULT in the same message as the call until the system prompt said to stop after the bracket; then all four models worked.
  - Regressions: repeat until contains "bye" still runs; an old PERSONA field loads as ROLE.

## 2026-12-04 — tool result: pink, in AI; stub clears what's below; foot at the bottom

- "add tool result" is light pink (#ffc7eb) with a dark label, and it's in the AI tab. Tools has only the tools.
- An unattached hook stub no longer overlaps the piece below it: the piece gets wider until the stub clears that piece, or a C's bar plus its condition. Verified for a piece above "add LLM completion" and inside a repeat with a full "until". Taking the condition out reattaches the hook, and undo puts it back.
- "only last message" sits at the bottom of the repeat's bar when a tall condition makes the bar taller.

## 2026-12-04 — softer pink; more room for the hook

- "add tool result" is #f5cbe6 (softer than #ffc7eb). An unattached stub's tip now clears the piece below it by `G.HOOKGAP` = 10 px (it was 4).

## 2026-12-04 — wider text boxes

- `TEXTBOX_MAX_W` 320 → 480 px (Jim: 50% wider). The text boxes of "add system prompt" and "contains" share it.

## 2026-12-04 — "times" (an iteration count in a repeat's condition)

- New piece `times`: orange, in Util under repeat. It has only a left-pointing Boolean plug, a counter with ▲/▼ arrows (`Counter`, a FieldNumber subclass), and the word "times". In a repeat's "until" it's false until the repeat has gone around N times, then true (`control: "count"`; frames carry `count`). Pieces can now have no label (`label: ""`), with an inline first param.
- Verified:
  - "repeat until 3 times" runs its body exactly 3 times, then goes on below.
  - It renders in `or` and `and` gaps, and the hook still finds the other empty gap.
  - The arrows count up and down and stop at 1, each click is one undo step, and clicking them in the toolbox does nothing.

## 2026-12-04 — "times" defaults to 1

- N starts at 1 (it was 3), so that students choose a number themselves.

## 2026-12-04 — reasoning pieces; "only last message" is its own C; last message without roles

- **Consecutive same-role messages:** tested on all 4 models; consistent, so no merge (details in README "Reasoning").
- **New pieces:**
  - `begin_reasoning`, `continue_reasoning`, `end_reasoning` (blue, user messages, prefilled text), at the bottom of AI.
  - `only_last`: a C with no stop condition; a "scope" frame; the output is the transcript going in plus the body's last message. In Util between times and last message.
- **Removed:**
  - the repeat's "only last message" checkbox (and the foot-param rendering);
  - last message's role drop-down.
  - `upgradeProgram()` converts old saves.
- **Toolbox:** text boxes wrap at 240 px in the toolbox (prefilled reasoning text had made the left panel 410 px wide).
- **Bug (Jim):** the only-last C had no bottom plug. The renderer's `stopped` didn't count "no stop condition"; fixed.
- **Verified:**
  - The reasoning bot runs on real llama-3.3-70b (correct, hidden reasoning, second turn).
  - The tool loop inside only last message: the answer without the chatter. The steps glow in order: only_last, repeat, LLM, tool result, calculator, tool result, repeat, LLM, tool result, repeat, only_last.
  - An empty mouth gives "missing input!".
  - An old save with the checkbox upgrades.
  - The toolbox is prefilled.
  - Regressions: times, contains "bye".

## 2026-12-04 — tab bar; "add" → "append"

- **Resizing bar:** the left panel's thick resizing bar now goes up through the tab bar (`#bardivider` in dev-test/index.html, draggable like `#vdivider`). The toolbox tabs are 7 px narrower to make room.
- **No line under the chosen tab:** under the chosen program tab there were two lines.
  - `#progtabs` clipped the tab's last pixel, so the bar's border showed. It's now 31 px tall with `margin-bottom: -1px`, tabs aligned to the top.
  - Blockly's stroke around the workspace background drew a line just below. It's turned off.
  - Checked pixel by pixel: no line under the chosen tabs, a line under the others.
- **Labels:** "add system prompt / user input / LLM completion / tool result" are now "append …" (Jim: clearer). The block types (`add_*`) are unchanged, so saves still load. The README is updated to the new labels; earlier log entries keep the old ones.

## 2026-12-04 — last message's plug clears what's below it

- "last message", when its square plug isn't lined up with a condition's slot, gets wider until the plug clears what it's plugged into: a C's bottom bar (and condition), or any piece below. This is the same rule as "append tool result"'s stub (one code path for both second outputs; `HOOKGAP` is now `CLEARGAP`). Verified: at the bottom of a repeat without a condition, in "only last message", and above "append LLM completion". When it is lined up with `contains`, it's stretched as before, with no extra width.

## 2026-12-04 — checkbox labels click; contains light blue

- **Checkbox labels:** clicking a checkbox's label ("whole word", "case-sensitive") toggles it (`ToggleLabel` in pieces.js). Verified with synthetic pointer events: it toggles each way, undo works, dragging from the label still moves the piece, and the label isn't saved.
- **contains** is very light blue with a dark label, like last message (`COLORS.message`); its checkboxes are white with a grey edge. COLORS renamed: `text` → `tools` (green, the tools), and the old `tools` → `dispatch` (pink, append tool result).

## 2026-12-04 — growing input box; cut-off replies are marked; one step per message

- **Input box:** it grows with its text up to half of the chat area, then scrolls; the send button stays near its bottom. Verified: 48 → 112 → 181 px (half) with a scroll bar, back to 48 after sending.
- **Jim's report:** a long reasoning message seemed to end the loop without END REASONING. Reproduced with the five-chairs puzzle: the replies hit the 1000-token cap mid-sentence (4119 and 4208 characters), invisibly. The condition sees only the latest message, and after the loop only the final answer remains.
  - Now `chat()` reports `finish_reason`. A cut reply gets `cut: true`, and the view adds "✂ cut off here: the reply reached the length limit" (not in the text the model or contains sees). Verified with a mocked `finish_reason: "length"`.
  - The cap is unchanged.
- **One step per message:** prompts that ask for "only your first/next step, in a few sentences, and then stop" give 6–10 short steps instead of one long one (details in README "Reasoning"). The defaults are unchanged; that's Jim's call.

## 2026-12-04 — shortest reasoning prompts; new defaults

- Tested 11 begin/continue pairs on llama-3.3-70b (the chairs puzzle and the train problem, 6–8 runs each, up to 10 steps).
  - Most short ones collapse into one message, or write END REASONING right after the first step.
  - The shortest that works is F (143 + 112 characters). Over 14 runs: always several steps, never cut off, 12 ended, 12 correct.
- F is now the default text of "begin reasoning" and "continue reasoning". The table is in README "Reasoning". Programs saved earlier keep the text they have.

## 2026-12-04 — a line across last message's stem (after clicking a piece)

- Jim saw a line across the stem from "last message" to "contains": the bottom edge of the plug. Cause: clicking a piece brings it to the front. Blockly's `moveSvgRootToFront`, a frame later, moves it and each piece containing it to the end of their parents' SVG children, so the clicked piece and what's inside it ended up over the repeat's decorations.
- Fix: render.js wraps `moveSvgRootToFront`; a frame after it, each containing piece's `dfDecor` goes back to the end. Verified: clicking each piece in turn leaves the decorations last, and no line in the stem, pixel by pixel.

## 2026-12-04 — control pieces pink

- new transcript (START), repeat, times, and only last message are light pink (#f5cbe6), like append tool result, with dark labels (START and "until" too, through `dfDark`). They were orange (#d9a02b), and the grey outlines between nested orange pieces were hard to see.

## 2026-12-04 — light orange, not pink

- Jim preferred orange. The control pieces (START, repeat, times, only last message) and append tool result are now light orange (#fdd09a) with dark labels. Its contrast with the grey outlines is 2.35:1 (the old orange's was 1.44:1, the pink's 2.33:1); dark text on it is 14.7:1.

## 2026-12-04 — a purer yellow for system prompts

- "append system prompt" and the transcript's system box are #f8f8a0, hue 60° (they were #fbe68a, hue 49°, which leaned orange). The box's edge is #c4c45a.

## 2026-12-04 — system prompts #fff3cc

- #f8f8a0 looked greenish. "append system prompt" and the transcript's system box are now #fff3cc (Jim's choice), and the box's edge is #d8c68c.

## 2026-12-04 — last message and contains: light cyan

- `COLORS.message` is #d0eff6 (hue about 191°). It was #d4e9fb (about 207°), too close to the blue of the user's messages. This colors last message (and its stems) and contains.

## 2026-12-04 — left panel tabs, one sectioned toolbox, streaming ellipsis, copy buttons, context menu

- **Left panel:** no vertical split; two tabs, Toolbox and Transcript (the transcript view covers the toolbox). Starting a run switches to Transcript.
- **Toolbox:**
  - One flyout with five sections (Append Messages, Manipulate Transcripts, Stopping Conditions, Boolean Operators, Tools), each under a label between drawn rules. Pieces centered.
  - The scale went 0.75 → 1.5 → 1.125 → 0.9 (Jim).
  - A native scrollbar (a synced `#toolscroll` strip; Blockly's is hidden).
  - The pieces are read-only in the toolbox (CSS pointer-events on their fields) and editable once dragged out.
- **Transcript view:**
  - An LLM reply coming in shows an animated ellipsis, from an empty balloon at the start of the call; a failed call removes it.
  - Every balloon has a copy button on hover. Verified with a slow mocked stream: the dots while streaming, gone at the end; copy writes the exact text.
- **Context menu:** "Inline Inputs" removed (it did nothing here). Duplicate, Delete, Clean up and Delete All are all undoable (verified).

## 2026-12-04 — 4000 tokens; menus; clean up; the trash as a stack; highlights

- `MAX_TOKENS` 1000 → 4000.
- **Menus:**
  - The workspace's "Delete N Blocks" now says "Delete all blocks".
  - START and what it feeds get a menu with disabled "Can't duplicate starting block" / "Can't delete starting block" items instead of none.
- **Clean up:** "Clean up Blocks" is our own: programs in a row, left to right, without overlaps, one undo. Blockly's stacked them on top of each other, because its boxes left out the pieces above.
- **Bounding boxes:** pieces' `getBoundingRectangle()` now includes those pieces.
- **The trash can is a stack:**
  - Blockly's left a re-deleted duplicate in its old place; the latest deletion is now on top.
  - Taking an item out removes it.
  - The list no longer overlaps.
- **Toolbox:** a 14 px gap above "Append Messages".
- **Highlights:** the selection is a yellow (#ffff00) version of the running piece's sharp outline with a halo. The running outline pulses white ↔ yellow, sine, 500 ms period. Verified: 10 samples at 50 ms cover one cycle.

## 2026-12-04 — slower steps

- `STEP_MS` 50 → 100 ms: while running, each piece glows at least this long.

## 2026-12-04 — faster pulse

- The running piece's outline pulses with a period of 250 ms (it was 500).

## 2026-12-04 — edits stop a run without clearing the transcript; deleting selects nothing

- An edit while running (or paused) now stops the run (`halt()`) but keeps the transcript view until the next run starts. A reply that was streaming keeps its text and gets a "stopped" note. Verified with a stream cut off by a move.
- Deleting a piece no longer selects another one: after a delete event, the workspace itself is focused. Verified for the context menu and for `dispose` (the trash can); undo and selecting still work.

## 2026-12-04 — more room between balloons

- The transcript's balloons are 18 px apart (they were 8), with 16 px at the bottom, so a copy button clearly belongs to the balloon above it.

## 2026-12-04 — the trash really is a stack now

- Taking a piece out of the trash didn't remove it. The check ran on Blockly's create event, which arrives after the trash's list has closed. Now `BlockDragStrategy.getTargetBlock` is wrapped: when a drag copies a piece out of the trash's list, that entry comes off.
  - Verified with real (synthetic-pointer) drags: three takes in a row give the top entry, then the next, then the next, including a repeat with a tool loop and an "or" condition.
- Jim also saw a restored piece "partly blanked by white until moved". Not reproduced: the trash's list closes when the drag starts, and the restored unit draws completely.

## 2026-12-04 — trash list outlined; toolbox scrolling fixed for good

- The trash can's list has an outline and a shadow (Jim: otherwise its pieces look like they're in the workspace, and the trash can seems to have vanished).
- The intermittent toolbox-scrolling bug: reproduced by laying the toolbox out again while the Transcript tab hides the scroll strip. Its height was then 0, so the scroll range came out 798 px short (the toolbox scrolled 44 px instead of 300).
  - `fitStrip` now skips while the strip is hidden, and it refits when the Toolbox tab is shown and on every turn of the wheel.
  - Verified: after the same sequence, the full range.

## 2026-12-04 — the trash can's list as a speech balloon

- The trash can's list is a speech balloon from the trash can: the body and tail are one outline with a drop shadow, drawn behind the list. It has padding, margins (18 px from the top and right), and its bottom above the trash can. Its tail points at the lid, which stays open while the list is shown.
- It scrolls with a native scrollbar when it's too tall. The toolbox's strip code moved into the Flyout class (`attachStrip`, `fitStrip`, `syncStrip` from `setMetrics_`), so both lists share it.
- Verified: a short list (no scrollbar), a long list (full scroll range with the wheel and the strip), dragging out (the piece lands under the pointer), and closing (the balloon, strip and lid all reset).

## 2026-12-04 — Gutenberg spec restored in the notes

- Jim asked whether his Project Gutenberg plans were in the notes. They mostly were (pglaf.org only, raw text, chapter caching, CORS). Two parts of his original spec were missing and are now in README "For later": the two tools (find a book by title or author; search a book's text with lines of context around each match), and that they should reuse the cache across queries.

## 2026-12-04 — Gutenberg mirrors and CORS

- Checked 10 Gutenberg mirrors for CORS: none that answered sends `Access-Control-Allow-Origin`. GITenberg on GitHub (raw.githubusercontent.com, or jsDelivr's CDN) does (`*`); it's ~50,000 books, last updated about 2018. Gutendex was mostly down (503s).
- Read cyanheads/gutenberg-mcp-server#1 (Gutenberg's terms: automated access only through mirrors). Details in README "For later".

## 2026-12-07 — end of execution

- When a program finishes, the running piece stops glowing (`glow(null)` in `stepOnce`), and the transcript view ends with "end of execution" centered on a solid horizontal rule (flex row with `::before` / `::after` borders, not hyphens).
- Only on finishing ("done"), not on an error or an edit. Not checked in a browser yet: starting a local web server was refused by the permission check; `node --check` passes.

## 2026-12-07 — a new reasoning test problem

- The original test problems' texts (five chairs, train timetable) were never written down and couldn't be found. Wrote a new five-chairs seating puzzle for Jim, in README "Reasoning". A brute-force check over all 120 seatings found exactly one answer, and dropping any one clue gives more than one.

## 2026-12-07 — no reasoning pieces

- Removed "begin reasoning", "continue reasoning", and "end reasoning" (Jim: a reasoning loop can use system prompts). `upgradeProgram()` turns them into "append system prompt" with the same text, so old saves still load. Their default texts are kept in README "Reasoning".
- Consequence: they were user messages, which reset the 10-completion cost rule; system prompts don't. A reasoning turn now has 10 completions in all, so its guard has to be "or 8 times" or less. Not changed: Jim's call.
- Not tested in a browser (no server) or with real models (no key here): `node --check` only. The earlier reasoning tests all used user messages.

## 2026-12-07 — system prompts reset the cost rule

- Jim: a system message counts the same as a user message for the 10-completion cost rule (`completionsSincePrompt()` in pieces.js). Reasoning loops can again be guarded with "or 10 times".
- A repeat { append system prompt → append LLM completion } with no condition is no longer stopped by the rule: it makes real calls until paused.
- `node --check` only; not run in a browser.

## 2026-12-07 — beginning of execution; the waiting input box pulses

- A run starts with "beginning of execution" at the top of the transcript view, the same kind of line as "end of execution" (`markLine()`; `clearTranscript()` empties the view; `renderTranscript` leaves the beginning line in place).
- While a piece waits for the user, the input box's ring pulses like the running piece's, until a click in the box or any input; then it's steady. Every new question pulses again.
- `node --check` only; not run in a browser.

## 2026-12-07 — checkbox × centered

- Jim: the × in the checkboxes wasn't centered. It was a text character placed by its baseline, so its position depended on the font. Now it's an SVG path (two strokes, 9 px across, `stroke-width` 2.5, round caps) centered in the 18 px box; Blockly's character is kept hidden. `node --check` only; not seen in a browser.

## 2026-12-07 — if and if … else

- New pieces (Jim's spec): `if_then`, a C with a predicate notch on the right of its top arm, and `if_else`, an E with "if" on the top arm and "else" on the middle one. True runs the first mouth; false runs the second (if … else) or passes the transcript through (if). An empty predicate notch or mouth is "missing input!" in the jagged balloon.
- The predicate's `contains` slots get their messages from "last message" pieces above the if, lined up like a repeat's condition (stretched plugs, stems). Spine walks now stop at a C, for repeats too (the machine and the renderer agreed only that far anyway).
- Toolbox: "only last message" moved to the end of Append Messages; "Manipulate Transcripts" is now "Control Structures": repeat, if, if … else.
- The machine was tested in Node against fake blocks (17 checks, all pass). The rendering hasn't been seen: no local server allowed in this session.

## 2026-12-07 — checked in Chrome

- With a local server (`python3 -m http.server 8765 --bind 127.0.0.1`) and the Chrome DevTools MCP. The page reads `/OPENROUTER_API_KEY.txt` itself into localStorage, so the key never shows up in the conversation.
- Checked: if / if … else shapes and runs (both branches, also with real llama-3.3-70b); the predicate's plug alignment and a stem; error balloons at an empty predicate notch and an empty else mouth; beginning / end of execution lines and no glow at the end; the input box pulses, and stops on a click or on typing; the checkbox's × is centered to the pixel. No console errors.
- "else" is now centered on its bar (it was centered below the slot's notch, 3 px low), left-aligned with "if" (it already was: both 12 px from the edge).

## 2026-12-07 — colors

- "append tool result" is #a4a1ff (`COLORS.dispatch`), "only last message" #ffa1c5 (new `COLORS.scope`), both with dark labels (Jim). Checked in Chrome.
- "append tool result" is #dcc9ff instead (Jim).
- And then #e8dbff (Jim).

## 2026-12-07 — "stopped because …"

- A run stopped by an edit ends with "stopped because the program was changed"; by an error while running, "stopped because of an error: <message>". Not after an error found before the start, nor after an edit once it's finished. An error with no piece now stops the glow too.
- Checked in Chrome: an edit while waiting for the user, a runtime error (`times` in an if's predicate), an edit after the end (no second line), a check error (no lines), and a long line wrapping.

## 2026-12-07 — wider left panel to begin with

- `PANEL_W` 300 → 360 px, so "stopped because the program was changed" fits on one line (238 px text in Helvetica Neue, 234 in Arial, + rules, gaps, padding = 326 px; + ~17 px for a Windows scrollbar). Checked in Chrome with the saved width cleared. A saved width still takes precedence.

## 2026-12-07 — the gutenberg tool

- New: `common/gutenberg.js` (+ `gutenberg-worker.js`), `lib/hyparquet/` (1.34.3, vendored), `TOOLS.gutenberg` in tools.js, async tool pieces, `raw()` results in toolcall.js. Details in README "The gutenberg tool".
- Found while planning: R2's HEAD had no CORS header and Range preflights got 403; Jim changed the bucket's CORS policy (GET + HEAD, Range, exposed Content-Length/Content-Range/ETag), rechecked with curl and Chrome. Books are stored with `Content-Encoding: br`, so the browser decompresses them; `DecompressionStream("brotli")` isn't in Chrome 158.
- Checked: Node tests (normalization, sentence windows, merging, errors, the real catalog); Chrome (3.61 MB for the catalog in 5 requests, the memory cache, the regex timeout); a real llama-3.3-70b tool loop in dev-test quoting Alice verbatim. The prompt's first example (from Alice) let the model skip searching; it's from Pride and Prejudice now.

## 2026-12-07 — `length`; the shortest gutenberg system prompt

- The fourth argument is `length` now (Jim: a narrower piece), in the library, its error message, `GUTENBERG_PROMPT`, and the piece's label.
- Measured the shortest system prompt that works with llama-3.3-70b (six questions, ~300 runs): the best is 265 characters, 27/30; the full `GUTENBERG_PROMPT` (1389) gets 11/18. The sentence that matters is "If nothing matches, reply with only another call": without it, 0/18. Table and failure causes in README "The gutenberg tool". `GUTENBERG_PROMPT` itself isn't changed (Jim's call).
- Then `length` → `N` (Jim). The piece is 235 px wide. The prompt measurements above were made with `length`, not rerun.

## 2026-12-07 — cost rule: 100

- `MAX_UNANSWERED` 10 → 100 (Jim): "append LLM completion" stops calling the model after 100 completions with no user or system message since (tool results, ipython, don't reset it). A runaway loop without prompts now makes up to 100 paid calls before it goes quiet.

## 2026-12-08 — dragging and snapping: a usability tune-up

Jim: hard to grab pieces, click them together, or snap them apart; the snap preview flickers; it doesn't show the assembled shape; pieces jump after connecting. For a classroom, this has to be dependable. New `bot/drag.js` (details in README "Dragging and snapping").

- **Measured first**, with a drag harness in Chrome (DevTools MCP; real pointer events, one per frame; scripts in the session scratchpad, not kept): 18 drop scenarios (a piece onto a chain's top, under a producer, tall stacks into root / child / nested mouths and an else mouth, conditions into "until", tools into gaps, inserting into a chain, Booleans into not / and / an if's predicate, last message above an if).
- **Baseline:**
  - Every mouth (root repeat, child repeat, if … else's else) flickered on **every** frame while held still (20 of 20), and the drop didn't connect. The cause: the marker made the mouth taller, which moved its slot out of the 28-unit snap radius, so the preview went away, the mouth shrank, and so on.
  - Pieces jumped on or after the drop: 46 (tool gap, `tidy()` a tick later), 53–89 (a condition or Boolean whose marker lacked its inner pieces), 81–116 (inserting a stack: the marker was one piece), 5.7 (dropping under a producer moved the producer).
  - Blockly's bump moved pieces that were already there by 83–101 units when a piece was dropped near them without connecting.
  - A piece out of the toolbox drifted from the pointer (19 units for a point 150 in).
- **Changes:**
  - Snap radius 48 (at least 38 screen px), kept up to 1.4× (hysteresis), preference 16.
  - A custom previewer: the marker is the whole dragged stack, all of it drawn; it takes the marker out without Blockly's heal, which had left the copy's upper pieces in the mouth.
  - Anchoring of the target connection during the preview (no events) and after the drop (move events in the drop's group).
  - Taking a piece out anchors the slot it left.
  - "Append tool result" draws its trailing gap early.
  - Bumping only moves a just-dropped, unconnected piece.
  - A piece out of the toolbox stays under the pointer.
- **After:**
  - All 21 drop scenarios (plus hooks into "until" and an "or", and a last message into a repeat with a condition): 0 toggles while held, all connect, the target connection moves 0, nothing moves between the last preview frame and 600 ms after the drop, undo and redo exact.
  - The same at zoom 0.5, with offsets of about 30, and with 4-frame swipes; 1.5 too, except scenarios whose pieces were off screen (a harness limit).
  - Sweeping through each target and out: one on, one off (4 for and / or: both gaps).
  - 5 take-out scenarios: the slot moves 0, undo / redo exact.
  - Toolbox drag-out: the grabbed point stays exactly under the pointer, one undo step.
  - Typing that grows a piece inside a chain: the editor stays on its field, nothing else moves.
  - A real ▶ run of a program built by dragging. No console errors.
- **Jim (during this work):** a C mustn't close around a chain without an empty slot at its top (his screenshot: a repeat around START → user input → LLM); "the shapes of connectors and their ability to snap together is isomorphic to type-correctness". `DragChecker` now refuses: a chain whose top has no empty slot going into a mouth or gap (also when the C is the one dragged), and a piece without a top slot going onto the top of a chain that's in a mouth. Checked in Chrome: those three are refused; a repeat around an open chain, and START on a free chain, still connect. Old saves with such a body still load (only drags are checked), and the machine still ignores the binding there.
- **Rule chosen (Claude; for Jim to confirm):** the slot that's dropped on stays put, so a root repeat that takes a tall stack grows **upward** (its top and what's above it move up), as child pieces already did.

## 2026-12-08 — second outputs fit as their shapes say

Jim: an "append tool result" couldn't go into an "or", and above an if its hook didn't reach the predicate. Claude listed the other mismatches between shapes and what snaps; Jim chose all but two: the spine stays stopped at a C, and an unhooked tool result's plain message stays an error. He added: "last message" and "contains" have Message connectors that should fit by themselves.

- **One pairing model** (`feedSpine()`, `hookPairs()` in pieces.js), used by the renderer and the machine. It applies on the spine that feeds a C's condition (a repeat's body, the pieces above an if): square plugs pair with the condition's square slots, and hooks with its empty Boolean slots, both from the bottom up and left to right, or the first hook with the empty notch.
  - Before, hooks were only for the last piece in a repeat's mouth.
  - Now there are hooks into an if's predicate (and into its empty notch), and hooks from higher up a spine, with a stem down past the pieces below.
  - Machine: `hookIn(k)`, `hookSpine` / `predHooks`, `node.hooked`, `node.hookPred`. `hookTarget()` is gone.
- **`times`** doesn't snap where it would end up in an if's predicate (directly, or in a not / and / or).
- **Second outputs snap** (`virtualCandidates()` in drag.js): each one is offered as the real connection that makes the pairing (into the mouth / onto the if's top, above the pieces already paired; or the condition into its notch or empty slot), with its distance measured from where its partner was when it was offered.
- Checked in Chrome:
  - All 21 earlier drop scenarios still pass. `ifPred` now uses `or(contains, contains)`: with `times` in it, it's refused, as it should be.
  - 10 second-output scenarios: right connection, no flicker, no jumps, undo / redo exact.
  - The drawings: a hook into an if … else's notch, and a hook stem past a "last message" into an `or`.
  - `times`: refused in an if's predicate, in an `or` there, and in a `not` there; accepted in "until", in an `or` there, and in a loose `or`.
  - Real runs without an LLM (a system prompt plays the model):
    - A tool result above an if … else with its hook in the notch: "hello" → THEN; "[time()]" → RESULT, then ELSE.
    - A repeat whose body is tool result → last message, with `or(3 times, <hook>)`: "hello" stops at once; "[time()]" runs 3 times.
  - No console errors.

## 2026-12-08 — hooks in previews and highlights; nested repeats; a shaking preview

Jim found three problems:
- **The preview and the yellow outline left out the hook** (onto an if, into "until"). Stems and hooks are drawn by their C, not their piece. Now the C records their outlines by piece: a marker's is drawn like the marker (grey), and the highlights include them. Checked in Chrome: the grey preview's hook goes into the if's notch and into "until"; the selected tool result's outline goes down into the notch.
- **A repeat couldn't go into a repeat's mouth** when its "until" had `times`. The new `times` check took every slot on a C, the mouth included, for a predicate. Now it's only for Boolean connections, and only the if's predicate notch counts.
- **The program shook** while "append user input" was dragged down through an if in a repeat. Two previews (the if's top slot, its mouth) took turns every frame, and the program jumped between y = 115 and 178. The new target was measured in the shape the old preview had given the program. Now the old preview is taken out and the program drawn without it first.
  - Measured: 8–11 alternations per pass before; 0 reversals after (A → B → A while holding still), in 9 configurations: an if in a repeat, empty or not, if … else, a repeat in a repeat, and a tall stack, a tool result, and a last message dragged through.
- All the earlier scenarios pass (21 drops, 10 second-output snaps, 5 take-outs). No console errors.

## 2026-12-08 — hooks and stems in their pieces' outlines

- Jim: the yellow outline of a hooked "append tool result" had a line across the hook, where the piece's own bottom edge was (onto an if, into "until").
- Now a paired piece draws its hook, or its square plug's stem, as part of its own outline, down to its slot. The C gives it the length (`dfDrop`) and no longer draws stems or hooks itself. Last round's additions are gone: outlines by piece, the marker style for stems, the highlight extras in ui.js.
- Checked in Chrome:
  - Selected tool results with continuous outlines (onto an if, into "until", past a "last message" into an `or`).
  - A "last message" stem past another one into a second `contains`.
  - The grey preview with its hook.
  - All the scenarios (21 drops, 10 second-output snaps, 5 take-outs) pass. No console errors.

## 2026-12-08 — "last message" gone; "last message contains"; colors; empty conversations

Jim's changes:
- **"last message" is removed.** "contains" is now "last message contains" (two rows, then the checkboxes) with no slot on top. It looks into the transcript of the condition it's in, the way "times" looks at its repeat: in "until", the transcript after that time around; in an if's predicate, the one going into the if. It searches the last assistant message only.
  - Dropped: testing user or system messages, and choosing which message.
  - With it went all the square-plug machinery: Message plugs and slots, `fromAbove`, their pairing, stretching, stems, snapping, and the "fromAbove" error site. Hooks keep the spine machinery (`hooksFrom()`, `feedSpine()`, `hookPairs()`).
  - `upgradeProgram()` splices "last message" out of old saves.
- **Colors:** "times" is the stopping-condition light blue too (#d0eff6, `COLORS.stop`, was `COLORS.message`). "append system prompt" is #ffffbf (was #fff3cc), and so are the system balloons in the transcript view.
- **An LLM completion with an empty transcript** (right after START) got "OpenRouter: Input required: specify "prompt" or "messages"". OpenRouter refuses `messages: []` (checked with curl). `chat()` now sends one empty system message instead; checked on all four `MODELS` (all answer).

Checked in Chrome:
- All drag scenarios: 19 drops (the ones with "last message" rewritten or dropped), 4 hook snaps, 5 take-outs.
- Screenshots: the toolbox, and the new piece in "until" and in a predicate.
- Old saves upgrade: chain, root, alone, on top.
- Real llama-3.3-70b runs:
  - A completion right after START.
  - A repeat until "YES" stops at once.
  - Only the assistant message is searched (a system prompt with "yes", the reply "no" → else).
  - No assistant message → false.
- No console errors.

## 2026-12-08 — no selection; a steady execution pointer; widget borders; a native model menu

Jim's changes, all checked in Chrome:
- **Pieces aren't shown selected.** Our yellow outline of the selection is gone, and so is Blockly's own 3 px orange outline (`.blocklySelected`). The orange stays while a piece is dragged (Jim, mid-change).
  - The keys that act on the selection are off (delete, cut, copy, paste, duplicate, disconnect, move): with nothing shown selected, Backspace would delete the piece last clicked. Checked: Backspace and Delete after a click leave the piece.
- **The running piece** has the steady yellow outline that selection had (it pulsed white–yellow). The input box waiting for the user has a steady yellow ring (it pulsed until clicked).
- **Widgets** get a thin #8c8c8c border: the system prompt's text box, the counter, the contains text box, the model drop-down, the temperature.
- **The system balloon** in the transcript view: the block's yellow (#ffffbf, already) and now the blocks' grey outline (it was tan, #d8c68c).
- **The model drop-down** opens the browser's own menu in place: an invisible `<select>` over the box, and `showPicker()`.
  - Checked with a trusted click: the select opens, Blockly's pop-up doesn't, choosing sets the model, and one undo restores it.
  - Fixed on the way: removing the select inside its own change event fired its blur, which removed it again and threw, before the value was set. Now the value is set first, and the select is removed once, after the event.
  - The native menu itself can't be seen in page screenshots.
- Correction (Jim): the widget borders didn't show. Blockly's own rule (`.dataflow-renderer.dataflow-theme .blocklyEditableField > rect { stroke: none }`, and its white hover border) was more specific than ours. Now ours is more specific. The computed stroke is #8c8c8c, 1 px on the system prompt's text box, the counter, the contains text box, the model drop-down, and the temperature; checkboxes are unchanged; also checked in a screenshot. (Last time only a screenshot was looked at, not the computed style.)
- The input box's ring while it waits for the user is the user's blue (#1f7aec: the send button, "append user input", the user's balloons), not yellow (Jim). So is its border when it has the focus (it was `--accent`, #1155cc). The dark halo is gone (it was there for the yellow on white).
- "last message contains" is the piece's label, on one line, and the text box is alone on the row below, at least as wide as the label (`fitRows`, was `fitBelow`: the rows below only). Jim. Checked in Chrome: on the workspace, in the toolbox, in an `or`, and with long text, which wraps at 480 px.

## 2026-12-09 — the count tool

Jim asked for a tool `[count(word='strawberry', letter='r')]`, after `calculate` and before `gutenberg`.
- `count` in `TOOLS` (bot/tools.js), between `calculator` and `gutenberg`. The toolbox's Tools section and the tool pieces come from `TOOLS` in key order, so the piece `tool_count` ("count(word, letter)") sits between them.
- It ignores case ('Strawberry', 'R' → 3) and counts characters by code point. Errors: a missing, extra, or non-string argument, and a `letter` that isn't exactly one character.
- Checked in Node through `toolCall()` + `TOOLS.count.run`: strawberry/r → 3, Strawberry/R → 3, empty word → 0, and each error. Not yet checked in the browser or with a real LLM.

## 2026-12-09 — count takes a regex

Jim: `count(word, letter)` → `count(word, regex)`, with the same regex matching as gutenberg.
- `TOOLS.count.run` (bot/tools.js) calls `regexSpans(word, regex)` from common/gutenberg.js and returns the number of spans. So it's the same algorithm: JavaScript regex, flags `gu`, case-sensitive, non-overlapping matches, empty matches skipped, run in gutenberg's worker with its time limit (directly, in Node). It's async now.
- So the case-insensitivity of the first version is gone: 'Strawberry' with regex='R' → 0 (use `[rR]`).
- Same argument checks as gutenberg: an empty regex, and an invalid one (`invalid regex: …`, checked before the worker).
- Checked in Node through `toolCall()`: strawberry/r → 3, strawberry/rr → 1, banana/ana → 1 (non-overlapping), banana/a* → 3 (empty matches skipped), `\bw` in "hello world" → 1, and each error. Not yet checked in the browser (where it goes through the worker) or with a real LLM.

## 2026-12-09 — count's `word` is `string`

Jim: `count(word, regex)` → `count(string, regex)`, since it doesn't have to be a single word. Only the name changed (signature, checks, messages). `word=` is now an unexpected argument. Rechecked in Node, same cases as before.

## 2026-12-09 — why llama-3.3-70b says strawberry has 2 r's despite `RESULT: 3`

Jim's bot: START → system prompt ("You have a case-insensitive letter-counting tool … Trust the tool result: it's more accurate than you.") → repeat { user input → only last message { repeat { LLM completion (llama-3.3-70b, temperature 0.7) → append tool result [count] } } }. Asked `How many times does the letter R appear in "strawberry"?`, it always answers 2.
- **Reproduced in Chrome** (DevTools MCP, the page on localhost:8000, the program loaded as JSON, fetch wrapped to log requests). The bot sends what it should: system, user, assistant `[count(string='strawberry', regex='r')]`, ipython `RESULT: 3`. The reply: "The letter R appears 2 times in the word "strawberry"."
- **Then probed OpenRouter directly** (Python, scripts in the session scratchpad, not kept; DeepInfra turbo unless noted; 3–4 samples each at 0.7). llama-3.3-70b ignores the tool result's content and answers from its own belief:
  - `RESULT: 3` → 2 (also on CoreWeave fp16, also with no system prompt or a plain one, also as a raw-token prompt through /completions, so it isn't the provider's template).
  - `RESULT: 7` → 2, as ipython and as a user message.
  - A false calculator `RESULT: 5` for 12345*6789 → "83810205" (the true value). **The earlier calculator check (log, 2026-12-03) only showed that the model can multiply these numbers itself.**
  - "Quote exactly what the tool returned" after `RESULT: 12345` or `RESULT: banana` → "The tool returned: 2". "Repeat the previous message verbatim" → the strawberry answer.
  - A string it can't know (`qkzxwqpqmvqtzqqhrq`, 7 q's): `RESULT: 7` → 7, but a false `RESULT: 11` → 6 or 7 (it counts itself). Mississippi, false `RESULT: 9` → 4.
  - Other formats: `{"result": 3}`, `{"output": 3}`, "Result: 3", "The count tool returned 3." → 2. A bare `3` → 3, but a bare false `7` → 2 and `11` (random string) → 11 only 1 time in 3, so that's agreement, not reading.
  - A user message "The tool says the answer is 3. Please answer the question using it." → 3; with 7 → it argues back ("does not appear 7 times"). So it isn't reading the tool message; the instruction just tipped it to an answer it half-believes.
  - **qwen-2.5-72b (DeepInfra) and gemma-3-27b (Parasail) answer 3** from the same `RESULT: 3`. (Gemma's later calls got an HTTP 422, and role `tool` an HTTP 400; not pursued.)
- Not tried: llama-3.1-8b, other llama-3.3 providers, the system prompt asking it to quote the result before answering.

## 2026-12-09 — the count tool is removed

Jim: no strawberry exercise (too much to explain), so `count` is gone from `TOOLS` (bot/tools.js; it was committed as 23c121e). Its finding about llama-3.3-70b ignoring tool results stays in the README.
- Saves with a `tool_count` piece (Jim's bot has one) would have failed to load ("couldn't load all of this program"). `upgradeProgram()` (pieces.js) now drops any `tool_<name>` piece whose tool isn't in `TOOLS`, and for a piece with gaps ("append tool result") renumbers the remaining tools from TOOL0 and sets `extraState.gaps` to their number + 1, so there's still exactly one empty gap. (On load, events are off, so `tidy()` doesn't fix it.)
- Checked in Chrome: the tab's saved bot with count loads, without it; the toolbox lists time, calculator, gutenberg; a save with gaps count / calculator / time (gaps 4) upgrades to calculator / time / empty and loads like that.
- Not done: Llama 3.2 3B on OpenRouter (only Parasail serves it, and it answered every call with 429 "temporarily rate-limited upstream" for over 10 minutes). llama-3.1-70b's only provider, Amazon Bedrock, refuses a conversation that doesn't end with a user message, so it can't be used for tool calls.

## 2026-12-09 — day1–day4: the tutorial apps and worksheets

Jim's spec (one directory per day, worksheets in README.md with links to GitHub Pages, shared code outside the directories), with three choices he made in planning: Day 2's tag buttons type «user» / «assistant» and a missing ∎ is added when sending; Day 3's chat page greys out (and doesn't send) the system prompt when "Use Project Gutenberg" is off, and toggling it starts a new conversation; block programs are shared by days 2–4. Mid-planning he added a Day 2 problem: rewrite the chatbot's history so that later answers depend on the change.
- **Code** (details in README "The day pages"): `common/completion.{js,css}` (completion-test's page, parameterized: modes, tokens, switch position, base opt-in; completion-test now uses it); `closeTurns()` in openrouter.js; `bot/page.js`, `bot/keydialog.js`, `bot/transcript.css` (split out of bot.css and ui.js so the chat page can share them); `start()`'s `uiKey` and `simple` ("Show all"); the `repeat_forever` piece; `DAY2_PIECES` / `DAY3_PIECES`; `bot/chat.{js,css}` and `runToolCall()` in toolcall.js; `SEND_ICON` moved to transcript.js; a stopped message can say why (`stopped: "you stopped it"`).
- **The gutenberg tool is case-insensitive now** (Jim's Day 3 prompt says it is) **and multiline** (`gimu`), so `^`/`$` match paragraph edges; GUTENBERG_PROMPT says case-insensitive. `DAY3_GUTENBERG_PROMPT` is the tested shorter version of Jim's prompt.
- **Experiments** (OpenRouter, Python/Node harnesses in the session scratchpad, not kept; results in README "Day 2 experiments" and "The gutenberg tool"): the no-tags example (`My questions:` + a question: more questions 30/30, with tags an answer 30/30), history rewriting (a three-word rule 20/20; false facts corrected 20/20), Day 3 questions and prompts (three questions, 0–1/5 → 7–8/8; the shorter prompt is as good on llama and much better on qwen and gemma), time/calculator (Jim's prompt 20/20 on llama).
- **Checked in Chrome** (DevTools MCP, local server): day1 (no switch, tokens, or key; completes through `?endpoint=` and a fake server; the no-WebGPU dialog); day2/instruct-llm (instruct by default, no model download; base asks, cancel goes back, load it starts loading; tag buttons; the prompt sent has <|eot_id|> before each header; ∎ appended); day2/build-a-bot (four flat pieces; Show all → the sections, without repeat_forever; a basic chatbot with repeat_forever ran two turns with real llama-3.3-70b); day3/chatbot (unchecked: greyed prompt, only user messages sent; checked: the Hardy question → a call → the green result → a quoted answer; stop mid-reply); day3/build-a-bot (the tools toolbox; Jim's screenshot bot with time and calculator answered 48271 × 9137 and the time in Chicago); day4 (all pieces, no checkbox); programs shared between the day pages; completion-test and dev-test unchanged in use. No console errors (except the expected Gutenberg 404s for audio books and the no-WebGPU message).
- **Day 4** (README "Reasoning", "Day 4's prompts and problem"): Jim's three prompts kept as given. No test problem met all three criteria; the worksheet uses 58 × 67 × 13 (9/20 right without reasoning, 10/12 with, under 20 s) and, for opt-in, 4837 × 2963 too. Rejected: a calendar puzzle, letter counting, larger products, a six-person line puzzle (each fails with reasoning too), and several that were too easy. An end-to-end run of the reasoning bot in day4 (repeat forever { user input → only last message { … } }) worked, and answered 50,578 (wrong) that time.
- Not done: Jim's own review of the worksheets' wording; a check that GitHub Pages serves the new directories (it builds `main` /, legacy Jekyll; no Liquid syntax in the Markdown).

## 2026-12-09 — toolbox tabs; chat page controls

Jim:
- The "Show all" checkbox (and the rule under it) is gone. Instead, the left panel has the tabs **Toolbox** (the simple list), **Full Toolbox**, and **Transcript** on Days 2 and 3, and **Full Toolbox** and **Transcript** on Day 4 (and dev-test). `useToolbox()` in ui.js swaps the flyout's contents. Checked in Chrome: 9 pieces / 16 pieces on Day 3, Day 4's two tabs, the scroll strip shown on both toolbox tabs.
- The chat page:
  - The system prompt isn't shown at all when the tool is off.
  - The checkbox is "Project Gutenberg tool", styled like the other controls (no green border, no big font).
  - "new conversation" is **restart**, highlighted like the completion pages' "complete".
  - The input box has no placeholder. It has the blue ring when it's the user's turn, and it's grey and disabled during the chatbot's turn, as in the block pages.
  - Checked in Chrome: hidden prompt when off and shown when on; during a turn the box was disabled and grey (rgb 232); after it, the ring and the focus were back.
- Worksheets (Days 2–4) and the README notes say the same now.

## 2026-12-09 — chat header centered; four-factor products for Day 4

- Day 3 chat page: the header's controls are centered (`justify-content: center`).
- Jim asked about products of four one- or two-digit numbers for the Day 4 problem. Tested six (README "Day 4's prompts and problem"): the easy ones are right with or without reasoning, and the hard ones are worse with it (the one hard multiplication fails the same way in a step). The opt-in prompt mostly doesn't trigger for them. The worksheet still uses 58 × 67 × 13.

## 2026-12-09 — more Day 4 candidates: five chairs, multi-hop facts, trick problems

Jim suggested the five-chairs puzzle (it often works for him, but slowly), multi-hop factual questions, and trick word problems. Results in README "Day 4's prompts and problem". The five chairs: 9/10 without reasoning, 8/8 with, 43–123 s; capping at 5 steps didn't make it faster. Added to Problem 1 as a second problem. Multi-hop facts and trick problems: llama-3.3-70b gets them right without reasoning. The goat crossing gets worse with reasoning (8/10 → 3/8), so Problem 3 has it as "does reasoning always help?". Graded by a judge model (spot-checked), since a regex grader misread "Ana, Cal, Ben, Eli, Dee".

## 2026-12-10 — lectures, Day 1 demos, HTML worksheets, dev-view.sh, Pages workflow

Jim's spec: lecture skeletons `dayN/lecture.html` (Day 1: most of ai-in-5-demos' index.html, up to and not including the few-shot demo, which is the students' Day 1 exercise, with every demo he'll use inline; Days 2–4: very short, still images of the transcript cartoons); the demos' code in `day1/demos/`, copied from FOR-REFERENCE/ai-in-5-demos (the translation demo from its `jpivarski-long-distance-gender-agreement-example` branch); `./dev-view.sh` in place of serve-live.py; worksheets as HTML pages edited as Markdown, converted when deploying (he switched Pages to GitHub Actions), with textbook-style problems whose checkboxes grey them out and are saved in localStorage. Demo changes he asked for: the adaptive image without the loss number, the loss plot, and the "Kansas City Confidential" credit, with bigger images; the embedding demo walks to a clicked word (add its neighbors, then ease everything to the new layout); verb classes in three stages (table; + colors and key; + rule and class names). Decided in planning: worksheets renamed README.md → worksheet.md; a problem is a heading starting "Problem" (optional section number before it) and ends at a heading of the same or higher level or at a `---`, which isn't drawn then; the four worksheets converted with minimal edits. Images moved from day1/img to day2–4/img (basic-chatbot; tool-web-search; tool-reasoning, tool-agent, redstone).

Details in README "Lectures and worksheets". Checked in Chrome (DevTools MCP, dev-view on a local port): every demo slide loads with no console errors, ← / → pass from demos to Reveal; the seawater plots; the adaptive image's layout and optimize; verb classes 1 → 2 → 3 by → with the rotated verbs kept; the embedding walk (frames captured during it: new lines fade in, then a smooth move, orientation kept; 17 ms median frame), a walk from an expression, typing afterwards, and typed lookups identical to the original's; translation's four gender examples (il/elle right in all four); Days 2–4 images; worksheet checkboxes surviving a reload, live reload keeping the scroll position and the slide. Bug found and fixed on the way: `Stage.COLORS` has 3-digit hex colors, which the walk's color mixing didn't parse. The workflow YAML parses; it hasn't run (Jim pushes). `.gitignore`: FOR-REFERENCE/, */worksheet.html.

## 2026-12-10 (later): the speaker view jumped to the front on every save

With the speaker view open (S), every save in `./dev-view.sh` brought the speaker window to the front, showing the slide it was opened on. Its two preview frames are full copies of the deck (`lecture.html?receiver…`). Each one reloaded with the dev-view script, and `focusSlide` then called `window.focus()`, which raises the speaker window. The previews also came back at their first URL's slide, because they run with `history=false`. Fixes:
- `common/lecture.js`: in a preview (`?receiver`), skip `focusSlide`, the warm-up, and the hold-R frame. This also keeps the previews from running the TF warm-up during the talk.
- `tools/dev-view.py`: a preview writes its slide into its URL hash before reloading.

Not changed: demos on a slide still run in the previews as well, so in the speaker view a TF demo or the translation demo runs three times.

Then removed (Jim never uses speaker notes): `lib/reveal/plugin/notes.js`, its script tags in Days 2–4, the plugin in `common/lecture.js`, and both speaker-view workarounds above. Day 1's tag and the two comment lines about S were left for Jim, who had unsaved edits to `day1/lecture.html` open. The reference talk (index.html with serve-live.py) had the same mechanism: the notes plugin, `window.focus()` in focusSlide, and the reload script served to `/index.html?receiver…`. So it would have done the same with a speaker window open.

## 2026-12-14 — Day 2 lecture: the Day 1 base-LLM page as the last slide

Jim: a base-LLM app at the end of day2/lecture.html, embedded like the other demos, exactly as the students saw it on Day 1 (no presets), with its model loading before the slide is reached, and serve-llm.sh's server if the browser can't run it. Details in README "Lectures and worksheets".
- The slide embeds `../day1/index.html` itself. The lecture loads `common/llm-host.js` and starts it 3 s in (like translator-host.js on Day 1); completion.js's `getLLM()` borrows `window.parent.LLMHost`. `common/lecture.js`'s hold-R line shows the base-LLM's phase.
- Checked in Chrome (DevTools MCP, Jim's dev-view on :8000, serve-llm.sh's Llama-2-13B on :8080; this Linux Chrome has no WebGPU): the lecture's host failed preflight; on the last slide the page used the lecture's host (no own `LLMHost`), found :8080, had no dialog, had the keyboard, and completed "The capital of France is" through llama-server. With a stand-in engine defined in the lecture's window (state ready), the page streamed from it across windows (prompt with `<|begin_of_text|>`, `<|end_of_text|>` → blank line) and removed its listener when the slide was left. day1/index.html alone still loads its own host. Not checked: the real in-browser model in the lecture (needs WebGPU).

## 2026-12-14 — prompts that show the base-LLM isn't instruction-tuned (Llama-2-13B, serve-llm.sh)

Jim asked for examples for the Day 2 lecture's base-LLM slide, using his serve-llm.sh server (Llama-2-13B Q4_K_M on :8080). The page's settings (temperature 0.5, top_p 1, top_k 0, min_p 0), max 60 tokens, 5 runs per prompt, judged by eye (script in the session scratchpad, not kept).
- `Write a haiku about the ocean.\n`: no haiku 5/5; a list of more writing prompts 3/5, a homework/forum assignment 2/5.
- `List three fruits.\n`: no fruits 5/5; more "List three vegetables. / meats. / …" 4/5.
- `Can you help me write a short email to my boss asking for Friday off?\n`: no email 5/5; it goes on as the person asking (a wedding, a funeral, a project due), sometimes restating the question.
- `Translate into French: I love cheese.\n`: a correct translation 0/5 ("Je t'aime", repeats, "Translate into Italian/Spanish/…").
- `Please answer in one word: what color is the sky?\n`: one word 0/5 (blog-style "The sky is not blue.").
- `Explain photosynthesis to a five-year-old.\n`: a blog post, a news story, a "posted in Uncategorized" footer.
- `Hi! How are you today?\n`: a blog post or a dialogue loop, never a reply to the reader.
- `What is the capital of France?` (with or without `\n`): usually says Paris, inside a quiz page or a list of other questions, so it's a weaker example.
Not tested: Llama-3.2-3B base (the in-browser model). Jim uses the :8080 server.

## 2026-12-14 — serve-llm.sh serves the browser's model; base-vs-instruct examples

Jim: serve-llm.sh should serve exactly the LLM the browser runs; then find autocomplete examples that any instruct model would handle very differently, and the temperature range for them. Details in README "Base model loading (day1)" and "Base vs instruct: autocomplete examples".
- `tools/mlc-to-gguf.py` repacks the browser's q4f16_1 weights into a Q4_0 GGUF without loss (verified; see README). `serve-llm.sh` defaults to it (`browser`), builds it once into `~/.cache/build-a-bot/`, and takes `PORT=` and extra llama-server arguments. The build path ran end to end (download, convert, delete the downloads: 1731 MB GGUF).
- **Not run as a server**: Jim's `mamba update --all` (2026-12-14 10:10) upgraded conda-forge llama.cpp 12418 → 12767, which needs libssl.so.4 / libcrypto.so.4, but openssl stayed 3.6.5, so `llama-server` doesn't start ("libssl.so.4: cannot open shared object file"). Downloading an upstream llama.cpp binary to test with was not allowed in this session. The examples were found with the same weights in PyTorch instead (f16, GPU).
- Earlier the same day, on Llama-2-13B (serve-llm.sh llama2, then running): ten instruction prompts × 5 at T 0.5; the base behaviour was clear.
- Instruct comparison: llama-3.3-70b-instruct via OpenRouter (the page's raw route, BOS, providers pinned), ~840 short calls. Scripts in the session scratchpad, not kept.

## 2026-12-14 — Day 2 lecture: the instruct-LLM page as the last slide

Jim: the Day 2 instruct-LLM page embedded at the end of day2/lecture.html (he had moved the Day 1 page's slide to after the temperature slide). `<section data-background-iframe="instruct-llm/index.html">`; the lecture's llm-host comment now covers both pages.
- Checked in Chrome (DevTools MCP, dev-view :8000; Jim's serve-llm.sh now running the browser's model on :8080, llama-server fixed): slide 11 of 11; instruct by default with «user»/«assistant»; key dialog in a fresh profile, then a tagged one-word question → "Blue.∎". base-LLM → the opt-in question → load it → the lecture's host (no own LLMHost; it fails here, no WebGPU) → :8080 → greedy "What color is the grass? What color is the sun? …". So both embedded pages share the lecture's one base model.
- serve-llm.sh's model, greedy, gives exactly the PyTorch copy's text for "The capital of France is" and the one-word prompt (20 tokens each).

## 2026-12-14 — Day 2's Toolbox without "append system prompt"

Jim: remove "append system prompt" from Day 2's Toolbox tab; it stays in the Full Toolbox. `DAY2_PIECES` (bot/pieces.js, used only by day2/build-a-bot) is now user input, LLM completion, repeat. Checked in Chrome: Toolbox = those three; Full Toolbox has all 16 pieces, system prompt first; the piece still works on the page (saved bots that have it load), no console messages.
- day2/worksheet.md still lists it under "The pieces" (from the Toolbox), says the Full Toolbox isn't needed today, and its problem asks for a system prompt: left for Jim.

## 2026-12-14 — Day 3 lecture: a text column beside the JPEG demo

On the "blurry JPEG" slide, the `.jpeg-demo` is wrapped in a `.jd-row` flex row (`align-items: center`, 60px gap) with a `.jd-text` column on its left (placeholder "HERE", for Jim to fill in). The column's last element has no bottom margin, so the text's center lines up exactly with the demo's (checked in Chrome: both at the same y). The demo keeps its 700px width; the text column takes the rest (~660px of the 1420px content width).

## 2026-12-15 — "append system prompt" back in Day 2's Toolbox

Jim changed his mind about the 2026-12-14 removal: `DAY2_PIECES` (bot/pieces.js) is again system prompt, user input, LLM completion, repeat, the same as before that change (the comment about it is gone too). Not checked in a browser.

## 2026-12-15 — worksheets: header links open in a new tab

Jim: the `## [...](...)` links at the top of each worksheet are the apps the students run alongside it, so they should open in a new tab. `tools/worksheet.py` sets `target="_blank" rel="noopener"` on every link inside a heading, at parse time, so the Pages build and dev-view both get it. Checked by rendering all four worksheets: the six header links have it, no other link does. Not checked in a browser.

## 2026-12-15 — worksheets: app-link headings without the top margin

Jim: header links shouldn't have h2's 38px top margin (Days 2 and 3 have a pair of them under "Two apps today:"); other headings keep theirs. tools/worksheet.py gives a heading with a link `class="app-link"`, and common/worksheet.css sets `.app-link { margin-top: 0; }`, so the gap above is the previous element's bottom margin (14px after a paragraph, 10px after the first link heading). Checked: all six header links have the class, no other heading has one, and dev-view serves it. Not looked at in a browser.
- tools/__pycache__/worksheet.cpython-312.pyc is tracked in git, and it gets rewritten whenever worksheet.py is imported (by dev-view too); restored each time, left for Jim.

## 2026-12-15 — worksheets: more space above `# ...` headings

Jim: the `# ...` headings need more margin above them. common/worksheet.css: h1's top margin is 56px (was 0); the page's title (`main > h1:first-child`) keeps 0. The old `hr + h1 { margin-top: 0 }` is gone: an hr's 36px bottom margin collapses into the h1's 56px. Measured in Chrome (dev-view :8000) on all four worksheets: every h1 after the title is 56px below the element before it (a paragraph, an hr, or a problem box whose closing --- isn't drawn), and titles have 0.

## 2026-12-15 — Day 2 instruct page: a ∎ button, no automatic ∎, green user turns

Jim: the page should send exactly what's in the box (no automatic ∎ before a header) and show what comes back; a ∎ button beside a narrower «user» (the two exactly as wide as «assistant», 3 px apart, the same as the gap between the rows); a user turn green only when it's ended by ∎, black otherwise. Asked about whitespace: he chose to keep toTokens's tidying (exactly `\n\n` after », nothing after ∎), the trimmed leading whitespace of a reply, and the line break after the model's ∎.
- `closeTurns` removed (bot/openrouter.js; only common/completion.js used it). The tag buttons: «user» 127 px at TOK_X, ∎ 60 px at TOK_X + 130 (an ordinary .tokbtn, 26 px), «assistant» 190 px below. The buttons' table now has x offsets instead of columns; completion-test's « » ∎ are where they were (800/863/800).
- `paintTokens`: a new `user` highlight (#1f8a3c in completion.css) for a «user» turn's text when the character after it is ∎.
- Checked in Chrome (dev-view :8000, fetch stubbed, fake key): «user»Hi → sent `<|begin_of_text|><|start_header_id|>user<|end_header_id|>\n\nHi` (no eot), black; the stub's reply continues the user's turn, and with the model's ∎ after it that whole turn is green (correct by the rule). «user»Hi∎«assistant» → sent with `<|eot_id|>` and the assistant header; "Hi" green, the reply blue. No console messages. The worksheet's text (day2/worksheet.md: "You don't need to type ∎ yourself…") now disagrees with the page: left for Jim, who is editing the worksheets.

## 2026-12-15 — "This is my favorite" with and without <|begin_of_text|>

Jim asked whether an unadorned prompt continues differently without the BOS that bot/openrouter.js prepends for llama-3.3-70b-instruct. Same route (raw /completions, DeepInfra/CoreWeave pinned), not streamed, 30 tokens; 3 runs at T 0 and 20 at T 0.5 each (script in the session scratchpad, not kept).
- OpenRouter's usage: 5 prompt tokens with BOS, 4 without, so neither provider adds a BOS itself (as found 2026-12-03).
- T 0: with BOS " time of year. The weather is finally starting to cool down… pumpkin spice" (3/3); without, " part of the book. The author's use of language is so vivid…" (3/3, last one diverging). So it does change the output.
- T 0.5: both are ordinary web-text continuations, never a reply. With BOS: the season 8/20, recipes 7/20. Without: books/songs/podcasts/episodes 8/20, the season 5/20, recipes 5/20, plus " kind of math problem! … ## Step 1: Understand the problem" (an instruct-tuning habit) 1/20. Different mixes, but 20 runs each is too few to call the differences in kind significant.

## 2026-12-15 — Day 4 worksheet: an example transcript of the reasoning loop

Jim asked for an illustrative transcript below the `HERE` line in day4/worksheet.md (he'll format it). Written by hand, not run: a $40 shirt, 25% off, 8% tax → $32.40, with each message's role and the piece that adds it: user, Begin reasoning, three steps (discount, tax, sum), a check, "END REASONING" alone (the repeat stops), End reasoning, the final answer. A different problem from the worksheet's test (58 × 67 × 13), so it doesn't give that one away.

## 2026-12-23 — Ocean model: temperature colors are the fitting demos' blue and orange

Jim asked for it. `day1/demos/demo0-space/map-common.js`: the scale is now `Stage.COLORS.blue` (−2 °C) → white (15 °C) → `Stage.COLORS.orange` (31 °C), replacing the seven-stop blue-to-dark-red one. Dots, model background, and color bar all use it; so do the float dots in `3-projections.html` (shared file). Checked the ocean model in Chrome with "show model" on. `../ai-in-5-demos` was not changed.

## 2026-12-23 — New Day 1 demo: ten logistic curves fitting points on a plane

`day1/demos/demo2-compression/3-logistic-2d.html`, a slide after "Parameterizing a function" (Jim had taken the adaptive-image slide out; it's also out of the TF warm-up, and the standalone nav arrows go to the new page instead). Jim's spec: a one-hidden-layer network, P(orange) = logistic(Σ₁₀ A logistic((x cos a + y sin a − x0)/w)); ten boxes in two columns, one color, zero line near the bottom, an "optimize" button in each; no loss number or plot; buttons new data, zero model, random model, optimize model. Jim's answers to questions: the direction is a fourth, optimized parameter (a slider along the bottom of each box, its full width = 360°), and the other three are dragged by handles on the curve.

My choices: box y-range and A are [−2, 6] (negative A is needed for blue: there's no output bias); zero model leaves the angles evenly spread (identical units would stay identical when optimized together); "soften/sharpen" is the width w (plane is [−5, 5]²); 500 points from a random model of the same form, rejected until both colors have ≥ 35% and it's mostly decisive; an optimization runs until "stop", another optimize button, or a drag.

Checked in Chrome (standalone, not inside the lecture): dragging all four controls; optimizing from the zero model, both all at once and round-robin, reaches cross-entropy 0.2–0.25 (from 0.69) on three datasets; no console messages.

## 2026-12-23 — Logistic-plane demo: now a regression; zero model centers the angles

Jim asked, for `3-logistic-2d.html`: zero model with all angle sliders centered; the angle knob like the other knobs (no arrow); full-size "optimize" buttons; data as continuous values 0–1 (blue–white–orange dots with dark rings, like the ocean model, no legend), so the fit is a regression. This replaces, from the entry above: categorical data, cross-entropy, and evenly spread angles.

My choices: loss is mean squared error; data = a random model of the same form + noise (sd 0.05, clipped to 0–1), chosen to have plenty of in-between values; the background is at full color strength, so a good fit matches the dots. With every unit identical, "optimize model" would move them in lockstep (checked in node: stuck at MSE 0.04–0.11), so when it starts, units that are identical to an earlier one get a small random nudge (sd 0.2); with that, about 0.002. Round-robin from the zero model needs no nudge (about 0.0025).

A full-size button can cover part of a curve or a handle when the curve is high at the far left of its box (large scale, shift below about −2.5).

## 2026-12-23 — A folding version of the xy → uv figure

Jim had added a "Transforming the data's space" slide with `day1/img/xy_to_uv.svg` (in place of the projections demo) and asked for a second figure with a smooth, non-bijective (folding) transformation. `day1/img/xy_to_uv_folded.svg`: the sheet doubles back over itself. Made by a script from the original's XML that changes only the right-hand grid lines and dots (same 30 points, computed from their left-hand positions); left plot, arrow, and u, v compass are untouched. I added it as the next slide. The script was a throwaway (not in the repo). Checked by rendering with rsvg-convert, not in the lecture.
