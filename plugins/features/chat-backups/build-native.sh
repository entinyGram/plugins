#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
android=${ANDROID_JAR:-$sdk/platforms/android-35/android.jar}
if [[ ! -f "$android" ]]; then echo "Set ANDROID_JAR to an Android 26+ platform jar" >&2; exit 1; fi
if [[ -n "${R8_JAR:-}" ]]; then
    dex=(java -cp "$R8_JAR" com.android.tools.r8.D8)
else
    dex=("${D8:-$sdk/build-tools/35.0.0/d8}")
fi
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
kotlinc -jvm-target 1.8 -Xlambdas=class -cp "$android" abi/*.kt native/*.kt -d "$out/classes"
# No Telegram or Kotlin runtime classes in the DEX.
(cd "$out/classes" && zip -q -r "$out/plugin.jar" eg)
"${dex[@]}" --min-api 26 --lib "$android" --classpath "$out/classes" --output "$out" "$out/plugin.jar"
test ! -e "$out/classes2.dex"
printf "export default '%s'\n" "$(base64 < "$out/classes.dex" | tr -d '\n')" > "$out/dex.ts"
mv "$out/dex.ts" src/dex.ts
