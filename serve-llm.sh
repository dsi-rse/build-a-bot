#!/usr/bin/env bash
# Serve a base (not instruction-tuned) language model at http://localhost:8080 for the base-LLM pages
# (day1/, the last slide of day2/lecture.html, day2/instruct-llm/'s base-LLM). They run the model in
# the browser (common/llm-host.js); if they can't (no WebGPU, as in Chrome on Linux), they use this
# server instead, if it's running. ?endpoint=URL on a page names another server.
#
# Needs llama.cpp's llama-server: on a Mac, `brew install llama.cpp`
# (or download a release from https://github.com/ggml-org/llama.cpp/releases).
#
#   ./serve-llm.sh          the browser's model, exactly (same as `browser`)
#   ./serve-llm.sh browser  Llama-3.2-3B base with the browser's own 4-bit weights. The first run downloads
#                           them (1.8 GB) and repacks them for llama.cpp (tools/mlc-to-gguf.py, needs python3
#                           with numpy, or uv) into ~/.cache/build-a-bot/ (1.7 GB); a minute or two.
#   ./serve-llm.sh qwen     Qwen3-8B-Base (its pretraining included instruction datasets)
#   ./serve-llm.sh llama    Llama-3.1-8B, the base model (~6 GB)
#   ./serve-llm.sh llama2   Llama-2-13B, the base model (~9 GB; trained on pre-ChatGPT data, so no chatbot habits)
#   ./serve-llm.sh big      Qwen3-30B-A3B-Base (needs ~20 GB; better at the harder prompts, but
#                           slow, ~5 words/s, on a GPU too small for it, e.g. a 12 GB RTX 3060)
# The others download into llama.cpp's cache the first time (5-19 GB).
#
# PORT=8081 ./serve-llm.sh serves on another port; arguments after the model's name go to llama-server.
# --context-shift lets a completion run indefinitely: when the 4096-token context fills up,
# the oldest text is dropped instead of stopping.
# llama.cpp decides how much of the model goes on the GPU: all of it if it fits (always, on a Mac,
# whose GPU shares the main memory), and otherwise as much as fits, with the rest in RAM (slower).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODEL="${1:-browser}"
shift || true

case "$MODEL" in
  browser)
    CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/build-a-bot"
    GGUF="$CACHE/Llama-3.2-3B-base-q4f16_1.gguf"
    if [ ! -f "$GGUF" ]; then
      mkdir -p "$CACHE"
      echo "making $GGUF from the browser's weights (once)" >&2
      if python3 -c "import numpy" 2>/dev/null; then
        python3 "$HERE/tools/mlc-to-gguf.py" "$GGUF"
      else
        uv run --quiet --with numpy python3 "$HERE/tools/mlc-to-gguf.py" "$GGUF"
      fi
      rm -rf "$CACHE/Llama-3.2-3B-base-q4f16_1-MLC"   # the downloaded browser files, no longer needed
    fi
    SOURCE=(--model "$GGUF")
    ;;
  qwen)
    REPO=mradermacher/Qwen3-8B-Base-GGUF        # revision 11c0eaa7581c2cedab123814f676ff44da1bc7b0
    FILE=Qwen3-8B-Base.Q4_K_M.gguf
    ;;
  llama)
    # Meta's Llama 3.1 Community License; an ungated GGUF conversion of meta-llama/Llama-3.1-8B
    REPO=mradermacher/Meta-Llama-3.1-8B-GGUF    # revision ab71df44c1fd2e0ac7fbf0e5da902636f7f0bfbf
    FILE=Meta-Llama-3.1-8B.Q4_K_M.gguf
    ;;
  llama2)
    # Meta's Llama 2 Community License; an ungated GGUF conversion of meta-llama/Llama-2-13b-hf
    REPO=TheBloke/Llama-2-13B-GGUF              # revision b106d1c018ac999af9130b83134fb6b7c5331dea
    FILE=llama-2-13b.Q4_K_M.gguf
    ;;
  big)
    REPO=mradermacher/Qwen3-30B-A3B-Base-GGUF   # revision c8063198732762d149f728f1e05021eeb3df95d1
    FILE=Qwen3-30B-A3B-Base.Q4_K_M.gguf
    ;;
  *)
    echo "usage: $0 [browser | llama2 | qwen | llama | big] [llama-server options]   (default: browser)" >&2
    exit 1
    ;;
esac
[ -n "${SOURCE+x}" ] || SOURCE=(--hf-repo "$REPO" --hf-file "$FILE")

exec llama-server \
  "${SOURCE[@]}" \
  --host 127.0.0.1 --port "${PORT:-8080}" \
  --ctx-size 4096 \
  --context-shift \
  "$@"
