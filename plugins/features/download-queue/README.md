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

Each signed-in account has an independent persistent queue. One file at a time
goes to Telegram's cache through the built-in media API. Duplicate document
IDs, cached files, expiring media and unsupported media types are skipped.
Failed items are counted and can be selected again. The plugin stores account, chat, message and document IDs with queue rules
in plugin-private localStorage. It stores no message text or attachments.
On restart it checks the account, resolves each message locally or through
Telegram, verifies the document and skips completed files. Interrupted items
return to the front. Telegram decides whether to reuse partial data.
A temporary lookup error delays the next check by 30 seconds.

The app must be running to process the queue. There is no background worker
or alarm. Clear removes pending and interrupted work from storage. Logout,
turning off the in-plugin switch and uninstalling also remove saved work.
The plugin storage quota is 1 MB. If saving fails, a warning appears and
that account's queue remains in memory only.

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
