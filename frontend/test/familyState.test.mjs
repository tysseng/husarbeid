import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";

globalThis.window = globalThis;
globalThis.document = { visibilityState: "visible" };
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const events = new EventTarget();
globalThis.addEventListener = events.addEventListener.bind(events);
globalThis.removeEventListener = events.removeEventListener.bind(events);

const { createElement } = await import("react");
const { act, create } = await import("react-test-renderer");
const { focusManager, onlineManager, QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { useFamilyState } = await import("../src/useFamilyState.ts");

const initial = {
  children: [], chores: [], completions: [], routines: [], routineChecks: [],
  periodStartedAt: "2026-12-01T00:00:00.000Z", theme: "sage",
};
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

async function setup(t, overrides = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  let value;
  let props = {
    sessionKey: "parent", enabled: true,
    load: t.mock.fn(async () => initial),
    save: t.mock.fn(async () => {}),
    onError: t.mock.fn(),
    ...overrides,
  };
  const client = new QueryClient();
  function Harness() {
    value = useFamilyState(props);
    return null;
  }
  const tree = () => createElement(QueryClientProvider, { client }, createElement(Harness));
  let renderer;
  async function flush() {
    await act(async () => { await setImmediate(); t.mock.timers.tick(0); });
    await act(async () => { await setImmediate(); t.mock.timers.tick(0); });
  }
  await act(async () => { renderer = create(tree()); });
  await flush();
  t.after(async () => {
    await act(async () => { renderer.unmount(); client.clear(); });
    focusManager.setFocused(undefined);
    onlineManager.setOnline(true);
    document.visibilityState = "visible";
    t.mock.timers.reset();
  });
  return {
    get value() { return value; },
    get props() { return props; },
    client,
    flush,
    async tick(ms) {
      await act(async () => { t.mock.timers.tick(ms); });
      await flush();
    },
    async edit(update) {
      await act(async () => { value.updateFamily(update); });
      await flush();
    },
    async rerender(next) {
      props = { ...props, ...next };
      await act(async () => { renderer.update(tree()); });
      await flush();
    },
  };
}

test("refreshes on focus, reconnect and exactly 60 seconds, without saving reads", async (t) => {
  let remote = initial;
  const app = await setup(t, { load: t.mock.fn(async () => remote) });
  assert.deepEqual(app.value.family, initial);
  assert.equal(app.props.load.mock.callCount(), 1);
  await app.tick(59_999);
  assert.equal(app.props.load.mock.callCount(), 1);
  remote = {
    ...initial,
    chores: [{ id: "new-task", price: 25 }],
    completions: [{ id: "approved-task", choreId: "new-task", status: "approved", paid: true }],
  };
  await app.tick(1);
  assert.equal(app.props.load.mock.callCount(), 2);
  assert.deepEqual(app.value.family, remote);

  await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); });
  await app.flush();
  assert.equal(app.props.load.mock.callCount(), 3);
  await act(async () => { onlineManager.setOnline(false); onlineManager.setOnline(true); });
  await app.flush();
  assert.equal(app.props.load.mock.callCount(), 4);

  document.visibilityState = "hidden";
  await act(async () => { focusManager.setFocused(undefined); });
  await app.tick(60_000);
  assert.equal(app.props.load.mock.callCount(), 4);
  assert.equal(app.props.save.mock.callCount(), 0);
});

test("cancels stale reads, debounces edits and refreshes after saving", async (t) => {
  const stale = deferred();
  let signal;
  const app = await setup(t);
  assert.equal(app.value.hasUnsavedChanges, false);
  await app.rerender({
    load: t.mock.fn((nextSignal) => { signal = nextSignal; return stale.promise; }),
  });
  await act(async () => { focusManager.onFocus(); });
  await app.flush();
  const saved = deferred();
  const normalized = { ...initial, theme: "berry", children: [{ id: "child", name: "Updated" }] };
  await app.rerender({ save: t.mock.fn(() => saved.promise) });
  await app.edit((state) => ({ ...state, theme: "ocean" }));
  assert.equal(app.value.hasUnsavedChanges, true);
  assert.equal(signal.aborted, true);
  stale.resolve(initial);
  await app.flush();
  assert.equal(app.value.family.theme, "ocean");
  await app.tick(499);
  assert.equal(app.props.save.mock.callCount(), 0);
  await app.edit((state) => ({ ...state, theme: "berry" }));
  await app.tick(500);
  assert.equal(app.props.save.mock.callCount(), 1);
  assert.equal(app.value.hasUnsavedChanges, true);
  assert.equal(app.props.save.mock.calls[0].arguments[0].theme, "berry");
  await app.rerender({ load: t.mock.fn(async () => normalized) });
  await act(async () => { focusManager.onFocus(); });
  await app.tick(60_000);
  assert.equal(app.props.load.mock.callCount(), 0);
  saved.resolve();
  await app.flush();
  assert.deepEqual(app.value.family, normalized);
  assert.equal(app.value.hasUnsavedChanges, false);
});

test("serializes saves and retains edits made during an in-flight save", async (t) => {
  const first = deferred();
  const save = t.mock.fn(() => first.promise);
  const app = await setup(t, { save });
  await app.edit((state) => ({ ...state, theme: "ocean" }));
  await app.tick(500);
  await app.edit((state) => ({ ...state, theme: "berry" }));
  await app.tick(500);
  assert.equal(save.mock.callCount(), 1);
  first.resolve();
  await app.flush();
  assert.equal(app.value.family.theme, "berry");
  await app.tick(500);
  assert.equal(save.mock.callCount(), 2);
  assert.equal(save.mock.calls[1].arguments[0].theme, "berry");
});

test("reports refresh/save errors and preserves unsaved edits", async (t) => {
  const app = await setup(t);
  await app.rerender({ load: async () => { throw new Error("Refresh failed"); } });
  await act(async () => { focusManager.onFocus(); });
  await app.flush();
  assert.deepEqual(app.value.family, initial);
  assert.match(app.props.onError.mock.calls.at(-1).arguments[0], /Refresh failed/);
  await app.rerender({ save: async () => { throw new Error("Save failed"); } });
  await app.edit((state) => ({ ...state, theme: "ocean" }));
  await app.tick(500);
  assert.equal(app.value.family.theme, "ocean");
  assert.equal(app.props.onError.mock.calls.at(-1).arguments[0], "Save failed");
  assert.equal(app.value.hasUnsavedChanges, true);
});

test("does not leak drafts or save responses into another session", async (t) => {
  const pending = deferred();
  const app = await setup(t, { save: () => pending.promise });
  await app.edit((state) => ({ ...state, theme: "berry" }));
  await app.tick(500);
  await app.rerender({ sessionKey: "child", load: async () => ({ ...initial, theme: "ocean" }) });
  assert.equal(app.value.family.theme, "ocean");
  pending.resolve();
  await app.flush();
  assert.equal(app.value.family.theme, "ocean");
  await app.rerender({ sessionKey: "parent", load: async () => initial });
  assert.equal(app.value.family.theme, "sage");
});

test("supports retrying an initial load and replacing state returned by the server", async (t) => {
  const load = t.mock.fn(async () => { throw new Error("Initial load failed"); });
  const app = await setup(t, { load });
  assert.equal(app.value.family, undefined);
  assert.equal(app.value.error.message, "Initial load failed");
  await app.rerender({ load: async () => initial });
  await act(async () => { await app.value.retry(); });
  await app.flush();
  assert.deepEqual(app.value.family, initial);
  const updated = { ...initial, children: [{ id: "new-child" }] };
  await act(async () => { app.value.replaceFamily(updated); });
  await app.tick(500);
  assert.deepEqual(app.value.family, updated);
  assert.equal(app.props.save.mock.callCount(), 0);
});
