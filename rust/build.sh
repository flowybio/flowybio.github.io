#!/usr/bin/env bash
# Builds the wasm bundle and rewires index.html to the hashed asset.
# The commit keeps the generated JS glue and wasm; only the Rust sources are needed to rebuild.
set -euo pipefail
cd "$(dirname "$0")/.."

cargo build --manifest-path rust/app/Cargo.toml --target wasm32-unknown-unknown --release

WASM_BINDGEN=${WASM_BINDGEN:-$(command -v wasm-bindgen || echo "$HOME/.cargo/bin/wasm-bindgen")}
rm -rf wasm
mkdir -p wasm
"$WASM_BINDGEN" rust/app/target/wasm32-unknown-unknown/release/flowmostbio_wasm.wasm \
  --target web --out-dir wasm --no-typescript

HASH=$(sha256sum wasm/flowmostbio_wasm_bg.wasm | cut -c1-8)
mv wasm/flowmostbio_wasm_bg.wasm "wasm/flowmostbio-$HASH.wasm"

cat > wasm/loader.js <<EOF
import init from './flowmostbio_wasm.js?v=$HASH';
init(new URL('./flowmostbio-$HASH.wasm', import.meta.url));
EOF

sed -i "s|loader\.js?v=[^\"']*|loader.js?v=$HASH|" index.html
echo "wasm hash: $HASH"
