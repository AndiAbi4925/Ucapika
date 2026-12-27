const { test } = require("node:test");
const assert = require("node:assert/strict");
const { backupSession } = require("../../src/helpers/ucapikaBackup");

function harness(overrides = {}) {
  const calls = [];
  const redirect = "http://127.0.0.1:12345/callback";
  const flow = async (options) => {
    const url = new URL(options.buildAuthUrl(redirect, "state", "challenge"));
    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(url.searchParams.get("scope"), "https://www.googleapis.com/auth/drive.appdata");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("state"), "state");
    return options.handleCallback("code", redirect, "verifier");
  };
  async function request(url, opts) {
    calls.push({ url, opts });
    assert.equal(opts.redirect, "error");
    if (url.endsWith("/token")) {
      assert.equal(opts.body.get("code_verifier"), "verifier");
      assert.equal(opts.headers.Authorization, undefined);
      return Response.json({
        access_token: "fixture",
        expires_in: 300,
        scope: "https://www.googleapis.com/auth/drive.appdata",
      });
    }
    assert.equal(opts.headers.Authorization, "Bearer fixture");
    if (overrides.drive) return overrides.drive(url, opts);
    if (url.includes("spaces="))
      return Response.json({
        files: [{ id: "x_1", createdTime: "2026-12-01T00:00:00Z", size: "512" }],
      });
    return Response.json({ title: "Title", content: "Body", id: 123, space_id: 1 });
  }
  return { calls, run: backupSession("test", overrides.flow ?? flow, request) };
}
test("guest status stays offline and Google PKCE sign-in alone uploads nothing", async () => {
  const { run, calls } = harness();
  assert.equal((await run("status")).connected, false);
  assert.ok((await run("upload")).error);
  assert.equal(calls.length, 0);
  assert.deepEqual(await run("connect"), { connected: true });
  assert.equal(calls.length, 1);
  await run("upload", { title: "Catatan", content: "Hello", secret: "private" });
  assert.match(calls[1].opts.body, /appDataFolder/);
  assert.doesNotMatch(calls[1].opts.body, /private/);
  assert.ok((await run("upload", { title: "x", content: "x".repeat(1048576) })).error);
  assert.equal(calls.length, 2);
});
test("only listed snapshots are accessible, restored data excludes local ids and sign-out clears access", async () => {
  const { run, calls } = harness();
  await run("connect");
  assert.ok((await run("delete", { id: "x_1" })).error);
  assert.equal((await run("list")).items.length, 1);
  assert.deepEqual(await run("restore", { id: "x_1" }), {
    note: { title: "Title", content: "Body" },
  });
  await run("delete", { id: "x_1" });
  assert.equal(calls.at(-1).opts.method, "DELETE");
  assert.ok((await run("restore", { id: "x_1" })).error);
  await run("disconnect");
  assert.ok((await run("list")).error);
  assert.equal(calls.length, 4);
});
test("revoked authorization and interrupted login never leak tokens or reconnect", async () => {
  const { run } = harness({ drive: () => new Response("", { status: 401 }) });
  await run("connect");
  assert.equal((await run("list")).error, "signed-out");
  let finish;
  const next = harness({
    flow: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  }).run;
  const login = next("connect");
  await next("disconnect");
  finish({ token: "stale", until: Date.now() + 60000 });
  assert.equal((await login).error, "signed-out");
  assert.equal((await next("status")).connected, false);
});
