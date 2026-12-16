#!/usr/bin/env bash
set -euo pipefail

TOOLS_DIR="${TOOLS_DIR:-tools}"
mkdir -p "$TOOLS_DIR"

download() {
  local url="$1"
  local output="$2"
  curl --fail --location --retry 3 --retry-all-errors --output "$output" "$url"
}

verify_sha256() {
  local expected="$1"
  local file="$2"
  printf '%s  %s\n' "$expected" "$file" | sha256sum -c -
}

download "https://github.com/REAndroid/APKEditor/releases/download/V1.4.9/APKEditor-1.4.9.jar" "$TOOLS_DIR/apkeditor.jar"
verify_sha256 "a9cd40df818845456be6d696de6110c89edf4b0a0580cb83438ed6b25a366e67" "$TOOLS_DIR/apkeditor.jar"

# LSPatch does not publish a release checksum; the version and immutable asset are pinned.
download "https://github.com/LSPosed/LSPatch/releases/download/v0.6/jar-v0.6-398-release.jar" "$TOOLS_DIR/lspatch.jar"

LOCALIFY_API="https://git.chinosk6.cn/api/v1/repos/chinosk/gkms-local/releases/latest"
LOCALIFY_INFO="$(curl --fail --location --retry 3 --retry-all-errors --silent --show-error "$LOCALIFY_API" | python3 -c '
import json, sys

rel = json.load(sys.stdin)
tag = rel.get("tag_name") or "unknown"
apks = [a for a in rel.get("assets", []) if str(a.get("name", "")).lower().endswith(".apk")]
if not apks:
    raise SystemExit(f"No .apk asset found in {tag} release")
asset = next((a for a in apks if "localify" in str(a.get("name", "")).lower()), apks[0])
url = str(asset.get("browser_download_url", ""))
if not url.startswith("https://git.chinosk6.cn/"):
    raise SystemExit(f"Unexpected Localify download URL: {url}")
print(tag)
print(asset["name"])
print(url)
')"
LOCALIFY_TAG="$(printf '%s\n' "$LOCALIFY_INFO" | sed -n '1p')"
LOCALIFY_NAME="$(printf '%s\n' "$LOCALIFY_INFO" | sed -n '2p')"
LOCALIFY_URL="$(printf '%s\n' "$LOCALIFY_INFO" | sed -n '3p')"
echo "Downloading Localify plugin ${LOCALIFY_NAME} (${LOCALIFY_TAG})..."
download "$LOCALIFY_URL" "$TOOLS_DIR/Localify.apk"
