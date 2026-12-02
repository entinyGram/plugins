# blocked avatars

replace blocked users’ avatars with an emoji of your choice.

| | |
| :--- | :--- |
| id | `entinygram.blocked-avatars` |
| version | `1.0.0` |
| status | active |
| grants | `unsafe.jvm`, `unsafe.xposed` |

## settings

page: `Settings → Plugins → Blocked avatars`.

| row | what it does |
| :--- | :--- |
| users i blocked | replaces avatars for people on your block list. off by default |
| users who may have blocked me | replaces avatars when a block is suspected. off by default |
| avatar emoji | enter or paste one standard Telegram emoji. defaults to 🤡 |

reopen chats or profiles after changing either switch.

## how it works

the plugin checks the block list for the current account. the optional reverse check guesses from a missing photo and last seen, which can also be hidden by privacy settings.

## build

```sh
bun inu build
bun inu push
```
