# The Construct (Matrix theme world): credits

The Matrix world's sound is synthesized in WebAudio, and its glyphs are drawn from the site's own
fonts (OFL). It has no recorded or drawn assets. Its only third-party files are the depth model and
the runtime behind "Detailed holograms" (docs/theme-worlds/PLAN.md §4.1). Both are vendored into
`public/worlds/matrix/depth/` at build time by `scripts/fetch-depth-model.mjs`, which pins the
version and the checksum. They are served only from our own origin and never fetched from their
sources at runtime.

| File | Source | Author | Licence |
|---|---|---|---|
| `depth/model-fcf51f1b2303/part0.bin`, `part1.bin` (one model, split under the 25 MiB per-file limit) | [onnx-community/depth-anything-v2-small](https://huggingface.co/onnx-community/depth-anything-v2-small), file `onnx/model_quantized.onnx` (int8), revision `4472b7362082ad9968fee890ca0f1e5aca36b93d`, sha256 `fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d` | ONNX export by the ONNX Community, of [Depth Anything V2 Small](https://huggingface.co/depth-anything/Depth-Anything-V2-Small) by Lihe Yang et al. (TikTok / HKU) | Apache-2.0 (both the export and the upstream Small model. The Base and Large models are CC-BY-NC-4.0 and are **not** used) |
| `depth/ort-1.31.1/*` (`ort.wasm.min.mjs`, `ort.jspi.min.mjs`, their `ort-wasm-simd-threaded*.mjs` glue and `.wasm` binaries) | [onnxruntime-web](https://www.npmjs.com/package/onnxruntime-web) 1.31.1, copied from `node_modules` | Microsoft Corporation | MIT |

Depth Anything V2: Yang, Kang, Huang, Zhao, Xu, Feng, Zhao. *Depth Anything V2*, NeurIPS 2024,
arXiv:2406.09414.
