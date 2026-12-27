const MAX_PRESS_MS = 240;
const MAX_GAP_MS = 420;

function createGlobeDoubleTap({ onSingle, schedule = setTimeout, cancel = clearTimeout } = {}) {
  let hint;
  let recordingAtDown = false;
  let lastAction = -Infinity;
  let downAt = null;
  let firstRelease = null;

  function reset() {
    if (hint !== undefined) cancel(hint);
    hint = undefined;
    downAt = null;
    firstRelease = null;
  }

  return {
    down(now, recording = false) {
      if (downAt !== null || now - lastAction < 60) return;
      if (hint !== undefined) cancel(hint);
      hint = undefined;
      recordingAtDown = recording;
      downAt = now;
    },
    up(now, recording = false) {
      const start = downAt;
      downAt = null;
      if (start === null) return false;
      if (recording !== recordingAtDown || now < start || now - start > MAX_PRESS_MS) {
        reset();
        return false;
      }
      if (
        recording ||
        (firstRelease !== null && start >= firstRelease && start - firstRelease <= MAX_GAP_MS)
      ) {
        lastAction = now;
        reset();
        return true;
      }
      firstRelease = now;
      if (onSingle)
        hint = schedule(() => {
          reset();
          onSingle();
        }, MAX_GAP_MS + 1);
      return false;
    },
    reset,
  };
}

module.exports = { createGlobeDoubleTap };
