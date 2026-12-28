# Native acceptance checklist

The [Mac follow-up](MAC-FOLLOWUP.md) records native results and the remaining hardware checks for the later build.

Use a disposable profile, synthetic text, a test microphone and no personal notes. Record OS version, CPU, display scale, keyboard model, app version, run ID and permission state. Keep hosted inference disabled until explicitly authorized. A build or browser pass alone cannot sign off these cases.

## First launch and permissions

- [ ] On a clean Mac and Windows machine, launch the installed app with updates off. Start a typed note without registering, contacting a hosted account service or opening the mic. Relaunch and confirm persistence.
- [ ] Deny and revoke the microphone. Open settings from the prompt. On Windows check both microphone and desktop-app switches. On Mac check Privacy & Security → Microphone. Return, switch devices, relaunch if the OS requests it and try again. No looping prompt or silent recording.
- [ ] On Mac deny Accessibility. Practice and manual copy must still work. Enable it and check the system recognizes the current binary after update. Check whether Input Monitoring is needed on this OS and keyboard. Do not request it speculatively. Record any permissions required outside the app's guidance.
- [ ] Use Tab, Shift-Tab, Return, Space and Escape without a pointer, then VoiceOver or Narrator. Verify meaningful names for both shortcuts, stop, cancel, history deletion, note deletion, model progress and error recovery. Verify 100%, 125%, 150% and 200% scaling, increased text size, long names, reduced motion and OS dark appearance. The panel intentionally uses its existing light palette.

## Shortcuts, audio and delivery

- [ ] Try built-in Mac Fn/Globe, an external Apple keyboard and a keyboard whose Fn is handled in firmware. Check the system Emoji and Dictation bindings with each. A lone tap should display the delayed hint, double tap should start once without flashing, single tap should stop, holds and chords should do neither in toggle mode. Repeat quickly and during processing. Verify the OS preference is unchanged. Test push-to-talk separately.
- [ ] Register Option + Shift + Space or Ctrl + Shift + Space. Verify a registration conflict gives feedback and keeps the old shortcut. Check the existing Windows Ctrl + Win choice. Repeat minimized, tray-only, after sleep and after permission revocation. Confirm no unrelated text enters logs.
- [ ] Exercise input switching, Bluetooth disconnect, USB removal, default-device change, silent input, mute, sleep/wake, rapid cancel/restart and the final countdown. Check 5 s, 60 s, 239 s, 241 s and the five-minute boundary. Check tail words, duplicates, gaps, microphone indicator shutdown and recovery. Verify the actual level bars track silence and speech.
- [ ] Move the recorder between displays with negative coordinates and mixed scale. Pin, hide, restore via tray, relaunch, disconnect the monitor while recording and change the work area. Keep the active text field focused. Check stop, cancellation, summary failure, transcribing and saved messages, including when the pointer rests over the stop button.
- [ ] Compare TextEdit, Notes, Word, Notepad, Chromium, Firefox, VS Code and a multiline field. Confirm insertion exactly once at the original caret. Change focus mid-take and test protected input. Expect safe refusal and manual copy. Check clipboard restoration and a competing copy. Verify selected-text edits, undo and that note mode never pastes.
- [ ] Measure start-to-first-frame, dropped samples and stop-to-confirmed-insertion using OS tracing and a controlled receiving app over at least 30 short and long takes. Record p50/p95 separately for each OS, local versus authorized hosted inference, warm versus cold, and battery versus AC. Measure private memory, CPU and network bytes for the complete process tree.

## Persistence and cloud gates

- [ ] Back up a test profile before upgrading. Verify dictionary, preferences, old notes and history. Type during autosave, change selection, blur, relaunch and simulate a full disk. Ensure an unsuccessful write never reports success. Check large imports and Markdown export. Restore the backup in a separate profile.
- [ ] Confirm history and audio retention defaults, independent consent for the private pilot and personal fallback, OS credential protection, deletion after delivery, manual export and confirmed deletion. Revoke consent while a request is active. Test a locked keychain and a full ten-item vault.
- [ ] In the isolated fixture interrupt a connection before upload, mid-transcript and mid-summary. With approved provider credentials later, test quota exhaustion and retries, sleep, termination, offline relaunch, client cancellation, provider-side accounting and deletion policies. Monitor for plaintext audio, transcripts or credentials in logs.
- [ ] With approved Google desktop credentials, use the browser to cancel, sign in, sign out mid-request, switch accounts and revoke Drive access. Confirm no silent upload. Restore the same backup on two devices, edit independently, delete the remote copy and verify local data survives.
- [ ] Validate Developer ID and notarization, Windows code signing and SmartScreen reputation before distribution. Check uninstall, upgrade and rollback against a copy of an existing profile. Do not sign or publish a production release from this branch without review.
