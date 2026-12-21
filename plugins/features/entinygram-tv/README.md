# entinyGram TV

An optional Android 8+ plugin for live HLS streams you are authorized to watch. No channels, credentials, proxy service or subscriptions are bundled. Inspired by [Hellgram's TV player](https://github.com/HELBOYCODER/Hellgram/tree/main/src/kotlin/ui/helboy).

Open Settings → Plugins → entinyGram TV. Add a direct HTTPS HLS URL, import a UTF-8 M3U file with absolute links or import a trusted HTTPS catalog. Remote catalogs can use relative URLs. Imports add new channels without replacing favorites. The library stores up to 300 channels locally. URLs may include plaintext access tokens. Do not share private playlists.

Choose **Import M3U files** to select several files in the Android picker, or **Import M3U URLs** to paste links separated by spaces or new lines. Duplicate source URLs are fetched once per batch. Sources are processed in order. A failed source or one that would exceed 300 channels is skipped as a unit. Earlier successful imports and favorites are preserved, and later sources are still tried. The size limit applies per source.

Tap a channel to play. Hold it to favorite or remove it. Scroll the control bar for speed and captions. Quality selects a supported video track or returns to adaptive playback. CC selects embedded text tracks, not bitmap captions. Live speed depends on available buffer. PiP uses the host activity and requires Android picture-in-picture support and permission. Closing the player or stopping the activity releases playback.

Check channels contacts all listed servers directly. This checks playlist headers, not playback of every segment. A temporary outage, redirect, access control or expired URL may fail a check. Bulk cleanup requires typing YES. Only 404 and 410 responses qualify. Favorites, unchecked entries and inconclusive results such as timeouts are kept. Downloads and checks do not follow redirects. Catalogs are limited to 256 KiB. Only use trusted sources, including the URLs referenced by their HLS manifests. Network requests may bypass Telegram proxy settings.

The fs grant enables the file picker. unsafe.jvm loads the Java helper compiled from source and accesses LaunchActivity and the host Media3 player. Host changes or obfuscation may break playback. No Android activity or service is added.

## Development

Use Bun workspace dependencies, Node 24, JDK 17+ and Android SDK 35. Set ANDROID_HOME or override ANDROID_JAR and D8. From this directory run:

```sh
bun inu check
bun inu build
node test/library.mjs
node test/settings.mjs
bash test/recovery.sh
```

On a device, test a licensed adaptive stream with captions, switch renditions, interrupt networking, restore it, enter and dismiss PiP, and confirm silence after close and unload.
