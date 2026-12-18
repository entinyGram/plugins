# Call recorder

Experimental, audio-only plugin inspired by [entinyGram/android#136](https://github.com/entinyGram/android/pull/136). This is an independent implementation using the plugin SDK. It does not depend on the Android PR or ship native code.

## Use

1. Ask everyone for permission. No recording starts automatically.
2. During an established private voice/video call or WebRTC voice chat, open Settings → Plugins → Call recorder on the calling account. Start recording and confirm consent. If the call UI prevents access to settings, minimize it first.
3. Return to this page to pause, resume or stop. Switching calls, account changes, disconnects, hook errors and unloading stop capture. A paused session does not collect audio.
4. After the call, tap a recording to listen, export a WAV with Android's file picker, send to Saved Messages after confirmation, or delete it. Export important files before uninstalling. A private-call text notice is opt-in and does not replace consent.

## Compatibility and scope

Requires a plugin-enabled entinyGram build with Android plugin API 1 and JVM routines. The host's minimum is Android 6.0 (API 23). Android 6 introduced the nonblocking byte-array playback overload used here. The host does not declare a maximum OS version. Its compile SDK is not a runtime ceiling. Newer versions still require working hooks, the expected VoIPService and WebRTC thread names. The API guard was tested with synthetic values through 38, not devices. Unsupported input or missing playout stops capture.

Audio only, including the audio portion of private video calls. No video frames, RTMP, automatic recording, background service, native call buttons or automatic uploads. Group audio is the mixed WebRTC output, not separate participant tracks. No group notices. The optional saved-file notice is an in-app toast. A reconnect may require fresh consent. Pausing creates no gap in the file.

## Data and grants

- unsafe.jvm and unsafe.xposed access the active service and the WebRTC AudioRecord and AudioTrack paths only for an explicitly started session. Native audio threads copy 10 ms PCM16 frames to bounded queues. The plugin drains them separately, downmixes, resamples and saturates peaks.
- fs stores account-prefixed raw mono PCM16 (16 kHz, little endian, about 1.92 MB/minute) in the plugin directory. The default 50 MB quota is shared across recordings. A clip is capped at ten recorded minutes. Files are not separately encrypted and remain on the device until deleted. Account filtering in the UI is not cryptographic isolation.
- account.write(send) is for optional one-to-one notices and explicit Saved Messages uploads. The plugin has no network grant.

## Verification

Run bun test tests, bun inu check and bun inu build here. Tests simulate the JVM bridge and synthetic PCM. On devices verify first and last supported Android releases, both call directions, muted intervals, speaker/Bluetooth changes, group join and leave, pause, unload, file export and playback. Check call quality, CPU load and hooks alongside voice changer before shipping.
