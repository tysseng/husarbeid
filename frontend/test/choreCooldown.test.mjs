import assert from "node:assert/strict";
import test from "node:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createElement, StrictMode } = await import("react");
const { act, create } = await import("react-test-renderer");
const { useChoreCooldown } = await import("../src/useChoreCooldown.ts");

async function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let cooldown;
  function Harness() {
    cooldown = useChoreCooldown();
    return null;
  }
  let renderer;
  await act(async () => { renderer = create(createElement(StrictMode, null, createElement(Harness))); });
  t.after(async () => { await act(async () => renderer.unmount()); });
  return { get cooldown() { return cooldown; } };
}

test("locks immediately and re-enables exactly ten seconds after completion", async (t) => {
  const app = await setup(t);
  await act(async () => {
    assert.equal(app.cooldown.acquire("child", "chore"), true);
    assert.equal(app.cooldown.acquire("child", "chore"), false);
    app.cooldown.startCooldown("child", "chore");
  });
  assert.equal(app.cooldown.isLocked("child", "chore"), true);
  await act(async () => { t.mock.timers.tick(9_999); });
  assert.equal(app.cooldown.isLocked("child", "chore"), true);
  await act(async () => { t.mock.timers.tick(1); });
  assert.equal(app.cooldown.isLocked("child", "chore"), false);
  await act(async () => { assert.equal(app.cooldown.acquire("child", "chore"), true); });
});

test("locks are independent and an upload stays locked until finished or released", async (t) => {
  const app = await setup(t);
  await act(async () => {
    assert.equal(app.cooldown.acquire("child", "photo"), true);
    assert.equal(app.cooldown.acquire("child", "other"), true);
    assert.equal(app.cooldown.acquire("another-child", "photo"), true);
    app.cooldown.startCooldown("child", "other");
  });
  await act(async () => { t.mock.timers.tick(10_000); });
  assert.equal(app.cooldown.isLocked("child", "photo"), true);
  assert.equal(app.cooldown.isLocked("child", "other"), false);
  assert.equal(app.cooldown.isLocked("another-child", "photo"), true);
  await act(async () => {
    app.cooldown.release("another-child", "photo");
    app.cooldown.startCooldown("child", "photo");
  });
  assert.equal(app.cooldown.isLocked("another-child", "photo"), false);
  await act(async () => { t.mock.timers.tick(9_999); });
  assert.equal(app.cooldown.isLocked("child", "photo"), true);
  await act(async () => { t.mock.timers.tick(1); });
  assert.equal(app.cooldown.isLocked("child", "photo"), false);
});
