#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
android=${ANDROID_JAR:-$sdk/platforms/android-35/android.jar}
dex=("${D8:-$sdk/build-tools/35.0.0/d8}")
if [[ -n "${R8_JAR:-}" ]]; then dex=(java -cp "$R8_JAR" com.android.tools.r8.D8); fi
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
compiler=(javac --release 8)
if [[ -n "${ECJ_JAR:-}" ]]; then compiler=(java -jar "$ECJ_JAR" -1.8 -proc:none); fi
"${compiler[@]}" -cp "$android" -d "$out" native/*.java
"${dex[@]}" --min-api 26 --lib "$android" --output "$out" "$out"/eg/tunnel/*.class
test ! -e "$out/classes2.dex"
printf "export default '%s'\n" "$(base64 < "$out/classes.dex" | tr -d '\n')" > "$out/dex.ts"
mv "$out/dex.ts" src/dex.ts
