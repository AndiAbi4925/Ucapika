# Ucapika revision

[Read the changelog, outcomes and release decisions](REPORT.md).

## Scope and baseline

GitHub HEAD cfaa544a4 has only README.md. The product branch tip 1a2d0bed7 is the baseline. This work includes a private pilot adapter. No branch was merged, no release was published and no paid service or remote inference was activated. Use Node 24, npm ci and the platform build in UCAPIKA.md. The fork routes its panel directly to UcapikaWindow. Upstream account, team, meeting and onboarding screens are not the product's six panel sections.

| Priority | Observation at baseline | Acceptance |
|---|---|---|
| P0 | History off and zero-day audio retention are intentional. Blind fallback or saving every take would change privacy. Practice discards captured speech on inference errors. | Explicit opt-in, recoverable failed takes, honest copy, no secrets in the renderer bundle. |
| P0 | The Swift listener can suppress the user's Globe action. The toggle requires two taps even to stop. | Respect system preferences, reject chords, test single and double timing and recovery. |
| P1 | First use asks for two permissions and exposes both a 574 MB and 1.4 GB download. Practice is read-only. | One speech route, optional insertion, editable result, guest path. |
| P1 | AudioManager shadows MediaRecorder with a PCM tap for up to 240 s, joins every sample twice at stop and keeps WebM for fallback. Five-minute timer, mic replacement and cancellation already exist. | Remove redundant allocation, retain coverage fallback, exercise rotations and cancellation. |
| P1 | Frameless nonfocusable overlay has real levels, an idle silhouette, countdown and hover cancel. Drag ownership lasts one session. | Restore safe bounds, idle identity, truthful levels, time and stop. |
| P2 | Panel polls permissions every 1500 ms. Mic test measures every animation frame and rerenders the panel. History filters completed rows. Notes autosave after 350 ms. | Event-based refresh, bounded updates, preserve export and deletion, test narrow layouts. |

Electron 43 + React/Vite, better-sqlite3, whisper.cpp and llama.cpp subprocesses, FFmpeg, native Swift and Windows C helpers. No Cargo workspace. The existing IPC reservation protects focused delivery and voice edits. Keep this boundary unless end-to-end measurements justify replacing it. electron-builder builds ad hoc macOS DMGs and unsigned Windows NSIS packages on their native hosts. Review legacy dependencies and broad preload surface before a public release.

## Sequence and verification

1. Capture baseline and screenshots on an isolated synthetic profile.
2. Remove PCM staging and redundant work. Test byte ordering, silence, abort, device change and long recordings. Compare the same benchmark before considering native code.
3. Build a private gateway with provider contract tests, explicit consent and recoverable local audio.
4. Integrate guest setup, optional note saving and portable data. Keep sync off.
5. Test native event timing, permission recovery and configurable fallback.
6. Refine the existing recorder, notifications and panel with rendered review.
7. Run regression, type, lint, packaging, installed-app checks and report remaining hardware gates.

## Repeatable probes

Run node --import tsx scripts/bench-pcm.mjs for 31 timed iterations after five warmups, 100 ms PCM blocks, sampling the last frame of every block. Initial medians (5/60/240 seconds) 0.044/0.576/1.301 ms, p95 0.079/0.698/2.444 ms. Node 26.0.0, Apple Silicon. A separate native IPC hop for this small operation has no demonstrated benefit. Type check and 27 targeted Ucapika/Globe/raw WAV cases passed before edits.

On macOS use a scratch directory, run say -v Samantha -o sample.aiff 'This is a short test of voice typing. Please remember to buy some apples and oranges tomorrow morning.' and afconvert -f WAVE -d LEI16@48000 sample.aiff sample.wav. With playwright-core available in NODE_PATH, run node scripts/bench-desktop.cjs path/to/Ucapika.app/Contents/MacOS/Ucapika outputDir sample.wav path/to/ggml-tiny.bin. Use the same device, executable build mode, WAV and model. Process start to visible nav includes CDP connection. A fresh profile is process-cold, filesystem cache uncontrolled. ps samples sum descendants (RSS double counts shared pages, CPU is OS-smoothed). Renderer HTTP request counts start at CDP attach and exclude native traffic. The probe isolates Chromium synthetic capture and local ASR. It cannot verify native mic access or target insertion.
