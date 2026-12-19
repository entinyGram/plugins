# Call recorder

Experimental standalone implementation of parts of [entinyGram/android#136](https://github.com/entinyGram/android/pull/136). No host patch or bundled native code.

## Recording

- Open the recorder from the main menu or chat actions where supported. Test local notifications and check elapsed time, bytes and the last result in settings.
- Buffer more call audio during scheduling delays and report interrupted recordings with the amount saved.
- Boost both voices by default for new calls. Smooth gain independently for the microphone and remote audio up to 3× and limit combined peaks. Disable the switch for the original mix. RTMP stays unchanged.
- On Android 10+ export WAV directly to Download/Call recorder when the host save dialog is unavailable. A separate louder export applies up to 4× gain to a copy. Both options leave the local recording intact. Downloads are shared storage.

Open Settings → Plugins → Call recorder on the calling account. Minimize the call UI if needed. Start manually during an established call, voice chat or RTMP broadcast. Optionally select remote video before starting. Use the same page to pause, resume or stop.

In a private call the plugin sends a recording notice to the other caller before attaching the hooks. No reply is requested or awaited. If sending fails, recording does not start. Group and broadcast notices are manual. Inform participants and obtain any necessary permission before recording. The app shows a local start toast, periodic reminders and an active status on the settings page.

To arm automatic audio recording, enter one private caller's numeric Telegram ID before the call. This is off by default, expires in 15 minutes, applies to the current account and is consumed on the first matching call. It does not survive plugin unload. No automatic group, conference or video capture. Switching account, ending a call or a disconnect stops recording. A resume starts a new MP4.

## Media

- WebRTC audio uses the microphone and mixed playout. Muted microphone blocks are skipped. RTMP uses only the active Media3 player's positive audio session ID and never installs a microphone hook. Only mono/stereo PCM16 ByteBuffer writes are supported. A player change or unsupported output can stop recording.
- Audio is continuous across five-minute PCM files until stopped or storage runs out. Each file can be played, exported as WAV, sent to Saved Messages or deleted. Conversion and playback load one part at a time. Older ten-minute clips remain readable.
- Optional MP4 uses an additional WebRTC renderer, H.264 at 640×480 up to 20 fps and mono AAC. The source is the remote camera, the first active group sink at start or the stream picture. No gallery, local camera overlay or automatic source handoff. Video needs an active source. If setup fails or no keyframe arrives, audio can continue alone. Export or send the MP4 to view it.
- Files use account-prefixed names in plugin storage. The UI filters by account. They are not separately encrypted. Export before uninstalling. A temporary MP4 in the app cache is copied in 256 KiB chunks at stop and then deleted. Allow room for both copies. Forced termination or the plugin unload deadline can interrupt finalization. Stop before unloading.

## Compatibility and grants

Requires plugin-enabled entinyGram with plugin API 1 and an enabled plugin engine. The recorder checks for API 23, but the current entinyGram plugin manager requires Android 8 (API 26) or newer. There is no declared maximum Android version. The compile SDK is not a runtime limit. JVM hook availability, WebRTC classes, audio session routing, hardware codecs and EGL support vary by build and device.

- unsafe.jvm and unsafe.xposed access call components and bounded audio queues. Hooks are installed only during an active recording.
- fs(1gb) requests up to 1 GB in the plugin directory, shared across accounts. There is no fixed session duration. Free storage and quota still limit recording.
- account.write(send) sends private-call notices and explicitly requested Saved Messages uploads. No automatic media uploads.

## Validation

From the plugin folder run bun test tests, bun tests/session.integration.ts, bun tests/video.integration.ts, bun ../../../sdk/cli/src/cli.ts check and bun ../../../sdk/cli/src/cli.ts build. Tests use synthetic audio, time and simulated Android APIs. They do not prove device compatibility.

Before release, verify private calls, voice chats, RTMP, audio focus, Bluetooth, muted intervals, pause, quota exhaustion, codec fallback, orientation, synchronization, playback, uploads and unload on API 26 and newer physical devices.
