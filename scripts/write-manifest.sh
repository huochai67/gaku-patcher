#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:?Usage: write-manifest.sh <version>}"
BUILD_DIR="${BUILD_DIR:-build}"
APK="$BUILD_DIR/Gaku_${VERSION}_embedded.apk"
SHA256="$(cut -d ' ' -f 1 "${APK}.sha256")"
SIZE="$(stat --format=%s "$APK")"

jq --null-input \
  --arg version "$VERSION" \
  --arg asset "Gaku_${VERSION}_embedded.apk" \
  --arg sha256 "$SHA256" \
  --argjson size "$SIZE" \
  --arg createdAt "$(date --utc +%Y-%m-%dT%H:%M:%SZ)" \
  '{version: $version, asset: $asset, sha256: $sha256, size: $size, createdAt: $createdAt}' > manifest.json
