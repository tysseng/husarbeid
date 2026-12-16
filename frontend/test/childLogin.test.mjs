import assert from "node:assert/strict";
import test from "node:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createElement, StrictMode } = await import("react");
const { act, create } = await import("react-test-renderer");
const { useChildLogin } = await import("../src/useChildLogin.ts");

async function setup(t, initialUrl = "https://example.test/?view=child", redeem = t.mock.fn(async () => {})) {
  const events = new EventTarget();
  const location = new URL(initialUrl);
  const history = {
    state: { existing: true },
    replaceState(state, _title, url) {
      this.state = state;
      location.href = new URL(url, location).href;
    },
  };
  globalThis.window = {
    location, history,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  };
  const onError = t.mock.fn();
  let value;
  function Harness() {
    value = useChildLogin(redeem, onError);
    return null;
  }
  let renderer;
  await act(async () => { renderer = create(createElement(StrictMode, null, createElement(Harness))); });
  t.after(async () => { await act(async () => renderer.unmount()); });
  return {
    redeem, onError, location, history,
    get value() { return value; },
    async navigate(hash) {
      await act(async () => {
        location.hash = hash;
        events.dispatchEvent(new Event("hashchange"));
      });
    },
  };
}

test("redeems an initial link once and removes the secret without changing history state", async (t) => {
  const app = await setup(t, "https://example.test/?view=child#childLogin=one&familyUid=family&childId=child");
  assert.equal(app.redeem.mock.callCount(), 1);
  assert.deepEqual(app.redeem.mock.calls[0].arguments, ["family", "child", "one"]);
  assert.equal(app.location.href, "https://example.test/?view=child");
  assert.deepEqual(app.history.state, { existing: true });
  assert.equal(app.value.status, "idle");
});

test("redeems subsequent links without reloading and reports invalid or failed links", async (t) => {
  const redeem = t.mock.fn(async (_family, _child, token) => {
    if (token === "bad") throw new Error("Innlogging feilet");
  });
  const app = await setup(t, undefined, redeem);
  await app.navigate("#unrelated=hash");
  assert.equal(app.location.hash, "#unrelated=hash");
  await app.navigate("#childLogin=first&familyUid=family&childId=child");
  await app.navigate("#childLogin=bad&familyUid=family&childId=child");
  assert.equal(app.value.status, "error");
  assert.equal(app.value.message, "Innlogging feilet");
  assert.equal(app.onError.mock.calls[0].arguments[0], "Innlogging feilet");
  await app.navigate("#childLogin=incomplete");
  assert.equal(app.value.message, "QR-koden er ugyldig. Be forelderen lage en ny.");
  await app.navigate("#childLogin=second&familyUid=family&childId=child");
  assert.equal(app.value.status, "idle");
  assert.equal(app.value.message, "");
  assert.deepEqual(app.redeem.mock.calls.map((call) => call.arguments[2]), ["first", "bad", "second"]);
});

test("serializes overlapping links so the latest sign-in wins", async (t) => {
  let finishFirst;
  const first = new Promise((resolve) => { finishFirst = resolve; });
  const redeem = t.mock.fn(async (_family, _child, token) => {
    if (token === "first") await first;
  });
  const app = await setup(t, undefined, redeem);
  await app.navigate("#childLogin=first&familyUid=family&childId=child");
  await app.navigate("#childLogin=second&familyUid=family&childId=child");
  assert.equal(app.value.status, "pending");
  assert.equal(redeem.mock.callCount(), 1);
  await act(async () => { finishFirst(); await first; });
  assert.deepEqual(redeem.mock.calls.map((call) => call.arguments[2]), ["first", "second"]);
  assert.equal(app.value.status, "idle");
});
