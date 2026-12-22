#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
javac --release 8 -d "$out" native/Recovery.java test/RecoveryTest.java
java -cp "$out" eg.tv.RecoveryTest
