# entinyGram Tunnel

Use the Tunnel switch to start or stop all accounts. On first use it opens gateway setup. To avoid typing, copy a trusted host:port or https://host:port, choose Import HTTPS gateway and confirm the address. Only this action reads the clipboard. Import clears any custom SNI. The saved address is reused on subsequent starts. The switch indicates an active session, including retries. Wait for Verified before relying on the route.

Optional Android 8+ plugin. Requires a trusted TLS gateway accepting HTTP/1.1 CONNECT to numeric Telegram destinations. No bundled endpoint, VPN, external app, native Hellgram engine or device-wide routing. Only Telegram's native proxy path is affected. Calls and other network clients may use a different route.

1. Stop other proxy managers including Proxy Tools. Enter a DNS name or IPv4 address and port (default 443). An optional DNS override sets both SNI and the verified certificate identity. Only use a name you trust.
2. Select Economy, Balanced or Responsive (90/45/20 second checks and 8/16/32 KiB buffers). Connect and optionally enter HTTP Basic credentials. The password prompt is visible. Credentials are session-only. Endpoint, SNI and profile are stored locally.
3. The previous route remains until a Telegram probe returns successfully and downstream data is observed. Then the local authenticated SOCKS5 bridge is applied to all accounts. Verified describes a sampled check on the selected account. This is not a kill switch. Avoid changing proxy settings during a session.
4. Failed checks retry after 5, 10, 20, 40 and then 60 seconds. Existing routes stay in place on probe failure. Each new stream opens a fresh TLS connection. Tap Reconnect or the optional Pill Stack entry to drop streams and recheck. The pill requires a compatible host and selection in Pill Stack. Background checks depend on Android keeping the process running. After process death reconnect manually.
5. Optional sharing binds one assigned private IPv4 address after verification. Use only a trusted LAN. Clients need SOCKS5 with numeric destinations, username tg and the generated password. LAN authentication is in cleartext. Anyone with these credentials on a reachable private network can use the gateway. Stop to revoke and restore saved app proxy settings.

The JVM grant loads the bundled DEX and accesses Telegram routing and optional Pill Stack APIs. The fs grant supports local storage. No traffic logs. The gateway can observe destinations and traffic metadata.

## Development

Install workspace dependencies, JDK 17+, Android platform 35 and build tools 35.0.0. Set ANDROID_HOME or override ANDROID_JAR and D8. Run bash build-native.sh, bun run check and bun run build. Generated DEX source is excluded from Git. Run bash test/run.sh and node test/settings.mjs (Node 24). On Android verify restoration with an existing proxy, failed first probe, Wi-Fi changes, background resume, account changes, LAN revocation and plugin unload.
