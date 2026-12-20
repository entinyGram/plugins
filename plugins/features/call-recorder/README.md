# Call recorder

Experimental standalone implementation of parts of [entinyGram/android#136](https://github.com/entinyGram/android/pull/136). No host patch or bundled native code.

## Recording

- Open the recorder from the main menu or chat actions where supported. Test local notifications and check elapsed time, bytes and the last result in settings.
- Buffer more call audio during scheduling delays and report interrupted recordings with the amount saved.
- Boost both voices by default for new calls. Smooth gain independently for the microphone and remote audio up to 3× and limit combined peaks. Disable the switch for the original mix. RTMP has its own opt-in boost and peak limiter.
- On Android 10+ export WAV directly to Download/Call recorder when the host save dialog is unavailable. A separate louder export applies up to 4× gain to a copy. Both options leave the local recording intact. Downloads are shared storage.

Open Settings → Plugins → Call recorder on the calling account. Minimize the call UI if needed. Start manually during an established call, voice chat or RTMP broadcast. Video preferences persist for manual sessions. Use the same page to pause, resume or stop.

The plugin does not send any recording notice to the other caller or to group and broadcast participants. Recording starts without messaging anyone. Inform participants and obtain any necessary permission before recording, where required. The app shows a local start toast, periodic reminders and an active status on the settings page.

Choose Auto-record next private call for audio only or Auto-record with video once for audio and the selected private layout. Confirm the media choice and obtain participant permission. To arm either option, enter one private caller's numeric Telegram ID before the call. This is off by default, expires in 15 minutes, applies to the current account and is consumed on the first matching call. It does not survive plugin unload. Automatic mode excludes groups, conferences and streams. The manual video preference cannot enable automatic video. Switching account, ending a call or a disconnect stops recording. Resume keeps the open MP4 and excludes paused time.

## Media

- WebRTC audio uses the microphone and mixed playout. Muted microphone blocks are skipped. RTMP uses only the active Media3 player's positive audio session ID and never installs a microphone hook. Only mono/stereo PCM16 ByteBuffer writes are supported. The recorder polls for a replacement session while active. Unsupported output or 15 seconds without matching playout can stop recording.
- Audio is continuous across five-minute PCM files until stopped or storage runs out. Each file can be played, exported as WAV, sent to Saved Messages or deleted. Conversion and playback load one part at a time. Older ten-minute clips remain readable.
- Video uses H.264 and mono AAC. Select remote, local, picture-in-picture or split screen independently for private and group calls. Group and conference layouts combine at most one remote feed with the local camera. Broadcasts use only the stream. The recorder never turns on a camera. The compositor targets 10 fps at 640×480, 1280×720 or 1920×1080 with lower-resolution setup retries. Actual detail depends on the source. In dual layouts the remaining feed is centered and scaled to fit while the other is unavailable. With no frames the canvas is black until a source returns. Single-source modes never switch to another camera. The encoder retries keyframes during startup.
- PCM parts remain available after interruption. A successful normal MP4 save replaces the temporary audio parts. No picture or an encoder failure leaves audio parts. By default each minute of recorded audio triggers an independent MP4 save. Completed clips survive a process crash. The open clip can still be lost. Disable the separate clips option for a single MP4 with no intermediate saves. Paused time does not count toward rollover. Reopening encoders can cause gaps between clips.
- Files use account-prefixed names in plugin storage. The UI filters by account. They are not separately encrypted. Export before uninstalling. A temporary MP4 in the app cache is copied in 256 KiB chunks at each save and then deleted. Allow room for both copies. Forced termination or the plugin unload deadline can interrupt finalization. Stop before unloading.

## Compatibility and grants

Requires plugin-enabled entinyGram with plugin API 1 and an enabled plugin engine. The recorder checks for API 23, but the current entinyGram plugin manager requires Android 8 (API 26) or newer. There is no declared maximum Android version. The compile SDK is not a runtime limit. JVM hook availability, WebRTC classes, audio session routing, codecs and EGL support vary by build and device. If the default encoder fails setup, the plugin tries other advertised encoders for the same format, including software codecs when compatible. Encoding still requires a working AVC input surface and AAC encoder.

- unsafe.jvm and unsafe.xposed access call components and bounded audio queues. Hooks are installed only during an active recording.
- fs(1gb) requests up to 1 GB in the plugin directory, shared across accounts. There is no fixed session duration. The recorder checks quota and available cache volume space when exposed. It reduces starting quality under pressure, tries to save the active clip before falling back to PCM, and stops near exhaustion. Estimates cannot guarantee a successful save if another process consumes space. Remove exported files manually to reclaim quota.
- account.write(send) covers the explicitly requested Saved Messages uploads. No automatic message or media uploads.

## Validation

From the plugin folder run bun test tests, bun tests/session.integration.ts, bun tests/video.integration.ts, bun ../../../sdk/cli/src/cli.ts check and bun ../../../sdk/cli/src/cli.ts build. Tests use synthetic audio, time and simulated Android APIs. They do not prove device compatibility.

Before release, verify private calls, voice chats, RTMP, audio focus, Bluetooth, muted intervals, pause, quota exhaustion, codec fallback, orientation, synchronization, playback, uploads and unload on API 26 and newer physical devices.
