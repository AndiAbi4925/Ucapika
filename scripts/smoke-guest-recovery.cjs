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
        return "Synthetic transcript";
      },
      async summarize() {
        return "Synthetic summary";
      },
    },
  });
  server.listen(47831, "127.0.0.1");
  await once(server, "listening");
  return {
    env: { UCAPIKA_PRIVATE_PILOT: "1", UCAPIKA_GUEST_TOKEN: token },
    close: () => server.close(),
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
      await button("Switch to this device").waitFor();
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
