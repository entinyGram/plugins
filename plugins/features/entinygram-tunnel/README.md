# entinyGram Tunnel

Android 8+ plugin for Telegram's native proxy path. Calls and other network clients may use a different route.

## Automatic connection

On a new installation, enabling the plugin starts the local authenticated SOCKS5 listener and checks Telegram over TLS WebSocket. No gateway, clipboard access or credentials are needed for this mode. The Tunnel switch shows an active session including retries. Wait for Verified before relying on the route. Stop restores the saved proxy and disables startup until you turn the tunnel on again.

Existing installations keep their settings. Stop the current session, enable Automatic Telegram WebSocket and turn on Tunnel to opt in. Stop other proxy managers first.

The engine maps known production DC addresses to `kws1.web.telegram.org` through `kws5.web.telegram.org` on port 443, validates TLS and the binary WebSocket upgrade and relays the client's existing obfuscated MTProto stream unchanged. See [Telegram transports](https://core.telegram.org/mtproto/transports). The network must allow DNS and WebSocket access to Telegram. There is no third-party relay or raw TCP fallback. Unknown addresses including unlisted media/CDN destinations are rejected. If a network blocks Telegram Web or a destination is unsupported, use a trusted manual gateway instead.

Known Android test DC addresses (DC1–3, IPv4 and IPv6) use the separate `/apiws_test` path. Production addresses stay on `/apiws`. The plugin never changes account environments.

## Connection options

Stop the tunnel before changing these settings. They apply to automatic and manual routes.

- **Address order** defaults to the system resolver order for the first address family. Prefer IPv4 or IPv6 to change the starting family. The dialer interleaves both families, starts a second TCP attempt after 250 ms or immediately on failure, and keeps at most two attempts active per connection. The TCP budget is ten seconds after DNS resolution. Only the winner proceeds to TLS. TCP keepalive and TCP_NODELAY are enabled.
- **Split TLS ClientHello** is experimental and off by default. It divides the first eligible handshake record into payloads of 6, 98, 1 and the remaining bytes. The handshake content, SNI and certificate verification stay unchanged. A temporary loopback listener accepts only the paired local socket, then closes. Each connection uses two extra sockets and relay tasks. Disable this option if the server rejects fragmented records.
- These options require working DNS and connectivity. There is no external resolver, raw packet injection or decoy host. This is an independent implementation inspired by [PattNG presets](https://github.com/patterniha/PattNG/blob/f636dea4c39f7185837840d16ae3fc1b48abb491/V2rayNG/app/src/main/res/values/arrays.xml) and its socket options. It does not implement Decoy222 or load Xray.

## Advanced TLS Settings

Stop the tunnel to edit settings. They apply to both Telegram WebSocket and manual CONNECT connections. Upgrading preserves the old split toggle and gateway. Reset TLS settings keeps the gateway and saved profiles.

- Native and the PattNG-compatible `unsafe` label both use Android's TLS provider. Neither simulates a browser or Go fingerprint. Chain and hostname verification stay on.
- Auto allows enabled TLS 1.2 and 1.3. Selecting an unavailable version is rejected. Android controls TLS 1.3 suites. The TLS 1.2 picker and colon-separated custom list accept enabled ECDHE RSA/ECDSA suites with AES-GCM or ChaCha20-Poly1305. The two PattNG-derived cipher presets use the supported AEAD subset in preferred order and select TLS 1.2. A provider may reorder suites.
- Save up to 12 named profiles. Test profile runs a single Telegram probe through a temporary local listener, releases the route lock, and never applies the route. Saved profiles can also be tested without replacing the current profile. Manual credentials are requested per test. Clipboard export includes only the active TLS settings. Import accepts a full profile or a bare TCP mask after review.
- The supported finalMask subset is one to four ordered TCP fragment rules for the first ClientHello. The optional first `tlshello` rule splits TLS records. Subsequent `1-1` rules split writes, which the OS may coalesce. Other packet ranges, UDP noise, merge, zero-length fragments and unknown keys are rejected. No Xray runtime is used.

Example profile for clipboard import

```json
{
  "fingerprint": "unsafe",
  "version": "auto",
  "cipherSuites": "",
  "finalMask": {
    "tcp": [
      {"type":"fragment","settings":{"packets":"tlshello","lengths":["6","98","1"],"delays":["0"],"maxSplit":"4"}},
      {"type":"fragment","settings":{"packets":"1-1","lengths":["114","1"],"delays":["1"],"maxSplit":"11"}}
    ]
  }
}
```

Lengths (1–16384 bytes) and delays (0–200 ms) accept up to 32 numbers or inclusive ranges such as `"8-16"`. The last value repeats. maxSplit limits the number of parts, with zero using the safety cap of 512. The handshake fails closed above 2048 writes or 1500 ms of requested delays. Blank finalMask input disables fragmentation.

## Manual connection

Enter a trusted HTTPS CONNECT proxy or copy a host:port or https://host:port and select Import HTTPS gateway. Only explicit import actions read the clipboard. Confirming the address switches to manual mode and clears any previous custom SNI on import. Manual sessions require a tap to start after reload.

1. Stop other proxy managers including Proxy Tools. Enter a DNS name or IPv4 address and port (default 443). An optional DNS override sets both SNI and the verified certificate identity. Only use a name you trust.
2. Select Economy, Balanced or Responsive (90/45/20 second checks and 8/16/32 KiB buffers). Connect and optionally enter HTTP Basic credentials. The password prompt is visible. Credentials are session-only. Endpoint, SNI and profile are stored locally.
3. The previous route remains until a Telegram probe returns successfully and downstream data is observed. Then the local authenticated SOCKS5 bridge is applied to all accounts. Verified describes a sampled check on the selected account. This is not a kill switch. Avoid changing proxy settings during a session.
4. Failed checks retry after 5, 10, 20, 40 and then 60 seconds. Existing routes stay in place on probe failure. Each new stream opens a fresh TLS connection. Tap Reconnect or the optional Pill Stack entry to drop streams and recheck. The pill requires a compatible host and selection in Pill Stack. Background checks depend on Android keeping the process running. An enabled automatic session restarts when the plugin loads again.
5. Optional sharing binds one assigned private IPv4 address after verification. Use only a trusted LAN. Clients need SOCKS5 with numeric destinations, username tg and the generated password. LAN authentication is in cleartext. Anyone with these credentials on a reachable private network can use the gateway. Stop to revoke and restore saved app proxy settings.

The JVM grant loads the bundled DEX and accesses Telegram routing and optional Pill Stack APIs. The fs grant supports local storage. No traffic logs. The gateway can observe destinations and traffic metadata.

## Development

Install workspace dependencies, JDK 17+, Android platform 35 and build tools 35.0.0. Set ANDROID_HOME or override ANDROID_JAR and D8. Run bash build-native.sh, bun run check and bun run build. Generated DEX source is excluded from Git. Run bash test/run.sh and node test/settings.mjs (Node 24). On Android verify restoration with an existing proxy, failed first probe, Wi-Fi changes, background resume, account changes, LAN revocation and plugin unload.
