#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$ROOT_DIR/version.properties"

DEPLOY_HOST="${WF_DEPLOY_HOST:-tianyang@39.97.40.93}"
DEPLOY_KEY="${WF_DEPLOY_KEY:-$HOME/.ssh/id_ed25519}"
APK_NAME="WanderingFiction-v$VERSION_NAME.apk"
APK="$ROOT_DIR/release/$APK_NAME"
CHECKSUM="$APK.sha256"
MANIFEST="$ROOT_DIR/release/android-release.json"
REMOTE_DIR="/var/www/wanderingfiction/downloads"

for file in "$APK" "$CHECKSUM" "$MANIFEST"; do
  if [[ ! -f "$file" ]]; then
    echo "Missing release artifact: $file" >&2
    exit 1
  fi
done

scp -i "$DEPLOY_KEY" "$APK" "$CHECKSUM" "$MANIFEST" "$DEPLOY_HOST:/tmp/"
ssh -i "$DEPLOY_KEY" "$DEPLOY_HOST" bash -s -- "$APK_NAME" "$REMOTE_DIR" <<'REMOTE'
set -euo pipefail
APK_NAME="$1"
REMOTE_DIR="$2"
install -m 644 "/tmp/$APK_NAME" "$REMOTE_DIR/$APK_NAME"
install -m 644 "/tmp/$APK_NAME.sha256" "$REMOTE_DIR/$APK_NAME.sha256"
install -m 644 /tmp/android-release.json "$REMOTE_DIR/android-release.json"
cp "$REMOTE_DIR/$APK_NAME" "$REMOTE_DIR/WanderingFiction-latest.apk"
SHA256="$(sha256sum "$REMOTE_DIR/$APK_NAME" | awk '{print $1}')"
printf '%s  %s\n' "$SHA256" "WanderingFiction-latest.apk" \
  > "$REMOTE_DIR/WanderingFiction-latest.apk.sha256"
chmod 644 "$REMOTE_DIR/WanderingFiction-latest.apk" \
  "$REMOTE_DIR/WanderingFiction-latest.apk.sha256"
rm -f "/tmp/$APK_NAME" "/tmp/$APK_NAME.sha256" /tmp/android-release.json
cd "$REMOTE_DIR"
sha256sum -c "$APK_NAME.sha256"
sha256sum -c WanderingFiction-latest.apk.sha256
REMOTE

echo "Published: https://wanderingfiction.xyz/downloads/$APK_NAME"
