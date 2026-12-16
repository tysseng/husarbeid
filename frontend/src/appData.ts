import type { Chore, FamilyState, ThemeName } from "./types";

export const emptyFamily: FamilyState = {
  children: [],
  chores: [],
  completions: [],
  routines: [],
  routineChecks: [],
  periodStartedAt: new Date().toISOString(),
  theme: "sage",
};

export const themes: { id: ThemeName; name: string; color: string }[] = [
  { id: "sage", name: "Salvie", color: "#527662" },
  { id: "ocean", name: "Hav", color: "#477b91" },
  { id: "berry", name: "Bær", color: "#9b6479" },
];

export const weekdays = [
  { id: 1, short: "Ma", name: "Mandag" },
  { id: 2, short: "Ti", name: "Tirsdag" },
  { id: 3, short: "On", name: "Onsdag" },
  { id: 4, short: "To", name: "Torsdag" },
  { id: 5, short: "Fr", name: "Fredag" },
  { id: 6, short: "Lø", name: "Lørdag" },
  { id: 7, short: "Sø", name: "Søndag" },
];

export type Role = "child" | "parent";
export type View = Role | "admin" | "history";
export type Dialog = "chore" | "routine" | "child" | "edit-child" | "child-login" | "parent-profile" | "theme" | "parent-invite" | "join-family" | "leave-family" | null;
export type ChoreForm = Omit<Chore, "id" | "price"> & { price: number | "" };

export function emptyChoreForm(): ChoreForm {
  return {
    title: "",
    description: "",
    price: 10,
    repeatable: false,
    dueDate: "",
    dueWeekday: weekdayToday(),
    onlyOnDueDay: false,
    icon: "✨",
    requiresPhoto: false,
    assignedChildIds: [],
    schedule: "daily",
  };
}

function weekdayToday() {
  return new Date().getDay() || 7;
}
