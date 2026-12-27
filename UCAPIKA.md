# Ucapika

Ucapika is a local-first desktop dictation and voice-editing app built from OpenWhispr. It runs independently of OpenWhispr's hosted API and authentication. Transcription history is kept in embedded SQLite, and on-device inference runs in local sidecar processes.

## Install

1. Open the [installer workflow](https://github.com/AndiAbi4925/Ucapika/actions/workflows/ucapika-build.yml) and choose a successful run for the branch or tag you want.
2. On macOS, download the artifact for your architecture, unzip it, open the DMG and drag Ucapika into Applications. Launch it from Applications. For a trusted, unnotarized build blocked by Gatekeeper, follow [Apple’s Open Anyway steps](https://support.apple.com/en-us/102445).
3. On Windows x64, unzip the Windows artifact and run the NSIS installer. If SmartScreen flags your trusted unsigned build, choose **More info** and **Run anyway** when available. [Microsoft SmartScreen guide](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
4. Start as a guest. **Skip to Notes** lets you type without microphone access. For speech, allow Microphone and choose a local speech model. A configured private pilot also offers **Ucapika AI**. Read the processing notice before opting in. No account is needed for either route.
5. Choose **Try in practice**, speak and stop. Edit, copy or save the result as a note. On macOS you can continue with manual copy and enable Accessibility later for automatic insertion. Install the optional local writing model for voice edits and fuller local cleanup.

[Review the revision and its release checks](docs/revision/README.md).

An ad-hoc signed update can leave an old device-control entry enabled in System Settings. If Ucapika still shows **Enable Accessibility**, remove its entry using **−**, add `/Applications/Ucapika.app` using **+**, turn on the new entry, and reopen Ucapika.

## Shortcuts

| Action | macOS | Windows |
| --- | --- | --- |
| Start dictation | Tap Fn twice | Ctrl + Win |
| Stop and transcribe | Tap Fn once | Ctrl + Win |
| Start or apply an edit to selected text | Cmd + Option + Shift + E | Ctrl + Alt + Shift + E |

Focus a text field before dictating. For editing, select editable text in the target app, press the edit shortcut, speak your instruction, then use the same shortcut to apply it. Use the target app’s standard Undo command to revert a replacement. The **Shortcuts** card in Settings captures a new combination and reports conflicts. If Globe also triggers macOS Dictation or Emoji, or your keyboard does not send Fn, use **Option + Shift + Space** in Settings. On Windows, try **Ctrl + Shift + Space** if the default conflicts. Hold-to-talk remains a separate option.

Choose insertion for typing in another app or save a voice note to avoid pasting. Notes are local and can be edited, copied, exported as Markdown or deleted. The latest saved voice note opens on relaunch. Drag the recorder to move it. To hide it between takes, clear **Keep the recorder visible when idle**. Use the tray or menu bar to bring it back.

The recording pill counts down during the last 15 seconds of a five-minute dictation. If the limit stops the recording, review or copy the result from the popup.

## Build from source

Use Node.js 24 and the native platform toolchain. On macOS install Xcode Command Line Tools and `pkg-config` (for example, `brew install pkgconf`). On Windows run the FFmpeg preparation script in an MSYS2 UCRT64 shell with GCC, curl, tar, make, and `mingw-w64-ucrt-x86_64-pkgconf`. Run packaging in a regular Windows shell with the MSVC build environment for native helpers.

```bash
npm ci
npm run dev
```

```bash
# macOS, native architecture
bash scripts/build-ucapika-ffmpeg.sh
npm run build:mac
open dist/*.dmg
```

```sh
# Windows x64, after npm ci and FFmpeg preparation
npm run build:win
```

The macOS build is ad-hoc signed by default. The Windows installer is unsigned by default. Set `CSC_LINK` and `CSC_KEY_PASSWORD` on macOS to supply your Developer ID certificate. For notarization, set `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID` or provide the App Store Connect API key variables. Windows signing uses `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`. In GitHub Actions the macOS signing secrets are prefixed with `MAC_`. Installer artifacts are uploaded on pushes to `ucapika/main-build`, `main`, and version tags.

## Models and data

- **Whisper Large v3 Turbo Q5**, 574 MB, is the multilingual default. It uses whisper.cpp and supports Metal acceleration on Apple Silicon. The Base and Tiny models reduce disk and compute use.
- **Qwen3.5 2B Q4_K_M**, about 1.4 GB, handles text cleanup and selection edits via llama.cpp. It is sized for the M4 Mac’s 16 GB of unified memory. Model files download separately from the app.
- Settings and history live in Electron’s user-data directory. On macOS that is `~/Library/Application Support/Ucapika` and `~/Library/Application Support/Ucapika-development` for dev mode. On Windows it is `%APPDATA%\Ucapika`. The inherited local model cache is `~/.cache/openwhispr` or `%USERPROFILE%\.cache\openwhispr`.
- New profiles start with History off and audio retention set to zero. OpenWhispr’s marketing and product-event collectors are disabled by default. After the model download, speech recognition and writing assistance run on this device without API keys.
- **Cloud speech fallback** in Settings → Advanced is opt-in. With your own OpenAI key, Ucapika can send the recording and vocabulary hints to OpenAI if local transcription fails. Writing assistance continues to use the downloaded local model.

- The private pilot sends only opted-in speech to its gateway. Failed uploads can be retried as notes, exported or deleted in Dictation. With Google backup configured, the Notes editor can save a separate copy to Drive. Automatic sync stays off. [Private configuration and limits](docs/revision/CLOUD.md).

## Attribution

OpenWhispr is MIT-licensed. The original [LICENSE](LICENSE) and copyright notice are included. The [Whisper code and weights](https://github.com/openai/whisper) and [llama.cpp](https://github.com/ggml-org/llama.cpp) use MIT. [Qwen3.5 2B](https://huggingface.co/Qwen/Qwen3.5-2B/blob/main/LICENSE) uses Apache 2.0, with retention of license and attribution required on redistribution. [Silero VAD](https://github.com/snakers4/silero-vad/blob/master/LICENSE) is MIT. [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE) uses Apache 2.0. Inter and Nunito use the SIL Open Font License 1.1. Their notices are in `src/assets/fonts/ucapika`. Electron includes Chromium’s third-party notices in the app bundle.

The packaged converter uses FFmpeg 7.1.4 (LGPL 2.1 or later) with shared libraries for LAME 3.100 (LGPL 2.0 or later) and Opus 1.6.1 (BSD 3-Clause). The source archives, build script, and license notices ship in the app’s `bin/ffmpeg-source` resources. FFmpeg runs as a separate process. [FFmpeg](https://ffmpeg.org/legal.html), [LAME](https://lame.sourceforge.io/), [Opus](https://opus-codec.org/license/)
