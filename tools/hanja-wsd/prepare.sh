#!/bin/bash
# Run from repository root after export_web.py and before scripts/build.py.
set -euo pipefail
out=apps/web/wsd
deps=.work/ort/node_modules
cp wsd-assets/{tokenizer.json,tokenizer_config.json,cpu.onnx,gpu.onnx,words.i8,scales.f32,positions.f32,weights.bin} "$out/"
cp "$deps"/onnxruntime-web/dist/{ort.webgpu.min.mjs,ort-wasm-simd-threaded.jsep.mjs,ort-wasm-simd-threaded.jsep.wasm,ort.wasm.min.mjs,ort-wasm-simd-threaded.mjs,ort-wasm-simd-threaded.wasm} "$out/"
cp "$deps"/@huggingface/tokenizers/dist/tokenizers.mjs "$out/"
cp "$deps"/@huggingface/tokenizers/LICENSE "$out/Tokenizers-LICENSE.txt"
cp tools/hanja-wsd/ONNX-Runtime-LICENSE.txt "$out/"
cp tools/hanja-wsd/NOTICE.md "$out/"
