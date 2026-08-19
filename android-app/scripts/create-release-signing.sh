#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SIGNING_DIR="$ROOT_DIR/signing"
KEYSTORE_FILE="$SIGNING_DIR/wanderingfiction-release.jks"
PROPERTIES_FILE="$ROOT_DIR/keystore.properties"

if [[ -e "$KEYSTORE_FILE" || -e "$PROPERTIES_FILE" ]]; then
  echo "Release signing already exists; refusing to replace it." >&2
  exit 1
fi

if [[ -z "${JAVA_HOME:-}" ]]; then
  echo "JAVA_HOME must point to JDK 17." >&2
  exit 1
fi

umask 077
mkdir -p "$SIGNING_DIR"
PASSWORD="$(openssl rand -hex 32)"

"$JAVA_HOME/bin/keytool" \
  -genkeypair \
  -keystore "$KEYSTORE_FILE" \
  -storepass "$PASSWORD" \
  -keypass "$PASSWORD" \
  -alias wanderingfiction \
  -keyalg RSA \
  -keysize 3072 \
  -validity 10000 \
  -dname "CN=WanderingFiction, OU=Mobile, O=WanderingFiction, L=Hangzhou, ST=Zhejiang, C=CN"

printf '%s\n' \
  "storeFile=signing/wanderingfiction-release.jks" \
  "storePassword=$PASSWORD" \
  "keyAlias=wanderingfiction" \
  "keyPassword=$PASSWORD" \
  > "$PROPERTIES_FILE"

chmod 600 "$PROPERTIES_FILE" "$KEYSTORE_FILE"
echo "Release signing created at $KEYSTORE_FILE"
