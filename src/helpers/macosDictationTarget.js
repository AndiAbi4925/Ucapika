const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");

const PROBE_TIMEOUT_MS = 1800;

// The helper retains the AX element and window for this attempt. Its protocol
// sends verdicts and a process ID only, never the field value or selection.
function watchMacDictationTarget(binary, { spawnProcess = spawn, ownerPid = process.pid } = {}) {
  if (!binary) return null;
  const child = spawnProcess(
    binary.command,
    [...binary.args, "--watch-dictation-target", String(ownerPid)],
    {
      stdio: ["pipe", "pipe", "ignore"],
    }
  );
  const lines = createInterface({ input: child.stdout });
  let closed = false;
  let receive;
  let deadline;
  let failureReason = null;

  function settle(line) {
    if (line === "ACCESSIBILITY_REQUIRED") failureReason = "accessibility-missing";
    clearTimeout(deadline);
    const pending = receive;
    receive = undefined;
    pending?.(line);
  }

  function close() {
    if (closed) return;
    closed = true;
    settle(null);
    lines.close();
    child.kill();
  }

  function nextLine() {
    if (closed) return Promise.resolve(null);
    return new Promise((resolve) => {
      receive = resolve;
      deadline = setTimeout(close, PROBE_TIMEOUT_MS);
    });
  }

  lines.on("line", settle);
  lines.on("close", close);
  child.on("error", close);
  child.stdin.on("error", close);

  const ready = nextLine().then((line) => {
    const [, pid] = /^READY ([1-9]\d*)$/.exec(line ?? "") ?? [];
    if (!pid) close();
    return pid ? Number(pid) : null;
  });

  async function request(command) {
    if (!(await ready) || closed || receive) return null;
    const response = nextLine();
    child.stdin.write(`${command}\n`);
    return response;
  }

  return {
    ready,
    get failureReason() {
      return failureReason;
    },
    async verify() {
      return (await request("check")) === "VALID";
    },
    async insert(text) {
      if (typeof text !== "string" || !text) return "target-unavailable";
      const verdict = await request(`insert ${Buffer.from(text, "utf8").toString("base64")}`);
      if (verdict === "INSERTED") return "inserted";
      if (verdict === "UNAVAILABLE") return "target-changed";
      if (verdict === "UNSUPPORTED") return "target-unavailable";
      return failureReason || "paste-unconfirmed";
    },
    close,
  };
}

module.exports = { watchMacDictationTarget };
