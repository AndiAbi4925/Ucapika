# Mac native QA and latency follow-up

The previous application build at revision 60757daed used product code d9205aeed. These results apply to macOS 27.3.1 arm64 with a single Retina display and the built-in microphone. The final product commit is 07e995eba. Test profiles used local Whisper Tiny with no provider credentials, no paid service, no update checks, no history and no automatic insertion. No production profile was upgraded. [Raw observations](mac-native.json) contain timings and status only.

## What failed and what changed

- A completed guest profile launched directly to the menu bar registered GLOBE but had no native listener. Only the main panel signaled readiness. The local recorder now restores completed setup after device policy resolves and checks Accessibility silently. A fresh profile remains gated. The same relaunch with no main panel now has the pinned recorder and a live listener.
- The panel loaded the recorder code, then completed setup started a third Chromium renderer even when no assistant was requested. The recorder is now a separate lazy import and the assistant opens on demand. The generated entry fell from 44 module preloads to 22. First assistant opening may take longer.
- First inference had a 100 ms readiness check interval. A local Tiny probe accepted a connection around 138 ms. macOS now checks at 20 ms intervals for the first 250 ms of server startup only. The normal health timer stays unchanged. A late health reply cannot mark a stopped or replaced server ready.
- The first note on a fresh installation could wait several seconds after Stop. When the local recorder or practice capture starts, an idle Whisper server can now load the selected model while the user speaks. The recording proceeds even if loading fails. The final request rechecks the model and voice activity settings. A hosted take never triggers this new warm-up. A cancelled local recording may leave the model available for reuse.

## Native observations

| Probe | Evidence |
|---|---|
| Installed DMG | Verified the image checksum, mounted read-only, copied the app and passed deep strict signature verification. The app passed the six-section, SQLite, history, note and privacy smoke checks. The archive matched the changed main-process files and preload. The gateway and root environment file were absent. |
| Microphone | The existing build reported microphone and Accessibility access. The real input meter registered 28 nonzero samples out of 30 during a three-second test and stopped. This probe retained no audio. It does not establish recognition accuracy. |
| Keyboard and overlay | On the intermediate e5c233178 build, generated Core Graphics modifier events reached the packaged Swift listener. A single Fn produced one delayed hint. A double tap started recording with no second hint. A single tap stopped, released the track and saved a 95-character synthetic local note. Option + Shift + Space registered and started another take. Cancel released the track. The system Globe preference remained at 0. These were injected events. The Swift listener matched the final installed binary byte for byte. |
| Focused insertion | The final packaged macos-text-monitor targeted a separate, disposable AppKit text area by PID. It inserted 15 short and 15 long samples including Unicode at the intended caret, each exactly once. A moved caret caused refusal without modification. Median 1.56 ms and p95 8.10 ms from the insert request to native confirmation, excluding capture, ASR and target acquisition. No general clipboard use. |
| Regression | 512 targeted tests passed on Node 26 with no failures or skips. Two additional warm-up cancellation and failure tests passed in a separate 27-test run. Node 24 type checking and lint passed with 19 existing warnings. |

## Measurements

Each of eight interleaved launches per build used a new local profile, an identical 5.745 s 16 kHz mono PCM fixture and the same Tiny model. Each process made four English IPC requests. The first request includes local server startup. The warm median covers the next 24 requests per build. The earlier WebM recordings varied in length. These fixed-input results should only be compared within the same run.

| Median in ms | Previous revision | Final build |
|---|---:|---:|
| Process spawn to visible panel navigation | 1,092 | 1,024.5 |
| Process spawn to panel first contentful paint | 1,012 | 932 |
| Panel navigation to load event end | 131 | 86.5 |
| First direct Tiny request | 234.5 | 240.5 |
| Warm direct Tiny request | 93 | 95.5 |

The startup sample favors the new panel. The direct decoder result is mixed. An earlier eight-pair run before the capture change measured 1,166 vs 1,160.5 ms to visible navigation, 343.5 vs 260 ms for a first request and 92 ms for both warm medians. One first request took 8,014 ms. New copies also had multi-second launches. Neither the operating system caches nor machine activity were controlled. These small samples cannot isolate the cause of first-install outliers or prove a general decoder speedup.

## Local note timing method

The local note test compares e5c233178 and 07e995eba to isolate the capture warm-up. Both builds start with scratch profiles, the same local Tiny file, manual insertion off and note mode selected. The driver streams the synthetic sample through Web Audio, waits for the timer, then waits 5.1 seconds. It checks server readiness, triggers Stop, waits for the saved confirmation and verifies non-empty text in the editor. The timer covers decoding, local post-processing, persistence and notification. It excludes time spent speaking.

Initial tests used Playwright visibility polling. These timings include detection lag. A first load in two fresh locations took 4.3 and 5.3 seconds **after** Stop with the new code. An earlier fresh installation had taken about 8.3 seconds. They are separate trials with uncontrolled system caches. The first-use delay remains open. Another exploratory run observed an implausible 1 ms value and differing transcript lengths. The final probe synchronizes synthetic playback with the microphone request, measures the stop action and saved message in the same renderer operation and reports a separate host round trip. All exploratory results are preserved separately.

Across four interleaved repeat launches per build the model was ready during capture on 0/4 previous and 4/4 revised runs. Stop to saved medians were **341 ms before and 245.5 ms after**. The independent host intervals were 362.5 and 269.5 ms. All eight editor results had 102 characters. Every run began with a stopped server. This is a small synthetic sample on one Mac with cached binaries. It does not measure the physical microphone or stop to insertion.

## Reproduce

Use a Mac with a local Tiny model, the packaged executable, Node 26 and playwright-core on the module path. Set APP to the app bundle, TINY to ggml-tiny.bin and OUT to a scratch output directory. Quit any existing Ucapika test instances. Use synthetic speech only. The insertion test opens a short-lived window and refuses to insert unless the separate receiver is the verified target.

```sh
say -v Samantha -o speech.aiff 'This is a short test of voice typing. Please remember to buy some apples and oranges tomorrow morning.'
afconvert -f WAVE -d LEI16@48000 speech.aiff speech.wav
node_modules/ffmpeg-static/ffmpeg -i speech.wav -ar 16000 -ac 1 -bitexact fixed.wav
EXE="$APP/Contents/MacOS/Ucapika"
node scripts/bench-desktop.cjs "$EXE" "$OUT" --latency "$TINY" fixed.wav
node scripts/bench-desktop.cjs "$EXE" "$OUT" --local-note "$TINY" fixed.wav
node scripts/bench-desktop.cjs "$EXE" "$OUT" --tray-test "$TINY"
node scripts/qa-macos-target.cjs "$APP/Contents/Resources/bin/macos-text-monitor"
node scripts/smoke-ucapika-install.mjs "$EXE"
```

The final local arm64 DMG is 275,499,588 bytes. SHA-256 `1997ad2e335c758b2fb84a9151fa3deb8b607cdca65e20dcccac2f71a747b7dc`. It is ad hoc signed and has no notarization. This follow-up did not repackage Intel Mac or Windows, deploy infrastructure or use live cloud inference.

## Remaining checks

The final attended test window closed without a reported physical Fn key-down or recording. This is inconclusive. Physical double-tap start, single-tap stop and spoken transcription together remain unverified.

Keep [the native checklist](NATIVE-QA.md) open for actual shortcut conflicts, third-party insertion and Undo, changed permission states, Bluetooth and USB removal, sleep and wake, long recordings, multiple displays and VoiceOver. Tests left existing OS permissions, sleep state, login items and personal data alone. Verify true first-run performance with signed and notarized distribution builds and more devices before promising release-level latency.
