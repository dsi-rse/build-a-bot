#!/usr/bin/env bash
# Start a local base (not instruction-tuned) language model for Demo 5. Optional: the demo now runs
# Llama-3.2-3B base in the browser (common/llm-host.js); set ⚙ → endpoint to http://localhost:8080 to use this instead.
#
# Needs llama.cpp's llama-server: on a Mac, `brew install llama.cpp`
# (or download a release from https://github.com/ggml-org/llama.cpp/releases).
# The first run downloads the model (5-19 GB) into llama.cpp's cache.
#
#   ./serve-llm.sh          Llama-2-13B (same as `llama2`)
#   ./serve-llm.sh qwen     Qwen3-8B-Base (its pretraining included instruction datasets)
#   ./serve-llm.sh llama    Llama-3.1-8B, the base model (~6 GB)
#   ./serve-llm.sh llama2   Llama-2-13B, the base model (~9 GB; trained on pre-ChatGPT data, so no chatbot habits)
#   ./serve-llm.sh big      Qwen3-30B-A3B-Base (needs ~20 GB; better at the harder prompts, but
#                           slow, ~5 words/s, on a GPU too small for it, e.g. a 12 GB RTX 3060)
#
# Then open demo5-few-shot/1-complete.html; it talks to http://localhost:8080.
# --context-shift lets a completion run indefinitely: when the 4096-token context fills up,
# the oldest text is dropped instead of stopping.
# llama.cpp decides how much of the model goes on the GPU: all of it if it fits (always, on a Mac,
# whose GPU shares the main memory), and otherwise as much as fits, with the rest in RAM (slower).
set -euo pipefail

case "${1:-llama2}" in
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
    echo "usage: $0 [llama2 | qwen | llama | big]   (default: llama2)" >&2
    exit 1
    ;;
esac

exec llama-server \
  --hf-repo "$REPO" --hf-file "$FILE" \
  --host 127.0.0.1 --port 8080 \
  --ctx-size 4096 \
  --context-shift
