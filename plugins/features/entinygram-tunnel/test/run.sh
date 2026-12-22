#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
compiler=(javac --release 8)
if [[ -n "${ECJ_JAR:-}" ]]; then compiler=(java -jar "$ECJ_JAR" -1.8 -proc:none); fi
"${compiler[@]}" -d "$out" native/Merge.java native/UdpNoise.java native/UdpRelay.java native/TlsProfile.java native/Dialer.java native/HelloRecords.java native/TelegramWs.java native/Tunnel.java native/RouteLease.java test/*.java
java -cp "$out" eg.tunnel.TunnelTest
java -cp "$out" eg.tunnel.FinalMaskTest
java -cp "$out" eg.tunnel.DialerTest
java -cp "$out" eg.tunnel.TelegramWsTest
java -cp "$out" eg.tunnel.RouteLeaseTest
keytool -genkeypair -alias loopback -keyalg RSA -keystore "$out/test.p12" -storepass changeit \
    -dname CN=loopback -ext SAN=ip:127.0.0.1,dns:gateway.test -validity 1 -noprompt
java -cp "$out" -Djava.net.preferIPv4Stack=true \
    -Djavax.net.ssl.keyStore="$out/test.p12" -Djavax.net.ssl.keyStorePassword=changeit \
    -Djavax.net.ssl.trustStore="$out/test.p12" -Djavax.net.ssl.trustStorePassword=changeit eg.tunnel.TlsTest
