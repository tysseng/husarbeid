import type { FamilyState } from "./types";

const today = new Date();

export const initialState: FamilyState = {
  children: [
    { id: "victoria", name: "Victoria", color: "#e8a180", emoji: "🌼", role: "child" },
    { id: "oscar", name: "Oscar", color: "#82a9a0", emoji: "🦊" },
  ],
  chores: [
    { id: "vacuum", title: "Støvsuge stua", description: "Ta en runde under sofaen også", price: 20, repeatable: false, dueDate: "", icon: "🧹" },
    { id: "trash", title: "Tømme søppel", description: "Kjøkken og bad", price: 10, repeatable: true, icon: "🗑️" },
    { id: "table", title: "Dekke på bordet", description: "Finn fram tallerkener og bestikk", price: 10, repeatable: true, icon: "🍽️" },
    { id: "laundry", title: "Brette klær", description: "Legg klærne i riktig skap", price: 15, repeatable: false, icon: "🧺" },
    { id: "plants", title: "Vanne plantene", description: "Gi plantene en liten skvett vann", price: 10, repeatable: false, repeatEveryWeeks: 1, dueWeekday: 6, onlyOnDueDay: false, recurrenceStartDate: today.toISOString().slice(0, 10), icon: "🪴" },
  ],
  completions: [
    { id: "c1", childId: "victoria", choreId: "trash", completedAt: new Date(today.getTime() - 86400000).toISOString(), paid: false },
    { id: "c2", childId: "victoria", choreId: "table", completedAt: new Date(today.getTime() - 3600000).toISOString(), paid: false },
    { id: "c3", childId: "oscar", choreId: "laundry", completedAt: new Date(today.getTime() - 172800000).toISOString(), paid: true },
  ],
  routines: [
    { id: "coat", title: "Henge opp utedress", weekdays: [1, 2, 3, 4, 5] },
    { id: "bag", title: "Henge opp sekken", weekdays: [1, 2, 3, 4, 5] },
    { id: "lunchbox", title: "Tømme matpakka", weekdays: [1, 2, 3, 4, 5] },
    { id: "dishes", title: "Sette frokostbestikk i maskinen", weekdays: [1, 2, 3, 4, 5] },
  ],
  routineChecks: [
    { childId: "victoria", routineId: "coat", date: today.toISOString().slice(0, 10), done: true },
    { childId: "victoria", routineId: "bag", date: today.toISOString().slice(0, 10), done: true },
    { childId: "oscar", routineId: "coat", date: today.toISOString().slice(0, 10), done: true },
  ],
  periodStartedAt: new Date(today.getFullYear(), today.getMonth(), 1).toISOString(),
  theme: "sage",
};
