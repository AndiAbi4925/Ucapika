# Ucapika revision handoff

[Mac follow-up, native checks and updated latency measurements](MAC-FOLLOWUP.md) cover the changes after the installer matrix below.

Review [the product diff](https://github.com/AndiAbi4925/Ucapika/compare/1a2d0bed77610748778ead264098fd28c308abb8...revision/ucapika-performance-ux) against the application branch. The repository default branch contains only a README. The application baseline was 1a2d0bed7. This revision uses a dedicated worktree to preserve the original checkout and two pre-existing uncommitted import fixes. Neither main nor the stable release was changed. There is no public inference endpoint or activated paid service.

## Changelog

| Area | Result |
|---|---|
| Audio | Write PCM blocks directly to the WAV, keep compressed capture and the existing spool, refresh permissions on lifecycle changes, sample the settings input meter only during a test and report a disconnected microphone. |
| Dictation | Capture speech route and note destination at activation. Keep note delivery separate from insertion. Preserve the local Whisper, writing-model, selection-edit and manual-copy paths. Fix native ESM resolution for the shared routing module. |
| Guest AI | Add an opt-in private gateway with authenticated loopback requests, upload validation, duration and spend reservations, concurrency and rate limits, deadlines, cancellation and staged transcript and optional summary results. Failures can be retried as notes, exported or deleted. |
| Privacy | Keep history off by default. Do not serialize session credentials during preference writes. Defer OS key access. Refuse to replace an unmigrated credential file. Use bounded asynchronous Electron encryption for new pilot recordings and retain a reader for earlier pilot files. |
| Notes and backup | Provide editable practice with copy and save. Flush autosave on blur, retain drafts after errors and reopen the latest voice note. Optional Google sign-in enables manual text backups. Restore creates another private note. |
| Native controls | Delay the single-tap hint, start on double Fn, stop on single Fn, reject chords, reset on sleep and respect the system Globe setting. Offer a configurable fallback. Check Windows microphone status and link to settings. |
| Recorder | Keep real audio levels, elapsed time, stop and cancel visible while recording. Suppress the redundant processing tooltip. Restore saved position, handle lost displays and show from the tray without requesting focus. |
| Interface | Simplify first use, offer a skip directly to Notes, move the personal key into Advanced, wrap long shortcuts and add narrow layouts and visible focus treatment. Preserve original branding, local data schema and licensed assets. |

[Audit and plan](README.md) · [Screenshots and interaction review](REVIEW.md) · [Measurements](PERFORMANCE.md) · [Cloud architecture, provider evidence and cost](CLOUD.md) · [Native acceptance checklist](NATIVE-QA.md)

## Verification

The application source for the original installer matrix is [d9205aeed](https://github.com/AndiAbi4925/Ucapika/commit/d9205aeed). The first handoff ends at 60757daed. See the follow-up for subsequent source changes. No runtime dependency was added.

| Check | Observed result |
|---|---|
| TypeScript | Passed `npm run typecheck`. |
| ESLint | Passed `npm run lint`, 0 errors and 19 warnings across the root and renderer checks. |
| Full unit and integration suite | 15,737 tests, 15,719 passed, 0 failed, 0 cancelled, 17 skipped, 1 TODO. Node 26.0.0 on macOS arm64, 933.2 s. Skips include Windows and Linux probes. The existing TODO concerns tied timestamps in sync pagination. |
| Additional editor check | The subsequent backup interaction test and three session tests passed. This case is outside the full-suite count. |
| Native probes | Swift Globe helper compiled. The real transcript promise passed late-read, competing-copy and timeout tests with a private pasteboard. A synthetic AppKit text view received every test insert. No active application was controlled. |
| Local speech | Six paired synthetic captures produced local transcripts. Three more samples exercised installed Turbo Q5 in English, Indonesian and mixed speech. No natural-speech accuracy claim. |
| Packaged UI | All six sections visited in the packaged app. No measured horizontal canvas overflow across 960, 680 and 480 widths. The installed pilot fixture exercised consent, interruption, recovery, long-edit persistence, start, cancel, stop, transcription, summary and save. |
| Cloud and accounts | Provider-request formatting, retry, quota, rejection, disconnect, encryption failure, OAuth callback and backup behavior tested with fixtures. No approved live Groq or Google credentials were used. |
| Rust | No Rust build target in this repository. No migration justified by the measured operation. |

### Repeating the suite

Use separate dependency directories for desktop packaging and Node tests. Electron rebuilds better-sqlite3 against its own ABI. Running the Node suite against that binary led to 38 failures, three cancellations and 1,180 skips in an earlier run. Bare Node imports, field direction, tray expectations and mocked display events also needed attention. These were corrected and rerun. The project pins Node 24 for packaging. A separate run with local Node 24.11.0 fixed SQLite but encountered named TypeScript import issues with tsx, including unrelated chat and sync tests. The complete passing run used Node 26.0.0 in an isolated copy with its own native binding. Resolve test-runner parity before making a Node 24 full-suite claim.

```sh
# In a clean test-only checkout with Node 26.0.0
npm ci
npm rebuild better-sqlite3
node --import tsx --test --test-timeout=90000 --test-concurrency=5 "test/**/*.test.js"
```

For installers use the separate [native build instructions](../../UCAPIKA.md#build-from-source). The local ad hoc Mac build was staged outside a synchronized directory after Finder metadata interfered with code signing. The existing LGPL converter was reused locally. CI builds the converter from source.

### Installer evidence

[Final installer workflow](https://github.com/AndiAbi4925/Ucapika/actions/runs/52229126589). No installer was published as a release. The local Apple Silicon DMG was verified, mounted read-only, copied to a disposable directory and checked with `codesign --verify --deep --strict`. The application passed installed smoke and Playwright checks. The packaged main process, preload and storage handlers matched the checkout. The server adapter, ledger and root environment file are absent from app.asar.

- The local ad hoc arm64 DMG is 275,512,291 bytes. SHA-256 `4097207c9e904abc22cc9f5d987ca8832c05c9c33e9651bed04e6554afe3096b`. This file is not notarized. CI builds can have different digests.
- [Windows x64](https://github.com/AndiAbi4925/Ucapika/actions/runs/52229126589/artifacts/18024246746) passed NSIS install, launch, SQLite smoke and uninstall on the Windows runner. The downloaded archive matched the digest on GitHub. Extracted installer SHA-256 `a0e2bf694a203a2a52f78ba6c6ea5349538fe177e0ddf62c4a44cc4cbe8cdb6f`.
- [Apple Silicon](https://github.com/AndiAbi4925/Ucapika/actions/runs/52229126589/artifacts/18024171563) passed the CI DMG mount, signature and installed launch checks as well.
- [Intel Mac](https://github.com/AndiAbi4925/Ucapika/actions/runs/52229126589/artifacts/18023174133) passed DMG mount, signature verification and installed launch on macOS 15 x64.

These artifacts are temporary CI downloads. GitHub reported a Node 20 deprecation warning for the Windows MSVC setup action, which ran successfully under Node 24.

### Release decisions

1. Keep the private pilot gated. Set up external service credentials only after an approved provider, retention policy, production authentication and billing cap exist. Validate hosted Indonesian, English and code-switching on consented clips. A configured pilot offers a no-download route. Ordinary production builds still require local speech models.
2. Keep automatic sync off. Validate Google OAuth and restoration between two devices before offering backup publicly. The account is optional. No Apple login was added.
3. Test physical Fn and Windows shortcut conflicts, native mic permission recovery, background insertion, long recordings, sleep, Bluetooth changes, crash recovery, real multiple displays and screen readers. No claim of lossless recovery in every failure mode. Verify platform signing and notarization before distribution.
4. Revisit CPU, package size and startup after native measurements. The PCM change improves a narrow operation. Several end-to-end medians moved in the opposite direction. Retain Electron pending evidence for a more disruptive change.
