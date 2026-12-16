import type { Chore, Completion } from "./types";

export interface RecurrenceWindow {
  startDate: string;
  dueDate: string;
}

export function sortChoresByPriority(chores: Chore[]): Chore[] {
  function priority(chore: Chore): number {
    if (chore.repeatable) return 3;
    if (chore.repeatEveryWeeks && chore.dueWeekday) return 0;
    if (chore.dueDate) return 1;
    return 2;
  }

  return chores
    .map((chore, index) => ({ chore, index }))
    .sort((a, b) => {
      const priorityDifference = priority(a.chore) - priority(b.chore);
      if (priorityDifference !== 0) return priorityDifference;
      if (priority(a.chore) === 1 && a.chore.dueDate !== b.chore.dueDate) {
        return (a.chore.dueDate ?? "").localeCompare(b.chore.dueDate ?? "");
      }
      return a.index - b.index;
    })
    .map(({ chore }) => chore);
}

function dayNumber(date: string): number | undefined {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  const value = Date.UTC(year, month - 1, day);
  return Number.isNaN(value) ? undefined : Math.floor(value / 86_400_000);
}

function dateString(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

function completionDate(completion: Completion): string {
  const date = new Date(completion.completedAt);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function getRecurrenceWindow(chore: Chore, today: string): RecurrenceWindow | undefined {
  if ((!chore.repeatEveryDays && (!chore.repeatEveryWeeks || !chore.dueWeekday)) || !chore.recurrenceStartDate) return undefined;

  const start = dayNumber(chore.recurrenceStartDate);
  const current = dayNumber(today);
  if (start === undefined || current === undefined || current < start) return undefined;

  if (chore.repeatEveryDays) return { startDate: today, dueDate: today };
  if (!chore.repeatEveryWeeks || !chore.dueWeekday) return undefined;

  const startWeekday = new Date(start * 86_400_000).getUTCDay() || 7;
  const firstDue = start + (chore.dueWeekday - startWeekday + 7) % 7;
  const interval = chore.repeatEveryWeeks * 7;
  const occurrence = Math.max(0, Math.ceil((current - firstDue) / interval));
  const due = firstDue + occurrence * interval;
  const windowStart = occurrence === 0 ? start : firstDue + (occurrence - 1) * interval + 1;

  return { startDate: dateString(windowStart), dueDate: dateString(due) };
}

export function isChoreAvailable(
  chore: Chore,
  childId: string | undefined,
  completions: Completion[],
  today: string,
  periodStartedAt: string,
): boolean {
  if (chore.assignedChildIds?.length && childId && !chore.assignedChildIds.includes(childId)) {
    return false;
  }
  const day = dayNumber(today);
  if (day === undefined || (chore.availableWeekdays && !chore.availableWeekdays.includes(new Date(day * 86_400_000).getUTCDay() || 7))) {
    return false;
  }
  const recurring = Boolean(chore.repeatEveryDays || chore.repeatEveryWeeks);
  const matchingCompletions = completions.filter(
    (completion) =>
      completion.status !== "rejected"
      && completion.childId === childId
      && completion.choreId === chore.id
      && (recurring || completion.completedAt >= periodStartedAt),
  );
  if (recurring) {
    const window = getRecurrenceWindow(chore, today);
    if (!window || (chore.onlyOnDueDay && window.dueDate !== today)) return false;
    const alreadyDone = matchingCompletions.some((completion) => {
      const completedOn = completionDate(completion);
      return completedOn >= window.startDate && completedOn <= window.dueDate;
    });
    return chore.repeatable || !alreadyDone;
  }

  if (chore.dueDate && chore.dueDate < today) return false;
  return chore.repeatable || matchingCompletions.length === 0;
}

export function recurrenceLabel(chore: Chore): string | undefined {
  if (chore.repeatEveryDays) return "Hver dag";
  if (!chore.repeatEveryWeeks) return undefined;
  if (chore.repeatEveryWeeks === 1) return "Hver uke";
  if (chore.repeatEveryWeeks === 2) return "Annenhver uke";
  return `Hver ${chore.repeatEveryWeeks}. uke`;
}

export function formatChoreDate(date: string): string {
  return new Intl.DateTimeFormat("nb-NO", { weekday: "long", day: "numeric", month: "short" })
    .format(new Date(`${date}T12:00:00`));
}
