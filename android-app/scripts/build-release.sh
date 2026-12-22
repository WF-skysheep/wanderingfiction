#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "$ROOT_DIR/version.properties"
VERSION="$VERSION_NAME"
SOURCE_APK="$ROOT_DIR/app/build/outputs/apk/release/app-release.apk"
RELEASE_DIR="$ROOT_DIR/release"
RELEASE_APK="$RELEASE_DIR/WanderingFiction-v$VERSION.apk"
RELEASE_MANIFEST="$RELEASE_DIR/android-release.json"

"$ROOT_DIR/scripts/run-gradle.sh" clean :app:testReleaseUnitTest :app:assembleRelease :app:lintRelease

mkdir -p "$RELEASE_DIR"
cp "$SOURCE_APK" "$RELEASE_APK"
(cd "$RELEASE_DIR" && shasum -a 256 "$(basename "$RELEASE_APK")") \
  > "$RELEASE_APK.sha256"
chmod 644 "$RELEASE_APK" "$RELEASE_APK.sha256"

node - "$ROOT_DIR" "$VERSION_CODE" "$VERSION_NAME" "$RELEASE_APK" "$RELEASE_MANIFEST" <<'NODE'
const fs = require('fs');
const path = require('path');
const [root, versionCode, versionName, apk, output] = process.argv.slice(2);
const notes = JSON.parse(fs.readFileSync(path.join(root, 'release-notes.json'), 'utf8'));
const sha256 = fs.readFileSync(`${apk}.sha256`, 'utf8').trim().split(/\s+/)[0];
const manifest = {
  schemaVersion: 1,
  versionCode: Number(versionCode),
  versionName,
  releasedAt: notes.releasedAt,
  title: notes.title,
  summary: notes.summary,
  notes: notes.notes,
  required: Boolean(notes.required),
  minimumAndroid: Number(notes.minimumAndroid || 24),
  apkUrl: `https://wanderingfiction.xyz/downloads/WanderingFiction-v${versionName}.apk`,
  sha256,
};
fs.writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
NODE
chmod 644 "$RELEASE_MANIFEST"

echo "Release APK: $RELEASE_APK"
echo "Release manifest: $RELEASE_MANIFEST"
