"""
The browser's base-LLM as a GGUF file for llama.cpp, so that ../serve-llm.sh serves exactly the same
model as the pages run in the browser (common/llm-host.js): the same 4-bit weights, not another
quantization of Llama-3.2-3B.

The browser's weights are jpivarski/Llama-3.2-3B-base-q4f16_1-MLC (made by convert_to_webllm.py in
ai-in-5-demos/training): each matrix in groups of 32 along a row, one float16 scale per group, and
4-bit q in 0..14 standing for (q - 7) * scale. llama.cpp's Q4_0 is also groups of 32 with one float16
scale, with 4-bit q in 0..15 standing for (q - 8) * scale, so each group is copied exactly: the same
scale and q + 1. The norms are float16 there and float32 here (also exact). The tokenizer is the
model's own tokenizer.json. As in llama.cpp's convert_hf_to_gguf.py, the rows of the query and key
matrices are reordered for its rotary embedding (whole rows move, so the groups are unchanged), and
Llama 3's rope scaling becomes the rope_freqs tensor.

    python3 tools/mlc-to-gguf.py OUT.gguf [DOWNLOAD_DIR]

Downloads the browser's files (1.8 GB) from Hugging Face into DOWNLOAD_DIR (default: next to
OUT.gguf), keeps them there so that an interrupted run continues, and writes OUT.gguf. Only numpy
is needed.
"""

import json
import math
import os
import struct
import sys
import urllib.request

import numpy as np

REPO = "jpivarski/Llama-3.2-3B-base-q4f16_1-MLC"
REVISION = "a8f5e364178ffbcc158cf5e29d5a4903afbb2214"   # the files the browser downloads (llm-host.js uses main)
BASE = f"https://huggingface.co/{REPO}/resolve/{REVISION}/"


# ------------------------------------------------------------------------- downloading
def fetch(name, folder, nbytes=None):
    path = os.path.join(folder, name)
    if os.path.exists(path) and (nbytes is None or os.path.getsize(path) == nbytes):
        return path
    print("  downloading", name, flush=True)
    with urllib.request.urlopen(BASE + name, timeout=120) as r, open(path + ".part", "wb") as fh:
        while chunk := r.read(1 << 20):
            fh.write(chunk)
    if nbytes is not None and os.path.getsize(path + ".part") != nbytes:
        raise IOError(f"{name}: expected {nbytes} bytes, got {os.path.getsize(path + '.part')}")
    os.replace(path + ".part", path)
    return path


class Weights:
    """the browser's tensors by name, read from its shards"""
    def __init__(self, folder):
        cache = json.load(open(fetch("tensor-cache.json", folder)))
        self.where = {}
        for shard in cache["records"]:
            path = fetch(shard["dataPath"], folder, shard["nbytes"])
            for r in shard["records"]:
                self.where[r["name"]] = (path, r)

    def __getitem__(self, name):
        path, r = self.where[name]
        with open(path, "rb") as fh:
            fh.seek(r["byteOffset"])
            raw = fh.read(r["nbytes"])
        dtype = {"uint32": np.uint32, "float16": np.float16}[r["dtype"]]
        return np.frombuffer(raw, dtype=dtype).reshape(r["shape"])


# ------------------------------------------------------------------------- the model's tensors
def unpack(w, name):
    """MLC group-quantized tensor -> (q uint8 [N, K] in 0..14, scale float16 [N, K/32])"""
    packed, scale = w[name + ".q_weight"], w[name + ".q_scale"]
    q = np.stack([(packed >> np.uint32(4 * j)) & np.uint32(15) for j in range(8)], axis=2)
    return q.reshape(packed.shape[0], -1).astype(np.uint8), scale


def q4_0(q, scale):
    """(q in 0..14, scale) for (q - 7) * scale -> llama.cpp Q4_0 blocks: float16 d, then 16 bytes with
    element j in the low nibble of byte j and element j + 16 in its high nibble, for (nibble - 8) * d"""
    N, K = q.shape
    nib = (q + 1).reshape(N, K // 32, 32)
    qs = nib[:, :, :16] | (nib[:, :, 16:] << 4)
    d = np.ascontiguousarray(scale, dtype="<f2").view(np.uint8).reshape(N, K // 32, 2)
    return np.concatenate([d, qs], axis=2).tobytes()


def rope_permute(a, n_head):
    """llama.cpp's row order for q and k (convert_hf_to_gguf.py's LlamaModel.permute)"""
    return a.reshape(n_head, 2, a.shape[0] // n_head // 2, *a.shape[1:]).swapaxes(1, 2).reshape(a.shape)


def rope_freqs(mc):
    """Llama 3's rope scaling as per-frequency factors (convert_hf_to_gguf.py's LlamaModel)"""
    rs, dim = mc["rope_scaling"], mc["head_dim"]
    freqs = 1.0 / (np.float32(mc["position_embedding_base"]) ** (np.arange(0, dim, 2, dtype=np.float32) / np.float32(dim)))
    factor, low, high = rs.get("factor", 8.0), rs.get("low_freq_factor", 1.0), rs.get("high_freq_factor", 4.0)
    old = rs.get("original_max_position_embeddings", 8192)
    out = []
    for f in freqs:
        wavelen = 2 * math.pi / float(f)
        if wavelen < old / high:
            out.append(1)
        elif wavelen > old / low:
            out.append(factor)
        else:
            smooth = (old / wavelen - low) / (high - low)
            out.append(1 / ((1 - smooth) / factor + smooth))
    return np.array(out, dtype=np.float32)


F32, Q4_0 = 0, 2


def tensors(w, mc):
    """(GGUF name, shape [N, K] or [K], type, function returning the bytes), in llama.cpp's naming"""
    H, KV, D = mc["num_attention_heads"], mc["num_key_value_heads"], mc["head_dim"]
    E, I, V = mc["hidden_size"], mc["intermediate_size"], mc["vocab_size"]
    f32 = lambda name: lambda: np.ascontiguousarray(w[name], dtype="<f4").tobytes()

    def part(name, a, b, n_head=None):   # rows a:b of a fused matrix
        def get():
            q, s = unpack(w, name)
            q, s = q[a:b], s[a:b]
            if n_head:
                q, s = rope_permute(q, n_head), rope_permute(s, n_head)
            return q4_0(q, s)
        return get

    yield "token_embd.weight", (V, E), Q4_0, part("model.embed_tokens", 0, V)
    yield "rope_freqs.weight", (D // 2,), F32, lambda: rope_freqs(mc).tobytes()
    for i in range(mc["num_hidden_layers"]):
        p, b = f"model.layers.{i}.", f"blk.{i}."
        yield b + "attn_norm.weight", (E,), F32, f32(p + "input_layernorm.weight")
        yield b + "attn_q.weight", (H * D, E), Q4_0, part(p + "self_attn.qkv_proj", 0, H * D, H)
        yield b + "attn_k.weight", (KV * D, E), Q4_0, part(p + "self_attn.qkv_proj", H * D, (H + KV) * D, KV)
        yield b + "attn_v.weight", (KV * D, E), Q4_0, part(p + "self_attn.qkv_proj", (H + KV) * D, (H + 2 * KV) * D)
        yield b + "attn_output.weight", (E, H * D), Q4_0, part(p + "self_attn.o_proj", 0, E)
        yield b + "ffn_norm.weight", (E,), F32, f32(p + "post_attention_layernorm.weight")
        yield b + "ffn_gate.weight", (I, E), Q4_0, part(p + "mlp.gate_up_proj", 0, I)
        yield b + "ffn_up.weight", (I, E), Q4_0, part(p + "mlp.gate_up_proj", I, 2 * I)
        yield b + "ffn_down.weight", (E, I), Q4_0, part(p + "mlp.down_proj", 0, E)
    yield "output_norm.weight", (E,), F32, f32("model.norm.weight")
    # no output.weight: the embeddings are tied, and llama.cpp then uses token_embd.weight


def nbytes(shape, kind):
    n = math.prod(shape)
    return n * 4 if kind == F32 else n // 32 * 18


# ------------------------------------------------------------------------- metadata
def metadata(folder, mc, cc):
    tok = json.load(open(fetch("tokenizer.json", folder)))
    added = {t["id"]: t for t in tok["added_tokens"]}
    vocab = dict(tok["model"]["vocab"], **{t["content"]: i for i, t in added.items()})
    by_id = {i: s for s, i in vocab.items()}
    tokens = [by_id.get(i, f"[PAD{i}]") for i in range(mc["vocab_size"])]
    # 1 normal, 3 control (every added token is special in Llama 3), 4 user-defined (a missing id)
    types = [3 if i in added else 1 if i in by_id else 4 for i in range(mc["vocab_size"])]
    merges = [m if isinstance(m, str) else " ".join(m) for m in tok["model"]["merges"]]
    return [
        ("general.architecture", "str", "llama"),
        ("general.name", "str", "Llama-3.2-3B-base-q4f16_1 (the browser's weights)"),
        ("general.file_type", "u32", 2),   # mostly Q4_0
        ("general.quantization_version", "u32", 2),
        ("llama.vocab_size", "u32", mc["vocab_size"]),
        # Llama 3.2's own (config.json's max_position_embeddings, which mlc-chat-config.json leaves
        # out); the browser uses 4096 of it, and so does serve-llm.sh (--ctx-size)
        ("llama.context_length", "u32", 131072),
        ("llama.embedding_length", "u32", mc["hidden_size"]),
        ("llama.block_count", "u32", mc["num_hidden_layers"]),
        ("llama.feed_forward_length", "u32", mc["intermediate_size"]),
        ("llama.rope.dimension_count", "u32", mc["head_dim"]),
        ("llama.attention.head_count", "u32", mc["num_attention_heads"]),
        ("llama.attention.head_count_kv", "u32", mc["num_key_value_heads"]),
        ("llama.attention.key_length", "u32", mc["head_dim"]),
        ("llama.attention.value_length", "u32", mc["head_dim"]),
        ("llama.attention.layer_norm_rms_epsilon", "f32", mc["rms_norm_eps"]),
        ("llama.rope.freq_base", "f32", mc["position_embedding_base"]),
        ("tokenizer.ggml.model", "str", "gpt2"),
        ("tokenizer.ggml.pre", "str", "llama-bpe"),
        ("tokenizer.ggml.tokens", "[str]", tokens),
        ("tokenizer.ggml.token_type", "[i32]", types),
        ("tokenizer.ggml.merges", "[str]", merges),
        ("tokenizer.ggml.bos_token_id", "u32", cc["bos_token_id"]),
        ("tokenizer.ggml.eos_token_id", "u32", cc["eos_token_id"]),
        ("tokenizer.ggml.add_bos_token", "bool", True),
    ]


# ------------------------------------------------------------------------- writing GGUF (version 3)
def s(text):
    b = text.encode("utf-8")
    return struct.pack("<Q", len(b)) + b


SCALAR = {"u32": (4, "<I"), "i32": (5, "<i"), "f32": (6, "<f"), "bool": (7, "<?")}


def kv(key, kind, value):
    if kind == "str":
        return s(key) + struct.pack("<I", 8) + s(value)
    if kind == "[str]":
        return s(key) + struct.pack("<IIQ", 9, 8, len(value)) + b"".join(map(s, value))
    if kind.startswith("["):
        code, fmt = SCALAR[kind[1:-1]]
        return s(key) + struct.pack("<IIQ", 9, code, len(value)) + np.array(value, dtype=fmt).tobytes()
    code, fmt = SCALAR[kind]
    return s(key) + struct.pack("<I", code) + struct.pack(fmt, value)


ALIGN = 32


def main(out, folder=None):
    folder = folder or os.path.join(os.path.dirname(os.path.abspath(out)), "Llama-3.2-3B-base-q4f16_1-MLC")
    os.makedirs(folder, exist_ok=True)
    cc = json.load(open(fetch("mlc-chat-config.json", folder)))
    mc = cc["model_config"]
    assert cc["quantization"] == "q4f16_1" and mc["tie_word_embeddings"], "not the model this was written for"
    w = Weights(folder)
    meta = metadata(folder, mc, cc)
    ts = list(tensors(w, mc))
    pad = lambda n: -n % ALIGN

    header = struct.pack("<IIQQ", 0x46554747, 3, len(ts), len(meta)) + b"".join(kv(*m) for m in meta)
    offset = 0
    for name, shape, kind, _ in ts:
        dims = shape[::-1]   # GGUF lists the fastest-varying dimension first
        header += s(name) + struct.pack("<I", len(dims)) + struct.pack(f"<{len(dims)}Q", *dims) + struct.pack("<IQ", kind, offset)
        offset += nbytes(shape, kind) + pad(nbytes(shape, kind))
    with open(out + ".part", "wb") as fh:
        fh.write(header + b"\0" * pad(len(header)))
        for name, shape, kind, get in ts:
            data = get()
            assert len(data) == nbytes(shape, kind), name
            fh.write(data + b"\0" * pad(len(data)))
    os.replace(out + ".part", out)
    print(f"wrote {out}: {os.path.getsize(out) / 2**20:.0f} MB")


if __name__ == "__main__":
    main(*sys.argv[1:3])
