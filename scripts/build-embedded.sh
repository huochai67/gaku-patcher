#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:?Usage: build-embedded.sh <version>}"
APP_ID="com.bandainamcoent.idolmaster_gakuen"
TOOLS_DIR="${TOOLS_DIR:-tools}"
BUILD_DIR="${BUILD_DIR:-build}"
OUTPUT="Gaku_${VERSION}_embedded.apk"

: "${PLAY_EMAIL:?PLAY_EMAIL is required}"
: "${AAS_TOKEN:?AAS_TOKEN is required}"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"

"$TOOLS_DIR/apkeep" -a "$APP_ID" -d google-play -o locale=jp,timezone=UTC+9,split_apk=1,include_additional_files=true -e "$PLAY_EMAIL" -t "$AAS_TOKEN" "$BUILD_DIR"
java -jar "$TOOLS_DIR/apkeditor.jar" m -i "$BUILD_DIR/$APP_ID" -o "$BUILD_DIR/Gaku_${VERSION}.apk"
java -jar "$TOOLS_DIR/lspatch.jar" "$BUILD_DIR/Gaku_${VERSION}.apk" -m "$TOOLS_DIR/Localify.apk" -o "$BUILD_DIR" --force

PATCHED_APK="$(find "$BUILD_DIR" -maxdepth 1 -type f -name '*.apk' ! -name "Gaku_${VERSION}.apk" -print -quit)"
test -n "$PATCHED_APK"
mv "$PATCHED_APK" "$BUILD_DIR/$OUTPUT"
sha256sum "$BUILD_DIR/$OUTPUT" > "$BUILD_DIR/${OUTPUT}.sha256"
