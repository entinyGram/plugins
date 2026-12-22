#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
android=${ANDROID_JAR:-$sdk/platforms/android-35/android.jar}
if [[ ! -f "$android" ]]; then echo "Set ANDROID_JAR to an Android 26+ platform jar" >&2; exit 1; fi
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
kotlinc -jvm-target 1.8 -Xlambdas=class -cp "$android" abi/*.kt native/*.kt -d "$out/classes"
stdlib=${KOTLIN_STDLIB:-$(dirname "$(readlink -f "$(command -v kotlinc)")")/../lib/kotlin-stdlib.jar}
r8=${R8_JAR:-$sdk/build-tools/35.0.0/lib/d8.jar}
(cd "$out/classes" && zip -q -r "$out/plugin.jar" eg && zip -q -r "$out/host.jar" org)
cat > "$out/rules.pro" <<'RULES'
-keep public class eg.backup.BackupScreen { public *; }
-repackageclasses 'eg.backup.internal'
-dontwarn org.jetbrains.annotations.**
-dontwarn kotlin.reflect.jvm.internal.**
RULES
java -cp "$r8" com.android.tools.r8.R8 --release --min-api 26 --lib "$android" \
    --classpath "$out/host.jar" --pg-conf "$out/rules.pro" --output "$out" "$out/plugin.jar" "$stdlib"
test ! -e "$out/classes2.dex"
bun verify-dex.ts "$out/classes.dex"
printf "export default '%s'\n" "$(base64 < "$out/classes.dex" | tr -d '\n')" > "$out/dex.ts"
mv "$out/dex.ts" src/dex.ts
