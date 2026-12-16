import assert from "node:assert/strict";
import test from "node:test";
import { getPerfectRoutineDays } from "../src/appUtils.ts";

test("counts a star for each date when every scheduled basis task is done", () => {
  const routines = [
    { id: "morning", title: "Morgen", weekdays: [1, 2] },
    { id: "evening", title: "Kveld", weekdays: [1] },
  ];
  const checks = [
    { childId: "child", routineId: "morning", date: "2026-12-14", done: true },
    { childId: "child", routineId: "evening", date: "2026-12-14", done: true },
    { childId: "child", routineId: "morning", date: "2026-12-15", done: true },
    { childId: "other", routineId: "evening", date: "2026-12-14", done: true },
  ];

  assert.deepEqual(getPerfectRoutineDays(routines, checks, "child"), ["2026-12-14", "2026-12-15"]);
});

test("does not award a star for incomplete tasks or days without scheduled routines", () => {
  const routines = [
    { id: "morning", title: "Morgen", weekdays: [1] },
    { id: "evening", title: "Kveld", weekdays: [1] },
  ];
  const checks = [
    { childId: "child", routineId: "morning", date: "2026-12-14", done: true },
    { childId: "child", routineId: "evening", date: "2026-12-15", done: true },
  ];

  assert.deepEqual(getPerfectRoutineDays(routines, checks, "child"), []);
});
