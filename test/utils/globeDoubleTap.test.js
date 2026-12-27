const test = require("node:test");
const assert = require("node:assert/strict");
const { createGlobeDoubleTap } = require("../../src/helpers/globeDoubleTap");

test("two quick Fn releases toggle once", () => {
  const gesture = createGlobeDoubleTap();
  gesture.down(0);
  assert.equal(gesture.up(70), false);
  gesture.down(170);
  assert.equal(gesture.up(250), true);
  gesture.down(325);
  assert.equal(gesture.up(400), false);
});

test("a hold, a late tap, and an interrupted tap do not toggle", () => {
  const gesture = createGlobeDoubleTap();
  gesture.down(0);
  assert.equal(gesture.up(300), false);
  gesture.down(350);
  assert.equal(gesture.up(400), false);
  gesture.down(900);
  assert.equal(gesture.up(960), false);
  gesture.down(1010);
  gesture.reset();
  assert.equal(gesture.up(1060), false);
});

test("hint is deferred and cancelled on a second down, even across the deadline", () => {
  let pending;
  const gesture = createGlobeDoubleTap({
    onSingle: () => assert.fail("double tap flashed a hint"),
    schedule: (fn, ms) => {
      assert.equal(ms, 421);
      pending = fn;
      return 1;
    },
    cancel: () => {
      pending = null;
    },
  });
  gesture.down(10);
  gesture.up(50);
  assert.ok(pending);
  gesture.down(465);
  gesture.down(466);
  assert.equal(pending, null);
  assert.equal(gesture.up(580), true);
  gesture.down(601, true);
  assert.equal(gesture.up(622, true), false);
  gesture.down(740, true);
  assert.equal(gesture.up(810, true), true);
});
test("single hint expires, reset suppresses it and release cannot switch actions", () => {
  let callback;
  let hints = 0;
  const tap = createGlobeDoubleTap({
    onSingle: () => hints++,
    schedule: (fn) => {
      callback = fn;
      return 1;
    },
    cancel: () => {
      callback = null;
    },
  });
  tap.down(0);
  tap.up(35);
  callback();
  assert.equal(hints, 1);
  tap.down(525);
  tap.up(550);
  tap.reset();
  assert.equal(callback, null);
  tap.down(601, true);
  assert.equal(tap.up(665, false), false);
});
