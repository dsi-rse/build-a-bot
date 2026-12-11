# build-a-bot

Browser-only applets for a four-day tutorial on how chatbots are built (following the lecture in [ai-in-5-demos](https://github.com/jpivarski-talks/ai-in-5-demos)).

Each day has a lecture (`dayN/lecture.html`, reveal.js slides) and a worksheet (`dayN/worksheet.md`, shown as `dayN/worksheet.html`) with links to its apps on GitHub Pages ([dsi-rse.github.io/build-a-bot](https://dsi-rse.github.io/build-a-bot/)):

- [`day1/`](day1/): the long lecture, with the demos from ai-in-5-demos in `day1/demos/`; then a base LLM (Llama-3.2-3B, running in the browser with WebGPU) completes whatever text is in the box.
- [`day2/`](day2/): the same with an instruct LLM (Llama-3.3-70B through OpenRouter) and its chat tokens; then build-a-bot, a block language for building chatbots, with four pieces.
- [`day3/`](day3/): a chatbot with a Project Gutenberg search tool; then build-a-bot with tools.
- [`day4/`](day4/): build-a-bot with everything, for reasoning loops.

The code they share is outside these directories: `common/` (the completion pages, the in-browser base model, the Gutenberg tool), `bot/` (the block language, and the Day 3 chat page). `completion-test/` and `dev-test/` are the drafts the days were made from.

To work on the lectures and worksheets, run `./dev-view.sh` (needs `pip install markdown-it-py`, or uv) and open http://localhost:8000/: the lectures and worksheets reload whenever a file is saved, and the worksheets are made from their Markdown on the fly. The apps work from any static web server too, e.g. `python -m http.server 8000 --bind 127.0.0.1`, except for the worksheets, which only exist as Markdown until they're built (`python3 tools/worksheet.py`).

The site is deployed by GitHub Actions (`.github/workflows/pages.yml`): on every push to `main`, it builds the worksheets and publishes the repo.

## Credits

- Day 1 runs Llama-3.2-3B base in the browser with [WebLLM](https://github.com/mlc-ai/web-llm) (Apache 2.0, `lib/web-llm/LICENSE`), from [jpivarski/Llama-3.2-3B-base-q4f16_1-MLC](https://huggingface.co/jpivarski/Llama-3.2-3B-base-q4f16_1-MLC) (or [its 32-bit version](https://huggingface.co/jpivarski/Llama-3.2-3B-base-q4f32_1-MLC) on GPUs without 16-bit WebGPU).
- **Built with Llama.** Llama 3.2 is licensed under the Llama 3.2 Community License, Copyright © Meta Platforms, Inc. All Rights Reserved.
- The block editor is [Blockly](https://github.com/google/blockly) (Apache 2.0, `lib/blockly/LICENSE`), with its multiline text field plugin (`lib/blockly/LICENSE-field-multilineinput`).
- The lectures use [reveal.js](https://revealjs.com/) (MIT, `lib/reveal/LICENSE`). Day 1's demos (`day1/demos/`, BSD 3-Clause, `day1/demos/LICENSE`) are from [ai-in-5-demos](https://github.com/jpivarski-talks/ai-in-5-demos) and use [TensorFlow.js](https://github.com/tensorflow/tfjs) (Apache 2.0) and [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT, `day1/demos/lib/onnxruntime-web/LICENSE`). The translation demo runs [OPUS-MT tc-big en-fr](https://huggingface.co/Helsinki-NLP/opus-mt-tc-big-en-fr) (J. Tiedemann & S. Thottingal, "OPUS-MT — Building open translation services for the World," EAMT 2020; CC-BY 4.0), converted to ONNX at [jpivarski/opus-mt-tc-big-en-fr-attention-onnx](https://huggingface.co/jpivarski/opus-mt-tc-big-en-fr-attention-onnx). Ocean temperature data: Argo Global Data Assembly Centre (SEANOE).
