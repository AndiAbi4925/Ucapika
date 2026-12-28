# Performance and scope

The [Mac follow-up](MAC-FOLLOWUP.md) records native results and the remaining hardware checks for the later build.

No general speedup is established. The redundant PCM allocation is gone. Launch, recording CPU and local transcription medians were slightly worse in this small paired sample. A native shell migration needs stronger evidence.

## Mac measurements

[Raw measurements](measurements.json) include process-tree samples, per-run ASR results, the independent PCM probe, private AppKit test and synthetic speech checks. The baseline is product 1a2d0bed7 with the audit script only. The measured revision is 15af77673. Later changes hide a duplicate progress tooltip, prevent ordinary preference saves from probing the credential store and move pilot encryption to asynchronous calls. The paired measurements predate those changes. See the [handoff](REPORT.md#installer-evidence) for final package size.

Use the [repeatable probes](README.md#repeatable-probes) with Apple Silicon, Electron 43.8.3, release builds, Node 26.0.0 for the driver, Chromium through Playwright, one cached Tiny model and the same synthetic English WAV. Start a new app process with a scratch profile for every run. The interleaved order was A B B A A B. Neither filesystem caches nor other machine activity were controlled. Each run takes five one-second samples at idle after a four-second settle, then five during a Web Audio to MediaRecorder capture. RSS sums descendants and double counts shared pages. CPU percentages are the OS-smoothed sum across processes. With three trials there is no statistical confidence interval.

| Probe | Baseline | Revision |
|---|---:|---:|
| Process start to visible navigation, median | 1,463 ms | 1,556 ms |
| Idle CPU median | 0.0% | 0.0% |
| Idle summed RSS median | 877.5 MiB | 875.0 MiB |
| Synthetic capture CPU median | 2.7% | 3.3% |
| Synthetic capture summed RSS median | 953.3 MiB | 947.7 MiB |
| Captured and decoded | 3/3 | 3/3 |
| Encoded bytes per take | 81,440 | 82,406–83,372 |
| Audio buffer to returned Tiny transcript, median | 422 ms | 445 ms |
| Observed renderer HTTP(S) requests after attach | 0 | 0 |
| Ad hoc arm64 DMG | 275,473,921 B | 275,498,944 B |
| Private AppKit text insertion proxy, median | 0.849 ms | 0.637 ms |

Cold launches ranged from 1,137 to 1,912 ms before and 1,202 to 1,590 ms after. First baseline inference took 8,650 ms. Later baseline attempts took 422 and 406 ms. Revised attempts took 489, 360 and 445 ms. Capture duration followed the sample loop, so byte lengths and transcript lengths vary. This is a synthetic browser capture and separate real inference IPC benchmark. It does not exercise the full dictation state machine, physical microphone, dropout rate, network traffic from the main process, model downloads, or a remote provider. The zero request count has that limited meaning.

For insertion run `node scripts/bench-paste-macos.cjs /path/to/checkout` on each tree. This compiles the real Swift transcript promise into an isolated harness with a unique pasteboard and a windowless NSTextView. All 31 timed insertions after five warmups produced exact text on both builds. p95 was 1.890 and 0.894 ms. The production helper was identical, so interpret this difference as variability. The test never sends keys, reads the general clipboard, switches focus or exercises Accessibility. Stop-to-insert in a third-party application remains unmeasured.

## Audio and native-code decision

Three runs of 31 iterations per duration after five warmups each, reporting the median of the run medians and the median of the three p95 values. Every iteration checked the length and the last sample of each 100 ms chunk.

| Audio duration | Before median / p95 | After median / p95 |
|---|---:|---:|
| 5 seconds | 0.046 / 0.237 ms | 0.032 / 0.065 ms |
| 60 seconds | 0.461 / 1.034 ms | 0.326 / 0.610 ms |
| 240 seconds | 1.725 / 2.477 ms | 1.363 / 1.864 ms |

The 240-second case no longer constructs a second 3,840,000-element Int16Array. That removes one 7,680,000-byte allocation and its copy. This does not eliminate the Blob, IPC or WebM fallback. Beyond 240 seconds the tap falls back to compressed capture. The current dictation limit remains five minutes. Permission checks now respond to lifecycle events. The input meter updates at most every 80 ms while testing. The overlay clock is separate and updates once per second.

Electron remains a substantial memory and distribution cost. Retain the tested Swift and C hooks, SQLite data access and existing native model runtimes. There is no Cargo workspace, Rust component or demonstrated reason to add a Rust bridge for this operation. Rust fmt, Clippy and tests do not apply. Next profile Chromium process private memory, idle wakeups, package contents, real microphone buffer losses and stop-to-insert p95. If those data justify a native experiment, isolate capture behind a reversible interface, compare against the same devices and stop on permission, recovery or latency regressions. Keep existing local data formats.

## Local multilingual spot check

Run `node scripts/bench-desktop.cjs "$EXECUTABLE" "$OUTPUT" --languages "$TURBO_MODEL"` with the installed Samantha and Damayanti voices and ggml-large-v3-turbo-q5_0.bin. The probe calls the packaged whisper.cpp IPC with language autodetection. The three single clips took 3,684, 3,908 and 3,777 ms. English changed “Maya” to “myya”. Indonesian changed “tiga” to “3”. The mixed sentence matched exactly. These synthetic samples do not establish accuracy for natural speech, accents or hosted inference. [Cloud evaluation plan](CLOUD.md#model-decision).
