# Private speech pilot and optional backup

**The shipping build has no public inference service.** A new profile works offline with local models. An explicitly configured pilot offers Ucapika AI first, with a separate consent step. Existing users can opt in from Settings. The product name identifies this workflow. The models come from existing providers.

## Model decision

| Route | Evidence | Decision |
|---|---|---|
| Groq Whisper Large V3 Turbo | $0.04/hour, 10-second billing floor, reported 216× real time and 12% WER across provider benchmarks. [Groq speech](https://console.groq.com/docs/speech-to-text) | Start with batch dictation after stop. Supports multilingual input. No translation claims. |
| Groq Whisper Large V3 | $0.111/hour, 189× and 10.3% on the same published comparison. [Groq comparison](https://console.groq.com/docs/speech-to-text) | Next accuracy candidate if names, numbers or mixed speech regress. |
| Deepgram Nova-3 | Streaming option. $0.0058/min multilingual at the checked pay-as-you-go rate. Indonesian appears as its own language choice. Verify the exact language pair before relying on multi mode. [Prices](https://deepgram.com/pricing) and [languages](https://developers.deepgram.com/docs/models-languages-overview) | Revisit if live partial text is essential. Commercial API, separate contractual and retention review. |
| Existing whisper.cpp Turbo Q5 and llama.cpp Qwen3.5 2B | Separate downloads, local processing, no inference bill. [Whisper MIT and language variability](https://github.com/openai/whisper) and [Qwen license](https://huggingface.co/Qwen/Qwen3.5-2B/blob/main/LICENSE) | Keep for privacy, local editing and offline use. No evidence yet for a GPU fleet or a new model runtime. |

Turbo reduces decoder depth. Published speed and aggregate WER cannot establish Indonesian, English or code-switch quality on these devices. [Turbo model card](https://huggingface.co/openai/whisper-large-v3-turbo). The pilot leaves language unset and sends neither contacts nor vocabulary. Dictation preserves the STT response. Only a voice note requests a short summary in the original language using hosted gpt-oss-20b. Keep local cleanup and selected-text editing separate. Review names, numbers and language drift before using summaries. [Model provenance and Apache 2.0 license](https://openai.com/index/introducing-gpt-oss/).

At $0.17/M input and $0.36/M output, 300 input tokens and 100 total output tokens including reasoning add $0.000087 to $0.000667 for a full minute of Turbo. That is about **$7.54 per 10,000 minutes** if every minute gets one such summary, or $6.67 for transcription alone. Short files, more tokens and retries increase cost. Hosting, taxes and egress excluded. [Groq prices](https://console.groq.com/docs/models). Recheck rates and a provider-side spending ceiling before authorization.

For a controlled evaluation, use consented reference transcripts, stratified by Indonesian, English and mixed speech, speaker, microphone and noise. Compare identical clips and normalized WER, named-entity errors, number preservation, language switches, hallucinations during silence, summary fidelity, p50/p95 stop-to-text and actual cost. Include short takes and the five-minute limit. No hosted accuracy or latency result has been collected.

## Development without credentials

Use the repository dependencies. With a packaged executable and playwright-core available, run from the repository root.

```sh
node --import tsx --test test/helpers/ucapika*.test.js test/helpers/oauthLoopbackFlow.test.js
node scripts/bench-desktop.cjs "$EXECUTABLE" "$OUTPUT" --pilot-test
```

The second command opens an isolated temporary profile, uses synthetic bytes, a random guest token, an in-memory ledger and a fixture provider on IPv4 loopback only. It fails if the port is busy. It tests blocked pre-consent submission, the consent button, provider failure, recovery after reload, a note with summary, acknowledgement, long edits and reopening. It never requests hosted inference. Adapter tests inspect the actual multipart and JSON requests using injected transport.

## Real pilot requires separate authorization

1. Run the server separately on a trusted private host. Set UCAPIKA_PRIVATE_PILOT=1, provide a fresh random 32-byte base64url UCAPIKA_GUEST_TOKEN and inject GROQ_API_KEY through the server's secret store. Use a private persistent working directory and run `node /path/to/gateway/server.js`. The usage database contains UTC day, seconds and reserved microdollars. Keep exactly one instance per ledger and one private pilot credential. No key files belong in the repository.
2. On the desktop supply only the pilot switch and guest token at runtime. Never include a provider key in the build. The desktop expects 127.0.0.1 port 47831. Only use a trusted same-host session or an authenticated encrypted tunnel that owns that loopback port **before** enabling the client. The loopback HTTP transport cannot authenticate a local impersonator. The gateway uses fixed HTTPS provider URLs, rejects redirects and never accepts caller-supplied endpoints. Do not bind it publicly or distribute a shared credential.
3. The desktop checks the top-level sender, device policy and local consent. Sign-in is unnecessary. The server verifies bearer credentials, rejects browser origins and accepts only bounded mono 16 kHz PCM16 WAVs of up to 300 seconds. It permits one active job, six submissions per minute and reserves at most 600 billed seconds and 20,000 microdollars per UTC day across this pilot. Each STT attempt rounds up with a ten-second floor. Each summary reserves $0.003, caps input at 12,000 bytes and completion at 768 tokens. These are conservative estimates, not a provider-enforced invoice guarantee.
4. Only 502 and 503 responses get one retry with another reservation. The provider deadline is 45 seconds and client deadline 50 seconds. Disconnection aborts upstream fetch. The NDJSON stream carries transcript then optional summary. It does not supply live word hypotheses. Failed summaries preserve the transcript. The gateway buffers audio for a request and persists no transcript, summary or recording. Groq may retain content for up to 30 days for safety or reliability. Zero data retention has not been configured or verified. [Provider data controls](https://console.groq.com/docs/your-data).
5. Undelivered pilot WAVs use the existing OS-backed encryption under the user profile in ucapika-retry. Ten entries maximum, manual retry or export and deletion. Exported WAVs are ordinary unencrypted files. Local deletion cannot recall a previous provider request. Revoking consent disables further submissions. Recovery requires writable space and an available key store. A full vault, process loss during capture, or a take beyond the accepted limit can still prevent recovery. Local history and raw-audio retention remain separate, off by default. [Electron storage limitations](https://www.electronjs.org/docs/latest/api/safe-storage).

Before any public rollout, require authenticated HTTPS gateway identity, short-lived per-install grants, revocation, anti-abuse controls, shared transactional quotas and daily hard limits, provider retention approval, service health and a deletion process. A small service with relational counters is sufficient initially. Add managed Postgres only when multiple instances require it. Never store audio in the usage database. No hosting, OAuth client, provider account or billing plan was created here.

## Optional account

Set UCAPIKA_GOOGLE_CLIENT_ID only for an authorized **desktop** OAuth client with Drive access. Without it the backup control stays hidden. Notes uses the system browser, random state, S256 PKCE, a short-lived loopback callback and a local completion page. Only the main process holds the expiring access token in memory. No refresh token is stored. Personal accounts cannot bypass managed policy. [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252) and [Google desktop flow](https://developers.google.com/identity/protocols/oauth2/native-app).

After sign-in choose a saved note and explicitly upload its title and text. Google stores an independent JSON snapshot up to 1 MiB in the application's hidden Drive folder. No audio, history database or preferences are included. There is no end-to-end encryption on Drive. Restoring creates a new local note, so device edits cannot overwrite each other. Export via Markdown locally. Delete a remote copy with the separate permanent-delete confirmation. Sign-out clears the local session and leaves existing backups intact. Access can also be revoked in Google. [Drive app data](https://developers.google.com/workspace/drive/api/guides/appdata) and [multipart uploads](https://developers.google.com/workspace/drive/api/guides/manage-uploads).

Tests cover the optional Google integration with simulated network responses, a loopback callback and editor interactions. A real desktop OAuth project must verify consent, token exchange, revocation and two-device restore before enabling this option for users. No automatic synchronization or proprietary account database was added.
