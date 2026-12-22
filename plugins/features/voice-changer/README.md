# Voice Changer

Version 1.3.0 · `entinygram.voice-changer` · `unsafe.jvm`, `unsafe.xposed`

Open **Settings → Plugins → Voice Changer**. Voice messages, round videos and calls
each have their own preset, intensity and custom controls. Choose an effect,
play the synthesized sample, then tap **Apply** for that section. Closing the
page discards unconfirmed changes. Preview uses media volume and never opens
the microphone. The previous preset and scope supply defaults until each
section has been saved. New installs start with all effects off.

| Preset | Processing |
| --- | --- |
| Deep, High, Chipmunk | Two-tap delay-line pitch shift |
| Girl, Child, Male | Pitch shift with a tuned resonance to approximate vowel formants |
| Elderly woman, Elderly man | Vibrato, tremolo and resonance with breath noise or quantization |
| Robot | 50 Hz ring modulation |
| Ghost | Pitch shift and a 73 ms echo |
| Alien | Frequency modulation through variable delay |
| Monster | Lowered, delayed and original layers with clipping |
| Custom | Pitch change, resonance frequency and echo level |

These are stylized effects. They do not model an individual speaker.
Intensity controls the mix with the original signal. Off and zero intensity
bypass processing. The plugin removes both hooks when all routes are bypassed.

## Compatibility and testing

The JVM routine handles mono PCM16 direct buffers at 8–96 kHz in place.
It recognizes AudioRecorderCapture, recordQueue, RoundVideoAudioEncoder and
WebRTC AudioRecordJavaThread. Other capture threads and formats pass through.
Only the two-argument AudioRecord.read overload is hooked to avoid processing
delegated reads twice. Preview uses the legacy AudioTrack constructor. All
processing stays on the device.

Run `bun test tests/voice.test.ts` from this folder. The bridge double exercises
routing, session resets, preview and DSP logic. For device testing, compare
an older and a current Android device with the plugin engine installed.
Check media playback and cancellation, record and replay both message types,
and verify outgoing call audio with a second device. Check latency, dropouts,
restart, Bluetooth routing and zero intensity, especially on slower phones.
