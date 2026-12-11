// In-browser English -> French translation for Demo 4.2 with a Transformer: OPUS-MT "tc-big" en-fr
// (Helsinki-NLP, CC-BY 4.0), exported by prep/winograd/export_onnx.py to two ONNX graphs whose outputs
// include every attention weight, run by ONNX Runtime Web (lib/onnxruntime-web/, WASM backend).
//
// The matrix that's drawn (French words down the side, English words across the top) is one fixed rule
// for every sentence, chosen in prep/translation-candidates.md:
//   X = the cross-attention (French step -> English words) of heads 10, 8 and 0 of decoder layer 4, averaged:
//       the heads that align words, at the step that writes each French word
//   D = the decoder self-attention of head 13 of layer 5, from that step to the French words already written:
//       the head through which a pronoun gets its gender from the noun it refers to
//   matrix = 0.25 X + 0.75 (D X + s X), with s the step's attention to its own position; rows sum to 1
// In words: how much the model looked at each English word while writing each French word, directly,
// or through a French word it had already written.
//
//   const tr = await TransformerMT.Translator.load(base, onProgress);
//   const res = await tr.translate("He is in the kitchen.");
//   res = { src, tgt, srcCased, tgtCased, att, text, unknown: [] }   (the shape that seq2seq.js returns, plus text)
(function (root) {
  "use strict";
  // where this file is, so that lib/onnxruntime-web/ can be found next to it
  const HERE = typeof document !== "undefined" && document.currentScript ? document.currentScript.src : null;

  const MODEL_URL = "https://huggingface.co/jpivarski/opus-mt-tc-big-en-fr-attention-onnx/resolve/main/";
  const FILES = { encoder: "encoder_int8.onnx", decoder: "decoder_int8.onnx", tokenizer: "tokenizer.json" };
  const CACHE = "demo4-translator-v1";
  const RULE = { aligners: [[4, 10], [4, 8], [4, 0]], coref: [[5, 13]], b: 0.75 };

  // ------------------------------------------------------------ files, kept in the browser's Cache API
  async function fetchCached(url, onBytes) {
    const cache = typeof caches !== "undefined" ? await caches.open(CACHE).catch(() => null) : null;
    let resp = cache ? await cache.match(url) : null;
    const cached = !!resp;
    if (!resp) {
      resp = await fetch(url);
      if (!resp.ok) throw new Error(`${url}: ${resp.status}`);
    }
    const total = +resp.headers.get("content-length") || 0;
    const reader = resp.body.getReader(), chunks = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); n += value.length;
      if (onBytes) onBytes(n, total, cached);
    }
    const buf = new Uint8Array(n);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    if (cache && !cached) await cache.put(url, new Response(buf, { headers: { "content-length": String(n) } })).catch(() => {});
    return buf;
  }

  // ------------------------------------------------------------ SentencePiece (unigram) for the English
  // nmt_nfkc normalization (NFKC, whitespace collapsed), "▁" for spaces and in front, best-scoring segmentation
  class Unigram {
    constructor(pieces) {
      this.score = new Map();
      let min = 0;
      for (const [p, s, special] of pieces) if (!special) { this.score.set(p, s); min = Math.min(min, s); }
      this.unkScore = min - 10;
      this.maxLen = Math.max(...pieces.map((p) => p[0].length));
    }
    normalize(text) {
      return text.normalize("NFKC").replace(/\s+/g, " ").trim();
    }
    // returns [{ piece, start, end, unk }] with character positions in normalize(text)
    encode(text) {
      const t = this.normalize(text);
      const s = "▁" + t.replace(/ /g, "▁"), n = s.length;
      const best = new Float64Array(n + 1).fill(-Infinity), back = new Int32Array(n + 1), unk = new Uint8Array(n + 1);
      best[0] = 0;
      for (let i = 0; i < n; i++) {
        if (best[i] === -Infinity) continue;
        let any = false;
        for (let j = i + 1; j <= Math.min(n, i + this.maxLen); j++) {
          const sc = this.score.get(s.slice(i, j));
          if (sc === undefined) continue;
          any = any || j === i + 1;
          if (best[i] + sc > best[j]) { best[j] = best[i] + sc; back[j] = i; unk[j] = 0; }
        }
        if (!any && best[i] + this.unkScore > best[i + 1]) { best[i + 1] = best[i] + this.unkScore; back[i + 1] = i; unk[i + 1] = 1; }
      }
      const out = [];
      for (let j = n; j > 0; j = back[j]) out.push({ piece: s.slice(back[j], j), start: back[j], end: j, unk: !!unk[j] });
      out.reverse();
      // consecutive unknown characters are one unknown piece, as in SentencePiece
      const merged = [];
      for (const p of out) {
        const q = merged[merged.length - 1];
        if (p.unk && q && q.unk) { q.piece += p.piece; q.end = p.end; } else merged.push(p);
      }
      // positions in t (s has one extra "▁" in front); a leading "▁" is not part of the word
      for (const p of merged) { p.start = Math.max(0, p.start - 1) + (p.piece.startsWith("▁") && p.start > 0 ? 1 : 0); p.end -= 1; }
      return { text: t, pieces: merged };
    }
  }

  // ------------------------------------------------------------ display words (same rules as the GRU's tokenizers)
  const EN_RE = /n't|'s|'m|'re|'ve|'ll|'d|[a-z0-9]+(?:[.-][a-z0-9]+)*|[^\sa-z0-9]/g;
  const FR_RE = /[a-zà-öø-ÿœæ0-9]+'|[a-zà-öø-ÿœæ0-9]+(?:[-.][a-zà-öø-ÿœæ0-9]+)*|[^\s]/g;
  function wordSpans(text, lang) {
    const low = text.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').toLowerCase();
    const out = [];
    for (const m of low.matchAll(/\S+/g)) {
      const w = m[0], base = m.index, parts = [];
      const c = lang === "en" ? w.match(/^(.*[a-z])(n't)$/) : null;
      const re = new RegExp((lang === "en" ? EN_RE : FR_RE).source, "g");
      if (c) {
        for (const x of c[1].matchAll(re)) parts.push([base + x.index, base + x.index + x[0].length]);
        parts.push([base + c[1].length, base + w.length]);
      } else for (const x of w.matchAll(re)) parts.push([base + x.index, base + x.index + x[0].length]);
      for (const [s, e] of parts) out.push({ start: s, end: e, word: text.slice(s, e), low: low.slice(s, e) });
    }
    return out;
  }
  // word index for each piece span (largest overlap), -1 for none
  function assign(spans, words) {
    return spans.map(([s, e]) => {
      let best = -1, bo = 0;
      words.forEach((w, k) => { const o = Math.min(e, w.end) - Math.max(s, w.start); if (o > bo) { best = k; bo = o; } });
      return best;
    });
  }

  // ------------------------------------------------------------ the translator
  class Translator {
    static async load(base, onProgress, sessionOptions) {
      base = base || MODEL_URL;
      const ort = root.ort;
      if (!ort) throw new Error("onnxruntime-web (lib/onnxruntime-web/ort.wasm.min.js) must be loaded first");
      if (!ort.env.wasm.wasmPaths) ort.env.wasm.wasmPaths = new URL("../lib/onnxruntime-web/", HERE || location.href).href;
      ort.env.wasm.numThreads = root.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
      const names = Object.keys(FILES), got = {}, size = {};
      const report = () => {
        if (!onProgress) return;
        const n = names.reduce((a, k) => a + (got[k] || 0), 0), t = names.reduce((a, k) => a + (size[k] || 0), 0);
        onProgress(t ? n / t : 0);
      };
      const bufs = await Promise.all(names.map((k) => fetchCached(base + FILES[k], (n, t) => { got[k] = n; size[k] = t || n; report(); })));
      const file = Object.fromEntries(names.map((k, i) => [k, bufs[i]]));
      const opt = { executionProviders: ["wasm"], graphOptimizationLevel: "all", ...sessionOptions };
      const tok = JSON.parse(new TextDecoder().decode(file.tokenizer));
      const enc = await ort.InferenceSession.create(file.encoder, opt);
      delete file.encoder; bufs[0] = null;     // let the downloaded bytes go once the session has them
      const dec = await ort.InferenceSession.create(file.decoder, opt);
      delete file.decoder; bufs[1] = null;
      return new Translator(ort, enc, dec, tok);
    }
    constructor(ort, enc, dec, tok) {
      this.ort = ort; this.enc = enc; this.dec = dec;
      this.sp = new Unigram(tok.source_pieces);
      this.vocab = tok.vocab;
      this.ids = [];
      for (const [p, i] of Object.entries(tok.vocab)) this.ids[i] = p;
      this.eos = tok.eos; this.unk = tok.unk; this.pad = tok.pad; this.start = tok.start;
      this.busy = Promise.resolve();
    }
    // English text -> token ids (with </s>), pieces with character spans
    encode(text) {
      const { text: t, pieces } = this.sp.encode(text);
      const ids = pieces.map((p) => (this.vocab[p.piece] !== undefined ? this.vocab[p.piece] : this.unk));
      return { text: t, ids: [...ids, this.eos], spans: [...pieces.map((p) => [p.start, p.end]), [t.length, t.length]] };
    }
    translate(text) {
      // one translation at a time (the page may call again while one is running)
      const r = this.busy.then(() => this._translate(text));
      this.busy = r.catch(() => {});
      return r;
    }
    async _translate(text) {
      const ort = this.ort, T = (type, data, dims) => new ort.Tensor(type, data, dims);
      const src = this.encode(text);
      if (src.ids.length <= 1) return { src: [], tgt: [], srcCased: [], tgtCased: [], att: [], text: "", unknown: [] };
      const S = src.ids.length;
      const e = await this.enc.run({ input_ids: T("int64", BigInt64Array.from(src.ids.map(BigInt)), [1, S]) });
      const ck = e.cross_k, cv = e.cross_v;
      const [Ln, H, , dh] = ck.dims;
      let pk = T("float32", new Float32Array(0), [Ln, H, 0, dh]), pv = T("float32", new Float32Array(0), [Ln, H, 0, dh]);
      let tok = this.start;
      const out = [], cross = [], self = [];
      for (let t = 0; t < 2 * S + 10; t++) {
        const r = await this.dec.run({ token: T("int64", BigInt64Array.of(BigInt(tok)), [1]), position: T("int64", BigInt64Array.of(BigInt(t)), [1]),
          past_k: pk, past_v: pv, cross_k: ck, cross_v: cv });
        pk = r.new_k; pv = r.new_v;
        const lg = r.logits.data;
        let best = -1, bv = -Infinity;
        for (let v = 0; v < lg.length; v++) if (v !== this.pad && lg[v] > bv) { bv = lg[v]; best = v; }
        tok = best;
        out.push(tok);
        cross.push({ data: r.cross_att.data, dims: r.cross_att.dims });   // [L, H, S]
        self.push({ data: r.self_att.data, dims: r.self_att.dims });      // [L, H, t+1]
        if (tok === this.eos) break;
      }
      return this.matrix(src, out, cross, self);
    }
    // the drawn matrix, from the steps' attention (see the comment at the top)
    matrix(src, out, cross, self) {
      // French text and the character span of each output piece
      const pieces = out.map((i) => this.ids[i]);
      let fr = "";
      const frSpans = pieces.map((p, k) => {
        if (out[k] === this.eos || out[k] === this.pad) return [fr.length, fr.length];
        let q = p.replace(/▁/g, " ");
        if (!fr) q = q.replace(/^ +/, "");
        const s = fr.length; fr += q;
        return [s + (q.length - q.replace(/^ +/, "").length), fr.length];
      });
      const enWords = wordSpans(src.text, "en"), frWords = wordSpans(fr, "fr");
      const enMap = assign(src.spans, enWords), frMap = assign(frSpans, frWords);
      const nE = enWords.length, nF = frWords.length, S = src.ids.length;
      const first = frWords.map((_, i) => frMap.indexOf(i));
      // X: aligner heads, at the step that writes each word's first piece; English pieces summed into words,
      // </s> dropped, each head's row renormalized, then averaged over the heads
      const X = first.map((k) => {
        const row = new Float64Array(nE);
        const c = cross[k], [, H] = c.dims;
        for (const [l, h] of RULE.aligners) {
          const w = new Float64Array(nE);
          for (let j = 0; j < S; j++) if (enMap[j] >= 0) w[enMap[j]] += c.data[(l * H + h) * S + j];
          const z = w.reduce((a, b) => a + b, 0) || 1;
          for (let j = 0; j < nE; j++) row[j] += w[j] / z / RULE.aligners.length;
        }
        return row;
      });
      // D: the coreference head, from the step that writes word i (position k) to the positions q < k, whose
      // inputs are the pieces already written (q holds piece q-1); its own position counts as direct
      const att = first.map((k, i) => {
        const Dw = new Float64Array(nF);
        let sDirect = 0;
        const s = self[k], [, H, t1] = s.dims;
        for (const [l, h] of RULE.coref) {
          for (let q = 1; q <= k; q++) {
            const a = s.data[(l * H + h) * t1 + q] / RULE.coref.length, j = frMap[q - 1];
            if (q === k || j === i) sDirect += a;
            else if (j >= 0 && j < i) Dw[j] += a;
          }
        }
        const m = new Float64Array(nE);
        for (let c = 0; c < nE; c++) {
          let v = (1 - RULE.b) * X[i][c] + RULE.b * sDirect * X[i][c];
          for (let j = 0; j < i; j++) if (Dw[j]) v += RULE.b * Dw[j] * X[j][c];
          m[c] = v;
        }
        const z = m.reduce((a, b) => a + b, 0) || 1;
        return Array.from(m, (v) => v / z);
      });
      return {
        src: enWords.map((w) => w.low), tgt: frWords.map((w) => w.low),
        srcCased: enWords.map((w) => w.word), tgtCased: frWords.map((w) => w.word.replace(/[’‘]/g, "'")),
        att, text: fr.replace(/[’‘]/g, "'"), unknown: [], ids: out,
      };
    }
  }

  root.TransformerMT = { Translator, Unigram, wordSpans, MODEL_URL, FILES, RULE };
})(typeof window !== "undefined" ? window : globalThis);
