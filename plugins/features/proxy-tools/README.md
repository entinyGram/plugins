# Proxy Tools

Optional proxy controls for entinyGram on Android 8 or later. This plugin leaves the built-in proxy list menu alone. Open Settings → Plugins → Proxy Tools.

- Add a URL, import lines from the clipboard or a TXT file, or add a trusted HTTPS feed. Tap a feed to refresh. Hold it to remove it. Set an interval of 5–10,080 minutes to refresh while the plugin runs. Zero disables scheduling. An overdue feed is checked on plugin startup.
- Tap an entry to route Telegram accounts through it. Hold for a single check or to remove a manual entry. Check all runs two Telegram handshake checks at a time with a 15-second deadline per check. Failures never prune entries.
- Stop restores the proxy currently saved by entinyGram. Plugin selection is session-only. By default refresh does not switch a live connection, even when a feed drops an entry. Avoid simultaneous changes in the app's own proxy settings.
- VPN pause is optional. It disables the Telegram proxy while Android reports a VPN on the default network, then reapplies the selected route. Detection polls every second and may miss split tunnels. This can expose direct traffic during transitions. It is not a kill switch. Explicit checks and feed updates still contact their destinations.

## Fresh proxies and route selection in 1.2

- Choose your own trusted HTTPS sources. No public list is enabled by default. Update all sources checks each feed, retaining the last successful entries and timestamp on failure. The list combines equivalent supported URLs across sources and manual imports. Different credentials remain separate. Existing hourly schedules are read in minutes.
- **Connect fastest** runs a new Telegram handshake scan and selects the lowest successful latency. Failed checks and stale badge values cannot win. If every check fails the current route is retained.
- **Auto-select fastest proxy** is off by default. Enabling it allows recurring checks and automatic routing for all accounts, including proxies added by future feed updates. Checks use the refresh interval, or 20 minutes if scheduled downloads are disabled. Keep a working route for at least 10 minutes and switch only for a gain of at least 50 ms and 20%. A failed route may be replaced immediately. Long scans can take several minutes.
- **Connect on login screen** is a separate opt-in trigger. It checks the local list on LoginActivity resume if no plugin route is selected. Leaving the screen cancels pending selection. A route already applied remains active until stopped or replaced. This requires the host to load the plugin before login and expose both lifecycle hooks. It cannot bootstrap a fresh installation without the plugin running.
- Stop suspends both automatic triggers for this session. Manually connecting or enabling a trigger resumes automation. Explicit selection takes precedence over an in-flight scan. When VPN pause is enabled the automatic triggers check VPN state before scanning and again before switching.

## Quick actions in 1.1

Inspired by Proxy Save Pro 1.6.0 by @fox77e. The plugin implements these actions directly and does not require the other plugin. Disable overlapping sheet extensions before testing.

- Open a Telegram SOCKS or MTProto link. On supported layouts the extra row offers Copy, Connect/Disconnect and Save/Delete. Tap the latency badge to retry. Showing the row starts a network check. The original host controls remain available.
- Save and Delete affect the app's saved list. Connect saves the entry there and applies a session route through Proxy Tools. Disconnecting a plugin route restores the app's saved route. Disconnecting an active native route explicitly disables it in app preferences.
- Use the message bubble or selection menu for the first valid Telegram proxy link. A global clipboard shortcut and manual link prompt offer the same choices. Hold a Proxy Tools entry to copy a link, including any credentials.
- The settings page shows the native list count and active endpoint. Sheet controls and message menus are independent switches. Sponsor text hiding is off by default and scoped to supported proxy dialogs. Reopen the sheet after changing these switches.

The sheet requires unsafe.xposed. If hooks are unavailable, the clipboard, message and settings actions remain accessible. The messages grant checks selected message text locally. No message bodies are saved. Clipboard reads and writes only follow explicit actions. Copied links can contain passwords and MTProto secrets.

## Formats

One URL per line. Blank lines and lines beginning with # are ignored. Whole-list Base64 is supported. Use percent encoding for credentials.

```text
https://user:password@proxy.example:8443
http://proxy.example:8080
socks5://proxy.example:1080
tg://socks?server=proxy.example&port=1080
tg://proxy?server=proxy.example&port=443&secret=0123456789abcdef0123456789abcdef
```

Telegram t.me/socks and t.me/proxy links also work. Feeds must return HTTP 200 without redirects. A failed, empty, unsupported or oversized response leaves the previous list in place. Limits are 60,000 bytes per file or download, 10 feeds and 200 distinct proxies. TXT export contains proxy credentials and excludes subscription URLs.

## Permissions and implementation

Clipboard access is used on explicit import. The file grant allows named TXT exports. Local plugin storage contains plaintext URLs and credentials. Only use trusted sources and keep exported files private.

The unsafe JVM grant loads a bundled Java helper compiled from native/ at build time. It accesses Android network state and Telegram's internal proxy methods. HTTPS feeds use the platform network stack outside Telegram routing. HTTP(S) uses an authenticated IPv4 loopback SOCKS5 listener with a per-listener random password. It accepts numeric IPv4/IPv6 destinations and opens CONNECT tunnels. HTTPS verifies the upstream certificate and hostname. Plain HTTP exposes Basic credentials and target addresses to the network. Prefer HTTPS.

## Build and verification

Install the repository dependencies with Bun, use JDK 17+ and Android SDK platform 35 with build-tools 35.0.0, and set ANDROID_HOME. The build also accepts ANDROID_JAR, D8, R8_JAR and ECJ_JAR overrides. From this directory run:

```sh
bun inu check
bun inu build
bash test/run.sh
```

The tests use Node 24, a mock plugin host, and local HTTP and TLS servers. Install dist/proxy-tools.inu.js on a test device to verify the host's internal class names, account routing, native checks, VPN transitions, background suspension and restoration on disable. The host can change internal APIs between releases.
