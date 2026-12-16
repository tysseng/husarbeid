import assert from "node:assert/strict";
import test from "node:test";
import { newPayouts } from "../lib/payouts.js";

const children = [
  { id: "one", authUid: "user-one" },
  { id: "two", authUid: "user-two" },
  { id: "three" },
];
const completion = (id, childId, paid = false, paidAt) => ({ id, childId, paid, ...(paidAt ? { paidAt } : {}) });
const state = (completions) => ({ children, completions });
const time = "2026-12-16T15:00:00.000Z";

test("groups new payouts per child and timestamp, including children without accounts", () => {
  const before = state([completion("a", "one"), completion("b", "one"), completion("c", "two"), completion("d", "three")]);
  const after = state(before.completions.map((item) => ({ ...item, paid: true, paidAt: time })));
  const payouts = newPayouts(before, after);
  assert.deepEqual(payouts.map(({ childId, childUid, count }) => ({ childId, childUid, count })), [
    { childId: "one", childUid: "user-one", count: 2 },
    { childId: "two", childUid: "user-two", count: 1 },
    { childId: "three", childUid: undefined, count: 1 },
  ]);
  assert.equal(new Set(payouts.map((item) => item.id)).size, 3);
  assert.deepEqual(newPayouts(before, after), payouts);
});

test("ignores existing payments, missing timestamps, new records and changed ownership", () => {
  const before = state([
    completion("already", "one", true, time),
    completion("missing-date", "one"),
    completion("changed-child", "one"),
    completion("unpaid", "one"),
  ]);
  const after = state([
    completion("already", "one", true, time),
    completion("missing-date", "one", true),
    completion("changed-child", "two", true, time),
    completion("unpaid", "one"),
    completion("new", "one", true, time),
  ]);
  assert.deepEqual(newPayouts(before, after), []);
  assert.deepEqual(newPayouts(after, after), []);
});
