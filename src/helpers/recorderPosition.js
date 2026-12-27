const fs = require("node:fs/promises");
const path = require("node:path");

function restoreBounds(saved, displays, size) {
  const display = displays.find((d) => d.id === saved?.displayId);
  if (!display || !Number.isSafeInteger(saved.x) || !Number.isSafeInteger(saved.y)) return null;
  const area = display.workArea;
  const clamp = (offset, available) => Math.max(0, Math.min(offset, available));
  return {
    x: area.x + clamp(saved.x, area.width - size.width),
    y: area.y + clamp(saved.y, area.height - size.height),
    ...size,
  };
}
function recorderPosition(base) {
  const file = path.join(base, "recorder-position.json");
  let queue = Promise.resolve();
  return {
    async read(displays, size) {
      try {
        return restoreBounds(JSON.parse(await fs.readFile(file, "utf8")), displays, size);
      } catch {
        return null;
      }
    },
    save(bounds, display) {
      const position = {
        displayId: display.id,
        x: bounds.x - display.workArea.x,
        y: bounds.y - display.workArea.y,
      };
      queue = queue
        .then(async () => {
          await fs.writeFile(file + ".tmp", JSON.stringify(position), { mode: 0o600 });
          await fs.rename(file + ".tmp", file);
        })
        .catch(() => {
          /* An unavailable profile should never block dragging. */
        });
      return queue;
    },
    clear() {
      queue = queue.then(() => fs.rm(file, { force: true })).catch(() => {});
    },
  };
}
module.exports = { recorderPosition, restoreBounds };
