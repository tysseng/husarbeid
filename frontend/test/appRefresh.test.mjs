import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { APP_REFRESH_AFTER_MS, installAppRefresh } from "../src/appRefresh.ts";

globalThis.window = {};
globalThis.document = {};
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });

function setup(t, { visible = true } = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const windowEvents = new EventTarget();
  const documentEvents = new EventTarget();
  const reload = t.mock.fn();
  globalThis.window = {
    addEventListener: windowEvents.addEventListener.bind(windowEvents),
    removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    location: { reload },
  };
  globalThis.document = {
    visibilityState: visible ? "visible" : "hidden",
    addEventListener: documentEvents.addEventListener.bind(documentEvents),
    removeEventListener: documentEvents.removeEventListener.bind(documentEvents),
  };
  navigator.onLine = true;
  let saved = true;
  const dispose = installAppRefresh(() => saved);
  t.after(dispose);
  return {
    reload,
    dispose,
    set saved(value) { saved = value; },
    tick: (ms) => t.mock.timers.tick(ms),
    visibility(state) {
      document.visibilityState = state;
      documentEvents.dispatchEvent(new Event("visibilitychange"));
    },
    event(type, persisted = false) {
      const event = new Event(type);
      Object.defineProperty(event, "persisted", { value: persisted });
      windowEvents.dispatchEvent(event);
    },
  };
}

test("a fresh launch does not trigger a redundant reload or a reload loop", (t) => {
  const app = setup(t);
  app.event("pageshow");
  app.event("focus");
  app.tick(APP_REFRESH_AFTER_MS * 2);
  app.event("focus");
  assert.equal(app.reload.mock.callCount(), 0);
});

test("reloads the entire app at exactly 15 minutes away, only once", (t) => {
  const app = setup(t);
  assert.equal(APP_REFRESH_AFTER_MS, 15 * 60 * 1000);
  app.visibility("hidden");
  app.tick(APP_REFRESH_AFTER_MS - 1);
  app.visibility("visible");
  assert.equal(app.reload.mock.callCount(), 0);
  app.visibility("hidden");
  app.tick(APP_REFRESH_AFTER_MS);
  assert.equal(app.reload.mock.callCount(), 0);
  app.visibility("visible");
  app.event("focus");
  app.event("pageshow");
  assert.equal(app.reload.mock.callCount(), 1);
});

test("handles a page initially opened in the background", (t) => {
  const app = setup(t, { visible: false });
  app.tick(APP_REFRESH_AFTER_MS);
  app.visibility("visible");
  assert.equal(app.reload.mock.callCount(), 1);
});

test("pagehide tracks time away even without a visibility event", (t) => {
  const app = setup(t);
  app.event("pagehide");
  app.tick(APP_REFRESH_AFTER_MS);
  app.event("focus");
  assert.equal(app.reload.mock.callCount(), 1);
});

test("duplicate background events do not reset time away", (t) => {
  const app = setup(t);
  app.visibility("hidden");
  app.tick(APP_REFRESH_AFTER_MS - 1);
  app.event("pagehide");
  app.visibility("hidden");
  app.tick(1);
  app.visibility("visible");
  assert.equal(app.reload.mock.callCount(), 1);
});

test("a back-forward cache restoration reloads even after a short absence", (t) => {
  const app = setup(t);
  app.event("pageshow", true);
  assert.equal(app.reload.mock.callCount(), 1);
});

test("stays usable offline and reloads when connectivity returns", (t) => {
  const app = setup(t);
  navigator.onLine = false;
  app.visibility("hidden");
  app.tick(APP_REFRESH_AFTER_MS);
  app.visibility("visible");
  assert.equal(app.reload.mock.callCount(), 0);
  navigator.onLine = true;
  app.event("online");
  assert.equal(app.reload.mock.callCount(), 1);
});

test("waits for pending and failed saves instead of discarding changes", (t) => {
  const app = setup(t);
  app.saved = false;
  app.visibility("hidden");
  app.tick(APP_REFRESH_AFTER_MS);
  app.visibility("visible");
  app.tick(5000);
  assert.equal(app.reload.mock.callCount(), 0);
  app.saved = true;
  app.tick(1000);
  assert.equal(app.reload.mock.callCount(), 1);
});

test("never reloads in the background when a deferred save completes", (t) => {
  const app = setup(t);
  app.saved = false;
  app.event("pageshow", true);
  app.visibility("hidden");
  app.saved = true;
  app.tick(1000);
  app.event("online");
  app.event("focus");
  assert.equal(app.reload.mock.callCount(), 0);
  app.visibility("visible");
  assert.equal(app.reload.mock.callCount(), 1);
});

test("cleanup removes listeners and cancels pending reload retries", (t) => {
  const app = setup(t);
  app.saved = false;
  app.event("pageshow", true);
  app.dispose();
  app.saved = true;
  app.tick(1000);
  app.visibility("hidden");
  app.tick(APP_REFRESH_AFTER_MS);
  app.visibility("visible");
  app.event("focus");
  app.event("online");
  app.event("pageshow", true);
  assert.equal(app.reload.mock.callCount(), 0);
});

test("hosting caches only the startup logo, not the app shell or application files", async () => {
  const { hosting } = JSON.parse(await readFile(new URL("../../firebase.json", import.meta.url), "utf8"));
  assert.deepEqual(hosting.headers, [
    { source: "**", headers: [{ key: "Cache-Control", value: "no-store" }] },
    { source: "/piggybank2.png", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
  ]);
});

test("preloads the same logo used on the login screen and in the header", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
  await readFile(new URL("../public/piggybank2.png", import.meta.url));
  assert.match(html, /<link rel="preload" href="\.\/piggybank2\.png" as="image" \/>/);
  assert.match(app, /className="login-logo" src="\.\/piggybank2\.png"/);
  assert.match(app, /className="brand-mark" src="\.\/piggybank2\.png"/);
});
