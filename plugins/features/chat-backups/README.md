# Chat backups

Open Settings → Plugins → Chat backups. Choose individual cloud chats, then select any combination of photos, videos, voice notes, video messages, stickers, GIFs and documents. The default is text only. Secret chats and category-wide selections are excluded.

The plugin reads Telegram history in pages of 100 and includes deleted messages and edit revisions already saved by entinyGram on this device. It cannot recover edits or deletions the app never recorded. Preflight reads history once to estimate temporary space, including uncached downloads. Creation reads it again, so the estimate can change. Unavailable attachments are counted. Saving to the chosen document provider requires separate destination space. Keep the screen open. Cancel before the final copy starts.

Encryption is on by default. Choose a password of at least eight characters and keep it safe. There is no password recovery. A plain export is readable by anyone with the file. The file codec is adapted from [android #241](https://github.com/entinyGram/android/pull/241) and built here from source. It uses PBKDF2-HMAC-SHA256 and chunked AES-GCM for password-protected exports. Plain files have a checksum, which does not authenticate their author.

**Import backup** opens the system document picker. Select an .egchats file for the current account. The header determines whether a password is needed. A successful import creates an unencrypted snapshot under the account's private no-backup directory. Reimporting identical content reuses the snapshot. Search the local archive, browse chats and save individual attachments. Nothing is sent back to Telegram. Open a snapshot and choose **Delete this local copy**, or choose **Delete all local copies** in Local archive. Both require confirmation and remove only imported data for the current account, including attachments. Original .egchats files remain intact. Removing the plugin does not erase snapshots.

## Compatibility

Android 8 (API 26) is the host plugin engine minimum. API 37 is the latest platform checked here, with no hard upper bound. Requires a plugin-enabled entinyGram build with the stock archive and chat export helpers. No patched APK, #241 merge or SDK plugin is needed. The single unsafe.jvm grant loads the bundled DEX and connects to internal host APIs. Only install reviewed builds. Host class and method names may change. The target source is [ea98436](https://github.com/entinyGram/android/commit/ea984361a7ad8f5a7d37fd08c0c802cf2ffea6f0).

## Build

Use Bun, bash, zip, JDK 17+, Kotlin CLI 2.x and Android SDK platform 35 with build-tools 35.0.0 under ANDROID_HOME. Alternatively set ANDROID_JAR and R8_JAR (the build-tools lib/d8.jar containing R8). From the repository root run `bun install --frozen-lockfile`, then `bun run build chat-backups`. The config compiles native sources and embeds one DEX. R8 shrinks and relocates the required Kotlin standard library code into the plugin namespace. Set KOTLIN_STDLIB if kotlin-stdlib.jar is outside the Kotlin CLI lib directory. The build rejects DEX type references to kotlin.* and classes outside eg.backup. The ABI stub and test doubles stay out of the bundle. No executable code is downloaded at runtime.

Run `bun test plugins/features/chat-backups/tests/launcher.test.ts` after building. For the JVM codec suite, set SQLITE_JDBC to the path to Xerial sqlite-jdbc 3.49.1.0 and run from this directory

```sh
kotlinc tests/*.kt native/Chat*.kt -include-runtime -d /tmp/eg-tests.jar
java -cp "/tmp/eg-tests.jar:$SQLITE_JDBC" eg.backup.CodecKt
```

For device verification, test both API 26 and the latest Android with a test account. Select two chats, edit a message twice and delete another while history capture is enabled. Export plain and encrypted copies with and without media. Check the shortage warning, cancellation, wrong account/password, truncated files, attachment content and deduplication. Recheck after switching accounts.
