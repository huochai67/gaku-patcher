#!/usr/bin/env bash
set -euo pipefail

TOOLS_DIR="${TOOLS_DIR:-tools}"
mkdir -p "$TOOLS_DIR"

download() {
  local url="$1"
  local output="$2"
  curl --fail --location --retry 3 --retry-all-errors --output "$output" "$url"
}

download "https://github.com/EFForg/apkeep/releases/download/1.0.0/apkeep-x86_64-unknown-linux-gnu" "$TOOLS_DIR/apkeep"
echo "a23579a3ba366d25a6d69848189b983d65662f4ecf4b9e11e16510811659de4e  $TOOLS_DIR/apkeep" | sha256sum --check --strict
chmod +x "$TOOLS_DIR/apkeep"

download "https://github.com/REAndroid/APKEditor/releases/download/V1.4.9/APKEditor-1.4.9.jar" "$TOOLS_DIR/apkeditor.jar"
echo "a9cd40df818845456be6d696de6110c89edf4b0a0580cb83438ed6b25a366e67  $TOOLS_DIR/apkeditor.jar" | sha256sum --check --strict

# LSPatch does not publish a release checksum; the version and immutable asset are pinned.
download "https://github.com/LSPosed/LSPatch/releases/download/v0.6/jar-v0.6-398-release.jar" "$TOOLS_DIR/lspatch.jar"
download "https://gitea.tendokyu.moe/Maji/gakumas-localify-en/releases/download/latest/Localify.apk" "$TOOLS_DIR/Localify.apk"
