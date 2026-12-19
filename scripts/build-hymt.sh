#!/usr/bin/env bash
set -euo pipefail
dest="$PWD/$1"
mkdir -p "$dest"
src=$(mktemp -d)
trap 'rm -rf "$src"' EXIT
git -C "$src" init -q
git -C "$src" fetch --depth=1 https://github.com/ggml-org/llama.cpp.git refs/pull/22836/head
git -C "$src" checkout --detach FETCH_HEAD
test "$(git -C "$src" rev-parse HEAD)" = 1e411d8f5a1e23525fa3265dfb4bd76265465397
cp "$src/LICENSE" "$dest/llama-LICENSE.txt"
cp /usr/share/common-licenses/Apache-2.0 "$dest/Hy-MT2-LICENSE.txt"
echo 'Tencent Hy-MT2-1.8B-1.25Bit-GGUF (unmodified) https://huggingface.co/tencent/Hy-MT2-1.8B-1.25Bit-GGUF
llama.cpp STQ https://github.com/ggml-org/llama.cpp/pull/22836 1e411d8f5a1e23525fa3265dfb4bd76265465397' > "$dest/NOTICE.txt"
cp scripts/hymt.cpp "$src/"
cat >> "$src/CMakeLists.txt" <<'CMAKE'

add_executable(hymt hymt.cpp)
target_link_libraries(hymt PRIVATE llama)
target_link_options(hymt PRIVATE --no-entry -msimd128 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=worker -sDYNAMIC_EXECUTION=0 -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=2147483648 -sSTACK_SIZE=8388608 -sFORCE_FILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=ccall,FS)
set_target_properties(hymt PROPERTIES SUFFIX ".mjs")
CMAKE
emcmake cmake -S "$src" -B "$src/out" -DCMAKE_BUILD_TYPE=Release -DCMAKE_CXX_FLAGS=-fwasm-exceptions -DCMAKE_EXE_LINKER_FLAGS=-fwasm-exceptions -DLLAMA_BUILD_HTML=OFF -DLLAMA_WASM_MEM64=OFF -DLLAMA_BUILD_COMMON=OFF -DLLAMA_BUILD_TOOLS=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_SERVER=OFF -DGGML_OPENMP=OFF -DGGML_NATIVE=OFF -DGGML_BACKEND_DL=OFF -DBUILD_SHARED_LIBS=OFF
cmake --build "$src/out" -j 3 --target hymt
cp "$src/out/bin/hymt."{mjs,wasm} "$dest/"
curl -fLsS --retry 3 https://huggingface.co/tencent/Hy-MT2-1.8B-1.25Bit-GGUF/resolve/main/Hy-MT2-1.8B-1.25Bit.gguf -o "$dest/model.gguf"
echo "cc497fe8f033b52b3b8b00a7669e9661435432f9d4cd43f7ed24400c01507a93  $dest/model.gguf" | sha256sum -c -
