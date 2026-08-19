#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ -z "${JAVA_HOME:-}" ]]; then
  HOMEBREW_JDK="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
  if [[ -d "$HOMEBREW_JDK" ]]; then
    export JAVA_HOME="$HOMEBREW_JDK"
  elif JAVA_HOME_DETECTED="$(/usr/libexec/java_home -v 17 2>/dev/null)"; then
    export JAVA_HOME="$JAVA_HOME_DETECTED"
  else
    echo "JDK 17 was not found." >&2
    exit 1
  fi
fi

if [[ -z "${ANDROID_HOME:-}" ]]; then
  HOMEBREW_ANDROID_HOME="/opt/homebrew/share/android-commandlinetools"
  DEFAULT_ANDROID_HOME="$HOME/Library/Android/sdk"
  if [[ -d "$HOMEBREW_ANDROID_HOME/platforms" ]]; then
    export ANDROID_HOME="$HOMEBREW_ANDROID_HOME"
  elif [[ -d "$DEFAULT_ANDROID_HOME/platforms" ]]; then
    export ANDROID_HOME="$DEFAULT_ANDROID_HOME"
  else
    echo "Android SDK was not found." >&2
    exit 1
  fi
fi

cd "$ROOT_DIR"
exec ./gradlew "$@"
