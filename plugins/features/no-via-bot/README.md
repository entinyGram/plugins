# No Via Bot

A local display preference inspired by No Via Bot 1.0.1 by @Adss34d. It hides the inline bot attribution when entinyGram lays out a chat bubble, including previously received messages. It leaves the sender and message text visible.

Open Settings → Plugins → No Via Bot to toggle it. Hiding is enabled by default. Reopen the chat to refresh existing bubbles. Other people can still see the attribution. The built-in FI125 option changes how an inline result is sent and works independently.

## Implementation and limitations

The plugin uses unsafe.jvm and unsafe.xposed to intercept ChatMessageCell.setMessageContent. It temporarily clears the two attribution fields on the in-memory message owner and restores them after layout. Each invocation has its own recovery record. A periodic check retries missed callbacks, and unloading attempts to restore any pending records. Concurrent readers can see temporarily cleared fields. No database writes, network requests or send hooks are used.

On builds without hook support the settings page reports that limitation. Changes to Telegram internals may affect the hook. Do not run two plugins that modify the same fields together.

## Verification

After installing workspace dependencies, run the following in this directory.

```sh
bun inu check
bun inu build
node test/bundle.mjs
```

The test executes the generated bundle with a mock host. On Android, compare incoming and outgoing inline results, regular messages, replies and scrolling with the switch on and off. Reopen chats after changing the setting and verify attribution returns when disabled.
