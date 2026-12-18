# Download queue

A plugin port of [entinyGram/android#226](https://github.com/entinyGram/android/pull/226).
The queue is off by default. It leaves Save to Downloads, streaming, automatic
downloads and global scheduling alone.

1. Open Settings → Plugins → Download queue and enable it.
2. Select documents or music in a chat. Choose **Download queue** from the selection menu.
3. Review the Wi-Fi rule, pause switch and local start window, then tap **Add to queue**.
   Closing the selection page before adding discards rule edits.
4. Use the plugin settings to check the current account's pending and failed counts,
   change its rules, pause new starts or clear pending files.

Leave the time field blank for all day. A window like `23:00-06:00` includes
23:00 and excludes 06:00. Persian and Arabic digits work too. Telegram's
Wi-Fi check includes Ethernet. Rules apply **before each start**. A transfer
already running can continue on mobile data even after pause or clear.

Each signed-in account has an independent session queue. One file at a time
goes to Telegram's cache through the built-in media API. Duplicate document
IDs, cached files, expiring media and unsupported media types are skipped.
Failed items are counted and can be selected again. There is no automatic
retry, exact alarm, background worker or persistent list. Android can delay
the next check or discard the queue when it stops the app. Only the enable
switch persists. Logout, disable and unload discard pending work.

## Requirements

Use a plugin-enabled entinyGram build with the message selection API.
The host plugin engine requires Android 8 (API 26) or newer. The client
targets API 37. The plugin adds no upper API restriction.

- `account.read(messages)` checks the message cache and requests the selected media.
- `unsafe.jvm` reads the app locale, local clock, connection type and loader status.
- `unsafe.notificationCenter` listens for logout to retire the account queue.

## Verification

Run `bun test tests` here and `bun scripts/pack-release.ts download-queue` at
the repository root. Tests use a simulated host. On devices, verify the chat
selection menu, Wi-Fi to cellular changes, overnight windows, logout and
simultaneous unrelated playback on API 26 and API 37.
