#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:?Usage: verify-apk.sh <version> <apks_dir>}"
APKS_DIR="${2:?Usage: verify-apk.sh <version> <apks_dir>}"
APP_ID="com.bandainamcoent.idolmaster_gakuen"
TOOLS_DIR="${TOOLS_DIR:-tools}"
# Official Google Play App Signing certificate SHA-256 for com.bandainamcoent.idolmaster_gakuen.
EXPECTED_CERT_SHA256="${EXPECTED_CERT_SHA256:-adb9f0cb6bb3aa06f99ec15826dbbca7251f88369d38f1b4da5c5bc46ef3e950}"

find_apksigner() {
  if [ -n "${APKSIGNER:-}" ] && [ -x "$APKSIGNER" ]; then
    echo "$APKSIGNER"
    return 0
  fi
  if command -v apksigner >/dev/null 2>&1; then
    command -v apksigner
    return 0
  fi
  local sdk_root candidate
  for sdk_root in "${ANDROID_HOME:-}" "${ANDROID_SDK_ROOT:-}" "/usr/local/lib/android/sdk"; do
    if [ -n "$sdk_root" ] && [ -d "$sdk_root/build-tools" ]; then
      candidate="$(find "$sdk_root/build-tools" -maxdepth 2 -type f -name apksigner | sort -V | tail -n 1)"
      if [ -n "$candidate" ] && [ -x "$candidate" ]; then
        echo "$candidate"
        return 0
      fi
    fi
  done
  echo "apksigner not found. Set APKSIGNER or install Android SDK build-tools." >&2
  return 1
}

APKSIGNER_BIN="$(find_apksigner)"

mapfile -t APKS < <(find "$APKS_DIR" -maxdepth 1 -type f -name '*.apk' | sort)
if [ "${#APKS[@]}" -eq 0 ]; then
  echo "No .apk files found in $APKS_DIR" >&2
  exit 1
fi

FOUND_MATCHING_VERSION=0
EXPECTED_VERSION_CODE=""

for apk in "${APKS[@]}"; do
  echo "Verifying signature: $(basename "$apk")"
  cert_output="$("$APKSIGNER_BIN" verify --print-certs "$apk" 2>&1)"

  mapfile -t digests < <(
    printf '%s\n' "$cert_output" \
      | tr -d '\r' \
      | sed -nE 's/^((V[0-9.]+[[:space:]]+)?Signer[[:space:]#(:].*)certificate SHA-256 digest:[[:space:]]*([0-9a-fA-F:]+)[[:space:]]*$/\3/p' \
      | tr -d ':' \
      | tr '[:upper:]' '[:lower:]'
  )

  if [ "${#digests[@]}" -eq 0 ]; then
    echo "No signer certificate SHA-256 found for $apk" >&2
    printf '%s\n' "$cert_output" >&2
    exit 1
  fi

  for digest in "${digests[@]}"; do
    if [ "$digest" != "$EXPECTED_CERT_SHA256" ]; then
      echo "Unexpected signing certificate for $apk: got $digest, expected $EXPECTED_CERT_SHA256" >&2
      exit 1
    fi
  done

  info_output="$(java -jar "$TOOLS_DIR/apkeditor.jar" info -i "$apk")"
  pkg="$(printf '%s\n' "$info_output" | sed -nE 's/^package="([^"]+)"$/\1/p' | head -n 1)"
  vcode="$(printf '%s\n' "$info_output" | sed -nE 's/^VersionCode="([^"]+)"$/\1/p' | head -n 1)"
  ver="$(printf '%s\n' "$info_output" | sed -nE 's/^VersionName="([^"]+)"$/\1/p' | head -n 1)"

  if [ "$pkg" != "$APP_ID" ]; then
    echo "Unexpected package name in $apk: got '${pkg}', expected '${APP_ID}'" >&2
    exit 1
  fi

  if [ -n "$vcode" ]; then
    if [ -z "$EXPECTED_VERSION_CODE" ]; then
      EXPECTED_VERSION_CODE="$vcode"
    elif [ "$vcode" != "$EXPECTED_VERSION_CODE" ]; then
      echo "VersionCode mismatch in $apk: got '${vcode}', expected '${EXPECTED_VERSION_CODE}'" >&2
      exit 1
    fi
  fi

  if [ -n "$ver" ]; then
    if [ "$ver" != "$VERSION" ]; then
      echo "Version mismatch in $apk: got '${ver}', expected '${VERSION}'" >&2
      exit 1
    fi
    FOUND_MATCHING_VERSION=1
  fi
done

if [ "$FOUND_MATCHING_VERSION" -ne 1 ]; then
  echo "No APK in $APKS_DIR declared VersionName=${VERSION}" >&2
  exit 1
fi

echo "Verified ${#APKS[@]} APK(s): package=${APP_ID}, version=${VERSION}, cert=${EXPECTED_CERT_SHA256}"
