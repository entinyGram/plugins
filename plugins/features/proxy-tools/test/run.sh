#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node --import tsx test/list.mjs
node test/settings.mjs
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
compiler=(javac --release 8)
if [[ -n "${ECJ_JAR:-}" ]]; then compiler=(java -jar "$ECJ_JAR" -1.8 -proc:none); fi
"${compiler[@]}" -d "$out" native/Tunnel.java test/*.java
java -cp "$out" eg.proxy.TunnelTest
keytool -genkeypair -alias loopback -keyalg RSA -keystore "$out/test.p12" -storepass changeit \
    -dname CN=loopback -ext SAN=ip:127.0.0.1 -validity 1 -noprompt
java -cp "$out" -Djava.net.preferIPv4Stack=true \
    -Djavax.net.ssl.keyStore="$out/test.p12" -Djavax.net.ssl.keyStorePassword=changeit \
    -Djavax.net.ssl.trustStore="$out/test.p12" -Djavax.net.ssl.trustStorePassword=changeit eg.proxy.TlsTest
