# blocked avatars

mark blocked users’ avatars with an emoji of your choice, a custom image or a black dot.

| | |
| :--- | :--- |
| id | `entinygram.blocked-avatars` |
| version | `1.2.0` |
| status | active |
| grants | `unsafe.jvm`, `unsafe.xposed`, scoped profile/send/read interceptors, private files, clipboard write and fetch |

## settings

page: `Settings → Plugins → Blocked avatars`.

| row | what it does |
| :--- | :--- |
| users i blocked | marks avatars of people on your block list. off by default |
| users who may have blocked me | marks avatars when a block is suspected. off by default |
| mark style | emoji instead of the avatar (default), or a black dot at the bottom right of the avatar |
| avatar emoji | enter or paste one standard Telegram emoji. defaults to 🤡 |

reopen chats or profiles after changing these settings.

the dot sits in the same corner as online dots, so the two can overlap.

## how it works

the plugin checks the block list for the current account. the optional reverse check guesses from a missing photo and last seen, which can also be hidden by privacy settings.

## optional observation history

Inspired by Blocked User Guesser 9.2.0 by @NotLunaChan. Enable **Users who may have blocked me** and **Use observation history** together. The original two-field check remains available without history. A score is a heuristic, never proof or a percentage probability. No probes or test messages are sent.

- Open a profile normally. Two full profile responses at least a minute apart are needed for a flag. Choose a threshold of 30, 45, 60, 75 or 90. Missing or unchanged fields, disappearance of a photo or bio, mutual chats and recent activity affect the score. Two outgoing texts without an observed read update add weight after 12 hours. Any outbox read update for that peer resets this signal, even a partial read.
- Review ranked records in settings or use the profile menu. Tap a record to see reasons, reset or exclude it. Tap an excluded ID to include it again. The eight marker choices label the profile action and optional name and bio indicators inside the plugin. Telegram contact names, bios and RPC responses are left intact.
- In emoji mode import a local image or a direct HTTPS URL (no redirects, 2 MiB maximum, dimensions up to 4096 × 4096). Only explicit URL imports contact an external host, which can see your IP. Clear the saved image to restore the emoji.

### local data

History is off by default. Records are keyed by account user ID and peer ID. The private plugin directory holds up to 800 records across accounts, each with up to 20 observations. They contain names, status, timestamps, photo identifiers, bio presence, mutual chat presence and send/read activity, without message text or bio contents. Exclusions retain IDs and a timestamp and are never evicted. Disabling collection retains history. Erase observations and exclusions clears all accounts, including logged-out ones. Clear the shared marker image separately.

Optional diagnostics keep up to 300 timestamped event labels in memory across accounts. Copy only on request. Disabling diagnostics clears the log.

## build

```sh
bun inu build
bun inu push
```

## mock checks

```sh
bun build src/tracker.ts --target=node --format=cjs --outfile=tests/tracker.cjs
node --test tests/tracker.test.mjs
rm tests/tracker.cjs
```
