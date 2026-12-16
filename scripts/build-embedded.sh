#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:?Usage: build-embedded.sh <version> [raw_dir]}"
RAW_DIR="${2:-}"
APP_ID="com.bandainamcoent.idolmaster_gakuen"
TOOLS_DIR="${TOOLS_DIR:-tools}"
BUILD_DIR="${BUILD_DIR:-build}"
OUTPUT="Gaku_${VERSION}_embedded.apk"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/apks"

if [ -z "$RAW_DIR" ]; then
  RAW_DIR="$BUILD_DIR/raw"
  python3 scripts/fetch_apk.py fetch "$VERSION" "$RAW_DIR"
fi

if [ ! -d "$RAW_DIR" ]; then
  echo "Input directory not found: $RAW_DIR" >&2
  exit 1
fi

XAPK_FILE="$(find "$RAW_DIR" -type f -name '*.xapk' -print -quit)"
if [ -n "$XAPK_FILE" ]; then
  echo "Extracting split APKs from $(basename "$XAPK_FILE")..."
  python3 - "$XAPK_FILE" "$BUILD_DIR/apks" <<'PY'
import os
import shutil
import sys
import zipfile

xapk_path, out_dir = sys.argv[1], sys.argv[2]
count = 0
with zipfile.ZipFile(xapk_path) as zf:
    for info in zf.infolist():
        if info.is_dir() or not info.filename.endswith(".apk"):
            continue
        target = os.path.join(out_dir, os.path.basename(info.filename))
        with zf.open(info) as src, open(target, "wb") as dst:
            shutil.copyfileobj(src, dst)
        count += 1

if count == 0:
    raise SystemExit(f"No .apk files found inside {xapk_path}")
PY
else
  mapfile -t RAW_APKS < <(find "$RAW_DIR" -type f -name '*.apk' | sort)
  if [ "${#RAW_APKS[@]}" -eq 0 ]; then
    echo "No .apk or .xapk files found in $RAW_DIR" >&2
    exit 1
  fi
  for apk in "${RAW_APKS[@]}"; do
    cp "$apk" "$BUILD_DIR/apks/$(basename "$apk")"
  done
fi

bash scripts/verify-apk.sh "$VERSION" "$BUILD_DIR/apks"

java -jar "$TOOLS_DIR/apkeditor.jar" m -i "$BUILD_DIR/apks" -o "$BUILD_DIR/Gaku_${VERSION}.apk"
java -jar "$TOOLS_DIR/lspatch.jar" "$BUILD_DIR/Gaku_${VERSION}.apk" -m "$TOOLS_DIR/Localify.apk" -o "$BUILD_DIR" --force

PATCHED_APK="$(find "$BUILD_DIR" -maxdepth 1 -type f -name '*.apk' ! -name "Gaku_${VERSION}.apk" -print -quit)"
test -n "$PATCHED_APK"
mv "$PATCHED_APK" "$BUILD_DIR/$OUTPUT"
sha256sum "$BUILD_DIR/$OUTPUT" > "$BUILD_DIR/${OUTPUT}.sha256"
