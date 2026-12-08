#!/bin/sh
set -eu
target="${1:-/opt/tico}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$target/llama"

download() {
  curl --fail --silent --show-error --location --retry 3 --connect-timeout 15 --max-time 240 "$1" -o "$2"
  printf '%s  %s\n' "$3" "$2" | sha256sum -c -
}

llama_release='https://github.com/ggml-org/llama.cpp/releases/download/b7350'
voice_release='https://huggingface.co/rhasspy/piper-voices/resolve/375a0fe641dea077c2a47b4e9a056d6da521eed3/pt/pt_BR/jeff/medium'
language_release='https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/657e078c94084481950a2d555a941481f715536b'

download "$llama_release/llama-b7350-bin-ubuntu-x64.tar.gz" "$tmp/llama.tar.gz" \
  df6005e5b60e68639ddca755a23919a7cacefe02c4a0fe056a37b080fe327402
tar -xzf "$tmp/llama.tar.gz" -C "$tmp"
cp -a "$tmp"/llama-b7350/llama-server "$tmp"/llama-b7350/*.so* "$tmp"/llama-b7350/LICENSE* "$target/llama/"

download 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz' "$tmp/piper.tar.gz" \
  a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992
tar -xzf "$tmp/piper.tar.gz" -C "$target"

download "$language_release/LFM2.5-350M-Q4_K_M.gguf?download=true" "$target/model.gguf" \
  7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4
download "$language_release/LICENSE" "$target/model-license.txt" \
  5188f2b355da20647257a3156db5834c794e5fb5e6d8dc4d4cdbb3180e75b85b
download "$voice_release/pt_BR-jeff-medium.onnx?download=true" "$target/voice.onnx" \
  3a6f4c46355813c2b7bbc4d16b6d13d60ed72074b952a393baace82a7d0c94b5
download "$voice_release/pt_BR-jeff-medium.onnx.json" "$target/voice.onnx.json" \
  7bf8145b572b36806f5ce0f1d3322b6711975bc7d0473e8d36fced4a9ec0030d
download "$voice_release/MODEL_CARD" "$target/voice-license.txt" \
  c6dca942949f1b3df0fd8c5316a75cd10507f10ffc9d12b0fc6dce6548ed032d
chmod -R a+rX "$target"
