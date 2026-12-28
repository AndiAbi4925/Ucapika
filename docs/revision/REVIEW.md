# Product and interaction review

## Scope

The shipping Ucapika entry points are the six primary sections, the dictation and recovery windows, status messages, tray, permission links and local helpers. The inherited OpenWhispr tree still contains upstream chat, enterprise, meeting, sync and connector screens. The audit covers Ucapika entry points and their shared code. Those upstream products and all native permission-dialog variations were not visually audited. Use [the hardware checklist](NATIVE-QA.md) before a release. The captures below use only synthetic test data.

## First use

| Baseline | Revised |
|---|---|
| ![Large first-use prompt and model management](screens/before-Dictation.png) | ![Shorter prompt and guest Notes action](screens/after-Dictation.png) |
| ![Clipped last key in the voice edit shortcut](screens/before-Settings.png) | ![Complete shortcut, purpose label and fallback](screens/after-Settings.png) |

- Dictation now presents the next available action. An unconfigured guest can type immediately. Practice can reject an empty recording, transcribe a short take, let the user edit, copy or save and return focus. Finishing setup without Accessibility keeps automatic insertion off.
- The model list no longer presents the optional writing download as part of initial speech setup. A configured pilot offers a separate upload disclosure. In a normal build, offline speech still needs one installed speech model. The product neither creates an account nor fabricates an active cloud subscription.
- History explains the off state. Local history is still opt-in. Notes continue to use private SQLite rows. Pending edits flush on blur and on leaving the editor. A failed save can be retried. The latest saved voice note opens on reload. Insertion and note saving use distinct destinations.
- Vocabulary keeps its existing add, search and removal model. Settings wraps shortcut combinations and gives each capture field an accessible name. The personal-key option moves under Advanced. About retains license details and provenance.
- The panel retains Nunito, Inter, dark ink and bright green. The main panel is light. The 480 × 480 minimum uses a two-row navigation area, below the window controls, with a vertically scrollable content pane. At 680 the notes editor stacks below the list. Longer content stays in the editor. [Minimum-size settings](screens/small-Settings.png) and [Notes](screens/small-Notes.png).

## Recorder and interruptions

| Idle | Recording | Waiting for text | Summarizing |
|---|---|---|---|
| ![Idle logo](screens/Idle.png) | ![Timer, stop, measured levels and cancel](screens/Recording.png) | ![Transcribing](screens/Transcribing.png) | ![Creating the summary](screens/Summary.png) |

The recorder keeps the original nonfocusable window and drag handling. A saved relative position is clamped to an available display. Tray reopening no longer requests keyboard focus. The visible waveform consumes an actual stream only during recording. The timer updates once per second. A hover label previously covered the status after clicking Stop. Busy states now suppress that label. Local notes report success only after the database write. System notifications and native permission sheets retain OS styling.

[Recovery choices](screens/Recovery.png) · [Restored note with summary](screens/Recovered.png) · [Saved notification](screens/Saved.png)

## Review method

Use the Playwright driver on a disposable packaged profile. The regular probe visits each section at 960 × 640 and 680 × 640, with 2× scaling at 680. Without a WAV it also covers 480 × 480. It measures horizontal canvas overflow, takes screenshots and tabs to the next navigation item. This detects major layout errors but does not catch every clipped child. The baseline shortcut defect required a screenshot inspection.

For the separate end-to-end fixture use `node scripts/bench-desktop.cjs "$EXECUTABLE" "$OUTPUT" --pilot-test "$SYNTHETIC_WAV"`. The last argument must be a synthetic speech WAV. The detector tests consent before a request, injects one outage, retries, saves a transcript and summary, edits and reloads more than 12,000 characters, disables insertion and selects Notes. It feeds a decoded audio stream to the recorder in this test profile. It cancels one recording, checks the provider count, starts again, stops, checks each busy stage and waits for the saved state. No provider key, production inference, physical key event or general clipboard is required.

Calculated contrast from design tokens is 9.37 to 1 for dark ink on primary green, 6.85 to 1 for muted text on white, 6.50 to 1 on mist, 6.23 to 1 for blue focus on white and 4.02 to 1 for control borders on white. This subset cannot establish complete accessibility conformance. Impeccable's static scan of the Ucapika component directory returned no findings. Remaining checks include native keyboard access to the floating window, screen readers, display changes and every OS permission state.

## Design and engineering references

- Keep the first task short and skippable. Ask for access only in context. [Apple onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding) and [UX writing](https://developer.apple.com/design/human-interface-guidelines/writing).
- Use actual progress, reversible actions and clear failure recovery. [Nielsen Norman Group](https://www.nngroup.com/articles/ten-usability-heuristics/). Compare observable focus and contrast against [WCAG 2.2](https://www.w3.org/TR/WCAG22/).
- Prioritize an existing desktop hierarchy, legible controls and native conventions. Avoid decorative badges, fabricated telemetry, competing motion and redundant section labels. [Impeccable](https://github.com/pbakaus/impeccable) and [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill).
- Apple documents a [secondary Fn modifier](https://developer.apple.com/documentation/coregraphics/cgeventflags/masksecondaryfn). A flag does not guarantee a particular keyboard emits it. The Swift listener uses flags changes and a chord interruption event without retaining typed keys. Toggle thresholds are a 240 ms maximum press, 420 ms gap and 60 ms action debounce. The hint waits 421 ms after release, and a second down cancels it. The application no longer suppresses the user's Globe preference on this path. [Electron media access](https://www.electronjs.org/docs/latest/api/system-preferences#systempreferencesgetmediaaccessstatusmediatype-windows-macos) informs microphone checks on both systems.
- Measure allocations before moving the boundary. [Rust skills source](https://github.com/leonardomso/rust-skills) informed the review. The application uses its existing native layers. [Playwright](https://github.com/microsoft/playwright) drives Chromium through CDP in the test profile.
