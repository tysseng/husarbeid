import assert from "node:assert/strict";
import test from "node:test";
import { getRecurrenceWindow, isChoreAvailable, recurrenceLabel, sortChoresByPriority } from "../src/choreSchedule.ts";

const chore = {
  id: "chore",
  title: "Test",
  description: "",
  price: 10,
  repeatable: false,
  icon: "",
};
const period = "2026-01-01T00:00:00.000Z";
const completion = (date, overrides = {}) => ({
  id: "completion",
  childId: "child",
  choreId: chore.id,
  completedAt: new Date(`${date}T12:00:00`).toISOString(),
  paid: false,
  status: "pending",
  ...overrides,
});
const available = (task, date, completions = [], child = "child") =>
  isChoreAvailable(task, child, completions, date, period);

test("daily chores have a fresh calendar-day window starting on the configured date", () => {
  const daily = { ...chore, repeatEveryDays: 1, recurrenceStartDate: "2026-12-14" };
  assert.equal(recurrenceLabel(daily), "Hver dag");
  assert.equal(getRecurrenceWindow(daily, "2026-12-13"), undefined);
  assert.deepEqual(getRecurrenceWindow(daily, "2026-12-14"), { startDate: "2026-12-14", dueDate: "2026-12-14" });
  assert.equal(available(daily, "2026-12-14", [completion("2026-12-14")]), false);
  assert.equal(available(daily, "2026-12-15", [completion("2026-12-14")]), true);
  assert.equal(available(daily, "2026-12-14", [completion("2026-12-14", { status: "rejected" })]), true);
  assert.equal(available({ ...daily, repeatable: true }, "2026-12-14", [completion("2026-12-14")]), true);
  assert.equal(available(daily, "2026-12-14", [completion("2026-12-14", { childId: "other" })]), true);
});

test("weekday restrictions apply independently of recurrence and use the selected date", () => {
  const daily = { ...chore, repeatEveryDays: 1, recurrenceStartDate: "2026-12-14", availableWeekdays: [1, 3] };
  assert.equal(available(daily, "2026-12-14"), true);
  assert.equal(available(daily, "2026-12-15"), false);
  assert.equal(available(daily, "2026-12-16", [completion("2026-12-14")]), true);
  assert.equal(available({ ...chore, availableWeekdays: [7] }, "2026-12-20"), true);
  assert.equal(available({ ...chore, availableWeekdays: [7] }, "2026-12-21"), false);
  assert.equal(available({ ...chore, availableWeekdays: [] }, "2026-12-20"), false);
  assert.equal(available(chore, "2026-12-20"), true);
});

test("existing weekly recurrence and due-day restrictions remain unchanged", () => {
  const weekly = { ...chore, repeatEveryWeeks: 2, dueWeekday: 3, recurrenceStartDate: "2026-12-14" };
  assert.deepEqual(getRecurrenceWindow(weekly, "2026-12-14"), { startDate: "2026-12-14", dueDate: "2026-12-16" });
  assert.deepEqual(getRecurrenceWindow(weekly, "2026-12-17"), { startDate: "2026-12-17", dueDate: "2026-12-30" });
  assert.equal(available(weekly, "2026-12-16", [completion("2026-12-14")]), false);
  assert.equal(available(weekly, "2026-12-17", [completion("2026-12-14")]), true);
  assert.equal(available({ ...weekly, onlyOnDueDay: true }, "2026-12-15"), false);
  assert.equal(available({ ...weekly, onlyOnDueDay: true }, "2026-12-16"), true);
  assert.equal(available({ ...weekly, onlyOnDueDay: true, availableWeekdays: [1] }, "2026-12-16"), false);
});

test("non-recurring completions and assignments continue to be respected", () => {
  assert.equal(available(chore, "2026-12-14", [completion("2026-12-13")]), false);
  assert.equal(available({ ...chore, assignedChildIds: ["other"] }, "2026-12-14"), false);
  assert.equal(available({ ...chore, dueDate: "2026-12-13" }, "2026-12-14"), false);
});

test("chores are ordered by fixed weekday, deadline, then repeatability", () => {
  const chores = [
    { ...chore, id: "repeatable", repeatable: true, dueDate: "2026-12-15" },
    { ...chore, id: "later-deadline", dueDate: "2026-12-20" },
    { ...chore, id: "no-deadline" },
    { ...chore, id: "fixed-weekday", repeatEveryWeeks: 1, dueWeekday: 3 },
    { ...chore, id: "earlier-deadline", dueDate: "2026-12-16" },
  ];

  assert.deepEqual(
    sortChoresByPriority(chores).map(({ id }) => id),
    ["fixed-weekday", "earlier-deadline", "later-deadline", "no-deadline", "repeatable"],
  );
});
