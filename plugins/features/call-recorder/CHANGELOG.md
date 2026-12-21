# 0.5.0 (experimental)

- Attempt to save the playable HEVC prefix before switching to AVC. Retain the full recovery audio even when a partial MP4 is saved.

- Add H.265 and hardware-aware Auto modes alongside the default H.264 encoder.
- Set MP4 video and AAC-LC bitrates and select 10, 15, 24 or 30 fps across all video recording modes.
- Report selected encoding targets, retry AVC on HEVC setup failure and keep recovery audio when switching clips after a live encoder failure.

# 0.4.0 (experimental)

- Keep RTMP recording through audio gaps, show waiting status and resume on matching playback.

- Add separate, one-shot video consent for a selected private caller.
- Add group and conference layouts and enlarge the surviving feed in dual layouts.
- Retry alternate platform encoders and reduce quality under storage pressure.
- Commit independent MP4 clips every minute by default. Single-file mode remains selectable.
- Show remaining quota, warn about low storage and try to finalize video before switching to audio.
- Compensate Android 11 C2 AAC priming and flush remaining audio before closing a clip.
- Recover interrupted finalized copies on the recording account and tolerate partial PCM writes during playback and export.
- Android 11 emulator media fixtures passed. Live calls and physical device validation remain pending.

# 0.3.0 (experimental)

- Add four private-call video layouts, persistent manual settings and three quality presets.
- Use one audio clock and MP4 across pauses. Keep PCM recovery parts on failure.
- Retry video sources, refresh active RTMP audio sessions and offer a separate stream limiter.
- Recording still sends no notice or message to the other caller. Only local toasts, notifications and settings status are shown.
- Device testing pending. Automatic mode remains audio only.

# 0.2.9 (changes since 0.2.8)

- Remove the automatic recording notice to the private call peer. Recording no longer sends any message and no longer aborts on notice failures. Update the dialogs, README and tests accordingly.

# 0.2.8 (changes since 0.2.1)

- Open the recorder from the main menu or chat actions where supported. Test local notifications and check elapsed time, bytes and the last result in settings.
- Buffer more call audio during scheduling delays and report interrupted recordings with the amount saved.
- Boost both voices by default for new calls. Smooth gain independently for the microphone and remote audio up to 3× and limit combined peaks. Disable the switch for the original mix. RTMP stays unchanged.
- On Android 10+ export WAV directly to Download/Call recorder when the host save dialog is unavailable. A separate louder export applies up to 4× gain to a copy. Both options leave the local recording intact. Downloads are shared storage.

# 0.2.1

- Preserve buffered audio on stop and refresh the RTMP session after a pause.
- Keep initial codec frames until both tracks are ready and retry transient AAC backpressure.
- Stop stalled playback and avoid stale controls affecting later sessions.

# 0.2.0

- Record continuously across five-minute audio parts and optionally mux remote video and AAC into MP4.
- Bind RTMP capture to the player audio session.
- Add expiring one-shot automatic recording for a selected private caller. Send a notice without waiting for a reply.

# 0.1.0

- Add manual call audio recording with per-session consent and pause/resume.
- Store audio locally with playback, WAV export and optional Saved Messages upload.
