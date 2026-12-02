# colored online dots

colored dots on avatars based on online status or exact last seen.

| | |
| :--- | :--- |
| id | `entinygram.presence-dots` |
| version | `1.0.0` |
| status | active |
| grants | `unsafe.jvm`, `unsafe.xposed` |

## settings

page: `Settings → Plugins → Colored online dots`.

| row | what it does |
| :--- | :--- |
| show in chat lists | adds dots to the chat list, suggestions and share sheet. on by default |
| show in group chats | adds dots to sender avatars. off by default |
| online | sets the color while the user is online |
| add time rule | adds a last-seen range ending at a time such as `2h` or `7d` |
| older than | sets the dot after the last range. hidden by default |

tap a rule to change its time or color, or remove it. enter a hex color like `#2196F3` or type `hide`.

## how it works

the first matching time range wins. visible dots refresh every five seconds. offline dots require an exact last-seen time.

## build

```sh
bun inu build
bun inu push
```
