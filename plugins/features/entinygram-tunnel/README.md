# entinyGram Tunnel

Android 8+ plugin for Telegram's native proxy path. Calls and other network clients may use a different route.

## Automatic connection

On a new installation, enabling the plugin starts the local authenticated SOCKS5 listener and checks Telegram over TLS WebSocket. No gateway, clipboard access or credentials are needed for this mode. The Tunnel switch shows an active session including retries. Wait for Verified before relying on the route. Stop restores the saved proxy and disables startup until you turn the tunnel on again.

Existing installations keep their settings. Stop the current session, enable Automatic Telegram WebSocket and turn on Tunnel to opt in. Stop other proxy managers first.

The engine maps known production DC addresses to `kws1.web.telegram.org` through `kws5.web.telegram.org` on port 443, validates TLS and the binary WebSocket upgrade and relays the client's existing obfuscated MTProto stream unchanged. See [Telegram transports](https://core.telegram.org/mtproto/transports). The network must allow DNS and WebSocket access to Telegram. There is no third-party relay or raw TCP fallback. Unknown addresses including unlisted media/CDN destinations are rejected. If a network blocks Telegram Web or a destination is unsupported, use a trusted manual gateway instead.

Known Android test DC addresses (DC1–3, IPv4 and IPv6) use the separate `/apiws_test` path. Production addresses stay on `/apiws`. The plugin never changes account environments.

## Manual connection

Enter a trusted HTTPS CONNECT proxy or copy a host:port or https://host:port and select Import HTTPS gateway. Only this action reads the clipboard. Confirming the address switches to manual mode and clears any previous custom SNI on import. Manual sessions require a tap to start after reload.

1. Stop other proxy managers including Proxy Tools. Enter a DNS name or IPv4 address and port (default 443). An optional DNS override sets both SNI and the verified certificate identity. Only use a name you trust.
2. Select Economy, Balanced or Responsive (90/45/20 second checks and 8/16/32 KiB buffers). Connect and optionally enter HTTP Basic credentials. The password prompt is visible. Credentials are session-only. Endpoint, SNI and profile are stored locally.
3. The previous route remains until a Telegram probe returns successfully and downstream data is observed. Then the local authenticated SOCKS5 bridge is applied to all accounts. Verified describes a sampled check on the selected account. This is not a kill switch. Avoid changing proxy settings during a session.
4. Failed checks retry after 5, 10, 20, 40 and then 60 seconds. Existing routes stay in place on probe failure. Each new stream opens a fresh TLS connection. Tap Reconnect or the optional Pill Stack entry to drop streams and recheck. The pill requires a compatible host and selection in Pill Stack. Background checks depend on Android keeping the process running. An enabled automatic session restarts when the plugin loads again.
5. Optional sharing binds one assigned private IPv4 address after verification. Use only a trusted LAN. Clients need SOCKS5 with numeric destinations, username tg and the generated password. LAN authentication is in cleartext. Anyone with these credentials on a reachable private network can use the gateway. Stop to revoke and restore saved app proxy settings.

The JVM grant loads the bundled DEX and accesses Telegram routing and optional Pill Stack APIs. The fs grant supports local storage. No traffic logs. The gateway can observe destinations and traffic metadata.

## Development

Install workspace dependencies, JDK 17+, Android platform 35 and build tools 35.0.0. Set ANDROID_HOME or override ANDROID_JAR and D8. Run bash build-native.sh, bun run check and bun run build. Generated DEX source is excluded from Git. Run bash test/run.sh and node test/settings.mjs (Node 24). On Android verify restoration with an existing proxy, failed first probe, Wi-Fi changes, background resume, account changes, LAN revocation and plugin unload.
