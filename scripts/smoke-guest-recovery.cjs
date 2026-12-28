// Invoked by bench-desktop.cjs --pilot-test with synthetic data only.
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const { gateway, budget } = require("../gateway/server");

exports.fixture = async () => {
  const token = randomBytes(32).toString("base64url");
  let calls = 0;
  const server = gateway({
    token,
    ledger: budget(":memory:"),
    provider: {
      async transcribe() {
        if (!calls++) throw new Error("simulated outage");
        if (calls >= 3) await new Promise((resolve) => setTimeout(resolve, 1000));
        return "Synthetic transcript";
      },
      async summarize() {
        if (calls >= 3) await new Promise((resolve) => setTimeout(resolve, 1000));
        return "Synthetic summary";
      },
    },
  });
  server.listen(47831, "127.0.0.1");
  await once(server, "listening");
  return {
    env: { UCAPIKA_PRIVATE_PILOT: "1", UCAPIKA_GUEST_TOKEN: token },
    close: () => server.close(),
    async overlay(panel, out, fixture) {
      const nav = panel.locator("nav[aria-label=Primary]");
      await nav.getByText("Settings", { exact: true }).click();
      await panel.getByLabel("Insert results automatically").uncheck();
      await panel.getByLabel("Keep the recorder visible when idle").check();
      await nav.getByText("Dictation", { exact: true }).click();
      const finish = panel.getByRole("button", { name: /Finish setup|Continue with manual copy/ });
      await finish.click();
      await panel.getByLabel("When I use the recording shortcut").selectOption("note");
      const pages = panel.context().pages();
      let pill;
      for (const page of pages) if (await page.locator(".voice-pill-control").count()) pill = page;
      assert.ok(pill, "recorder window unavailable");
      pill.setDefaultTimeout(7000);
      const shot = async (name) =>
        pill.screenshot({
          path: require("node:path").join(out, name + ".png"),
          omitBackground: true,
        });
      await pill.evaluate(async (sample) => {
        if (
          localStorage.getItem("ucapikaDestination") !== "note" ||
          localStorage.getItem("ucapikaCloud") !== "true"
        )
          throw new Error("Unexpected speech route");
        const graph = new AudioContext();
        const input = graph.createBufferSource();
        input.buffer = await graph.decodeAudioData(Uint8Array.fromBase64(sample).buffer);
        input.loop = true;
        const sink = graph.createMediaStreamDestination();
        input.connect(sink);
        await graph.resume();
        input.start();
        navigator.mediaDevices.getUserMedia = async () => sink.stream.clone();
      }, fixture);
      const control = pill.locator(".voice-pill-control");
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await wait(500);
      await shot("Idle");
      try {
        await control.click();
        await pill.getByRole("timer").waitFor();
        await wait(1500);
        await shot("Recording");
        await pill.getByLabel("Cancel recording").click();
        await pill.getByRole("timer").waitFor({ state: "detached" });
        await wait(600);
        assert.equal(calls, 2);
        await control.click();
        await pill.getByRole("timer").waitFor();
        await wait(2200);
        await pill.getByLabel("Stop recording").click();
        await pill.getByText("Transcribing…", { exact: true }).waitFor();
        await wait(350);
        assert.doesNotMatch(await pill.locator("body").innerText(), /Processing\.{3}|Processing…/);
        await shot("Transcribing");
        await pill.getByText("Creating your summary…", { exact: true }).waitFor();
        assert.equal(await pill.getByText("Your recording has been saved.").count(), 0);
        await shot("Summary");
        await panel.locator(".uc-notes-editor textarea").waitFor();
        await pill.getByText("Your recording has been saved.").waitFor();
        await wait(250);
        await shot("Saved");
        assert.equal(calls, 3);
        assert.match(
          await panel.locator(".uc-notes-editor textarea").inputValue(),
          /Synthetic summary/
        );
      } catch (error) {
        await shot("Failure");
        throw error;
      }
    },
    async verify(panel, shot) {
      const wav = Buffer.alloc(32044);
      wav.write("RIFF");
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write("57415645666d74201000000001000100803e0000007d00000200100064617461", 8, "hex");
      wav.writeUInt32LE(wav.length - 44, 40);
      const api = (action) =>
        panel.evaluate((action) => window.electronAPI.ucapikaCloud(action), action);
      const send = () =>
        panel.evaluate(
          (b64) =>
            window.electronAPI.ucapikaCloud("transcribe", {
              audio: Uint8Array.fromBase64(b64).buffer,
              note: true,
            }),
          wav.toString("base64")
        );
      const button = (name) => panel.getByRole("button", { name, exact: true });
      assert.deepEqual(await api("status"), { available: true, enabled: false, pending: [] });
      assert.equal((await send()).error, "blocked");
      assert.equal(calls, 0);
      await button("Allow cloud processing").click();
      const allowed = button("Switch to this device");
      const unavailable = panel.getByText(/Secure storage is unavailable/);
      await allowed.or(unavailable).first().waitFor({ timeout: 22000 });
      if (await unavailable.isVisible()) {
        assert.equal((await api("status")).enabled, false);
        assert.equal((await send()).error, "blocked");
        assert.equal(calls, 0);
        await shot("StorageUnavailable");
        throw new Error(
          "Storage unavailable. Verified that consent stayed off and no audio was uploaded."
        );
      }
      assert.equal((await send()).error, "offline");
      assert.equal((await api("status")).pending.length, 1);
      await panel.reload();
      await button("Retry as note").waitFor();
      await shot("Recovery");
      await button("Retry as note").click();
      const editor = panel.locator(".uc-notes-editor textarea");
      await editor.waitFor();
      assert.match(await editor.inputValue(), /Synthetic transcript[\s\S]+Synthetic summary/);
      await panel.waitForFunction(
        async () => (await window.electronAPI.ucapikaCloud("status")).pending.length === 0
      );
      await shot("Recovered");
      const text = "Catatan hari ini. " + "longword".repeat(1500);
      await editor.fill(text);
      await panel.getByText("Saved on this device", { exact: true }).waitFor();
      await panel.reload();
      await editor.waitFor();
      assert.equal(await editor.inputValue(), text);
      assert.equal(calls, 2);
    },
  };
};
