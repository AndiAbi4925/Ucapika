const test = require("node:test");
const assert = require("node:assert/strict");
const { restoreBounds, recorderPosition } = require("../../src/helpers/recorderPosition");
const fs = require("node:fs/promises");
const display = { id: 4, workArea: { x: -1440, y: -20, width: 1440, height: 900 } };
const size = { width: 208, height: 120 };
test("preserve relative location across display rearrangement and clamp after scaling", async (t) => {
  const dir = await fs.mkdtemp(
    require("node:path").join(require("node:os").tmpdir(), "uc-location-")
  );
  t.after(() => fs.rm(dir, { force: true, recursive: true }));
  const store = recorderPosition(dir);
  assert.equal(await store.read([display], size), null);
  await store.save({ x: -230, y: 770 }, display);
  assert.deepEqual(
    await store.read([{ id: 4, workArea: { x: 0, y: 10, width: 960, height: 720 } }], size),
    { x: 752, y: 610, ...size }
  );
  assert.equal(await store.read([], size), null);
  assert.equal(restoreBounds({ displayId: 4, x: null, y: 10 }, [display], size), null);
});
