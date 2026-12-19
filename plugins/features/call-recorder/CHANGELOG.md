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
