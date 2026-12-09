# build-a-bot

Browser-only applets for a four-day tutorial on how chatbots are built (following the lecture in [ai-in-5-demos](https://github.com/jpivarski-talks/ai-in-5-demos)).

Each day has a worksheet (its README) with links to its apps on GitHub Pages ([dsi-rse.github.io/build-a-bot](https://dsi-rse.github.io/build-a-bot/)):

- [`day1/`](day1/): a base LLM (Llama-3.2-3B, running in the browser with WebGPU) completes whatever text is in the box.
- [`day2/`](day2/): the same with an instruct LLM (Llama-3.3-70B through OpenRouter) and its chat tokens; then build-a-bot, a block language for building chatbots, with four pieces.
- [`day3/`](day3/): a chatbot with a Project Gutenberg search tool; then build-a-bot with tools.
- [`day4/`](day4/): build-a-bot with everything, for reasoning loops.

The code they share is outside these directories: `common/` (the completion pages, the in-browser base model, the Gutenberg tool), `bot/` (the block language, and the Day 3 chat page). `completion-test/` and `dev-test/` are the drafts the days were made from.

Serve the directory with any static web server, e.g. `python -m http.server 8000 --bind 127.0.0.1`, and open http://localhost:8000/.

## Credits

- Day 1 runs Llama-3.2-3B base in the browser with [WebLLM](https://github.com/mlc-ai/web-llm) (Apache 2.0, `lib/web-llm/LICENSE`), from [jpivarski/Llama-3.2-3B-base-q4f16_1-MLC](https://huggingface.co/jpivarski/Llama-3.2-3B-base-q4f16_1-MLC) (or [its 32-bit version](https://huggingface.co/jpivarski/Llama-3.2-3B-base-q4f32_1-MLC) on GPUs without 16-bit WebGPU).
- **Built with Llama.** Llama 3.2 is licensed under the Llama 3.2 Community License, Copyright © Meta Platforms, Inc. All Rights Reserved.
- The block editor is [Blockly](https://github.com/google/blockly) (Apache 2.0, `lib/blockly/LICENSE`), with its multiline text field plugin (`lib/blockly/LICENSE-field-multilineinput`).
