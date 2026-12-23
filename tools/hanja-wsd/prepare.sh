#!/bin/bash
# Run from repository root after model.py and before scripts/build.py.
set -euo pipefail
out=apps/web/wsd
deps=.work/ort/node_modules
cp wsd-assets/{tokenizer.json,tokenizer_config.json,run6.onnx} "$out/"
cp "$deps"/onnxruntime-web/dist/{ort.wasm.min.mjs,ort-wasm-simd-threaded.mjs,ort-wasm-simd-threaded.wasm} "$out/"
cp "$deps"/@huggingface/tokenizers/dist/tokenizers.mjs "$out/"
cp "$deps"/@huggingface/tokenizers/LICENSE "$out/Tokenizers-LICENSE.txt"
cp "$deps"/onnxruntime-web/LICENSE* "$out/" || cp "$deps"/onnxruntime-common/LICENSE* "$out/"
cp tools/hanja-wsd/NOTICE.md "$out/"
