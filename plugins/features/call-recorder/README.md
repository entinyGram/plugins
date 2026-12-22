# Call recorder

Experimental standalone implementation of parts of [entinyGram/android#136](https://github.com/entinyGram/android/pull/136). No host patch or bundled native code.

## MP4 encoding

Choose settings before recording. They apply to private calls, group calls, conferences and RTMP streams. Audio-only PCM and WAV files are unchanged.

- H.264 is the default. Auto tries hardware HEVC encoders reported by Android 10+ and uses H.264 on older devices. Explicit H.265 also permits software HEVC. Setup verifies that the encoder accepts the selected format and input surface.
- Video targets 10 (default), 15, 24 or 30 fps on the recorded audio clock. Slow devices may skip frames. A higher target cannot add detail to a slow source. Resolution presets target 0.8, 2.4 and 4.5 Mbps respectively. Manual options are 0.5, 1, 2, 4, 6 and 8 Mbps.
- AAC-LC stays mono at 16 kHz. Choose 24, 32, 48 (default) or 64 kbps. Raising the target cannot restore detail lost at the source.
- On startup failure the recorder tries AVC with the requested settings, then compatible defaults. If HEVC fails while writing, recording continues in a new AVC clip when possible, even in single-file mode. The recorder first tries to finalize the HEVC picture and AAC samples already written to the MP4. It keeps the full PCM even if that partial clip is saved. Frames never emitted by the encoder cannot be recovered. An absent keyframe, missing audio or failed MP4 finalization can still prevent video recovery. If no video encoder works, audio continues. Previously finalized clips are unaffected.

## Recording

- Open the recorder from the main menu or chat actions where supported. Test local notifications and check elapsed time, bytes and the last result in settings.
- Buffer more call audio during scheduling delays and report interrupted recordings with the amount saved.
- Boost both voices by default for new calls. Smooth gain independently for the microphone and remote audio up to 3× and limit combined peaks. Disable the switch for the original mix. RTMP has its own opt-in boost and peak limiter.
- On Android 10+ export WAV directly to Download/Call recorder when the host save dialog is unavailable. A separate louder export applies up to 4× gain to a copy. Both options leave the local recording intact. Downloads are shared storage.

Open Settings → Plugins → Call recorder on the calling account. Minimize the call UI if needed. Start manually during an established call, voice chat or RTMP broadcast. Video preferences persist for manual sessions. Use the same page to pause, resume or stop.

The plugin does not send any recording notice to the other caller or to group and broadcast participants. Recording starts without messaging anyone. Inform participants and obtain any necessary permission before recording, where required. The app shows a local start toast, periodic reminders and an active status on the settings page.

Choose Auto-record next private call for audio only or Auto-record with video once for audio and the selected private layout. Confirm the media choice and obtain participant permission. To arm either option, enter one private caller's numeric Telegram ID before the call. This is off by default, expires in 15 minutes, applies to the current account and is consumed on the first matching call. It does not survive plugin unload. Automatic mode excludes groups, conferences and streams. The manual video preference cannot enable automatic video. Switching account, ending a call or a disconnect stops recording. Resume keeps the open MP4 and excludes paused time.

## Media

- WebRTC audio uses the microphone and mixed playout. Muted microphone blocks are skipped. RTMP uses only the active Media3 player's positive audio session ID and never installs a microphone hook. Only mono/stereo PCM16 ByteBuffer writes are supported. The recorder polls for a replacement session while active. During RTMP buffering, the recorder inserts silence to keep the media timeline moving and resumes on matching audio. There is no 15-second cutoff. Waiting consumes storage and cannot recover missing audio. A valid player session is required to start. Clips without any confirmed audio before the first successful capture may be discarded. Unsupported formats, worker stalls, storage limits and call end can still stop capture.
- Audio is continuous across five-minute PCM files until stopped or storage runs out. Each file can be played, exported as WAV, sent to Saved Messages or deleted. Conversion and playback load one part at a time. Older ten-minute clips remain readable.
- MP4 uses H.264 or H.265 with mono AAC-LC. Select remote, local, picture-in-picture or split screen independently for private and group calls. Group and conference layouts combine at most one remote feed with the local camera. Broadcasts use only the stream. The recorder never turns on a camera. The compositor targets the selected frame rate at 640×480, 1280×720 or 1920×1080 with lower-resolution setup retries. Actual detail depends on the source. In dual layouts the remaining feed is centered and scaled to fit while the other is unavailable. With no frames the canvas is black until a source returns. Single-source modes never switch to another camera. The encoder retries keyframes during startup.
- PCM parts remain available after interruption. A successful normal MP4 save replaces the temporary audio parts. No picture or an encoder failure leaves audio parts. By default each minute of recorded audio triggers an independent MP4 save. Completed clips survive a process crash. The open clip can still be lost. Disable the separate clips option for a single MP4 with no intermediate saves. Paused time does not count toward rollover. Reopening encoders can cause gaps between clips.
- Files use account-prefixed names in plugin storage. The UI filters by account. They are not separately encrypted. Export before uninstalling. A temporary MP4 in the app cache is copied in 256 KiB chunks at each save and then deleted. Allow room for both copies. Forced termination or the plugin unload deadline can interrupt finalization. Stop before unloading.

## Recovery and audio timing

Open Call recorder on the recording account after an interruption. Completed clips remain in the list. If the process died during the final copy, the recorder checks the expected byte count and completes the rename or retries from a finalized cache file when available. A clip interrupted before the muxer writes its MP4 index cannot be recovered by this procedure. Keep the PCM files until you have checked playback.

A torn PCM write no longer prevents playback or WAV export. The recorder keeps complete 16-bit samples, ignores an incomplete byte and adds silence to finish the last 10 ms block in memory. It leaves the original file unchanged.

On Android 11 with the platform `c2.android.aac.encoder`, the 16 kHz mono AAC path compensates for two priming packets and pads the end before signaling EOS. Other encoder and API combinations retain their own timestamps.

## Compatibility and grants

Requires plugin-enabled entinyGram with plugin API 1 and an enabled plugin engine. The recorder checks for API 23, but the current entinyGram plugin manager requires Android 8 (API 26) or newer. There is no declared maximum Android version. The compile SDK is not a runtime limit. JVM hook availability, WebRTC classes, audio session routing, codecs and EGL support vary by build and device. If the default encoder fails setup, the plugin tries other advertised encoders for the same format, including software codecs when compatible. Encoding still requires a working AVC or HEVC input surface and AAC encoder.

- unsafe.jvm and unsafe.xposed access call components and bounded audio queues. Hooks are installed only during an active recording.
- fs(1gb) requests up to 1 GB in the plugin directory, shared across accounts. There is no fixed session duration. The recorder checks quota and available cache volume space when exposed. It reduces starting quality under pressure, tries to save the active clip before falling back to PCM, and stops near exhaustion. Estimates cannot guarantee a successful save if another process consumes space. Remove exported files manually to reclaim quota.
- account.write(send) covers the explicitly requested Saved Messages uploads. No automatic message or media uploads.

## Validation

From the plugin folder run bun test tests, bun tests/session.integration.ts, bun tests/video.integration.ts, bun ../../../sdk/cli/src/cli.ts check and bun ../../../sdk/cli/src/cli.ts build. The automated suites use synthetic audio, time and simulated Android APIs. They do not prove device compatibility.

A separate Android 11 x86_64 emulator check used the plugin video module on the host through a test bridge, Android MediaCodec and MediaMuxer on the guest, and synthetic input. The official entinyGram 13.4.6 ARM64 APK supplied WebRTC EglBase for the follow-up run. This exercised the graphics and muxing path independently of a signed-in call.

- With a flash and tone at 1 s, the initial 1.5 s clip had a 128 ms AAC delay. After compensation the marker differed by one 16 kHz sample. A second 1.8 s clip using the APK's EGL class retained its last tone through 1.79994 s. AAC frame padding extended the audio track to 1.856 s.
- Killing the test encoder process left the active MP4 without a moov atom. The preceding finalized clip remained readable. A separate interrupted-copy fixture recovered a byte-identical 24,870-byte MP4. A 48,091-byte interrupted PCM fixture preserved all 48,090 bytes of complete samples in the WAV export.
- These are short test fixtures. They do not measure call latency, real camera timing, live hook behavior or long-call drift.

Before release, verify private calls, voice chats, RTMP, audio focus, Bluetooth, muted intervals, pause, quota exhaustion, codec fallback, orientation, synchronization, playback, uploads and unload on API 26 and newer physical devices.
