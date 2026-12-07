# blocked avatars

mark blocked users’ avatars with an emoji of your choice or a black dot.

| | |
| :--- | :--- |
| id | `entinygram.blocked-avatars` |
| version | `1.1.0` |
| status | active |
| grants | `unsafe.jvm`, `unsafe.xposed` |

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

## build

```sh
bun inu build
bun inu push
```
