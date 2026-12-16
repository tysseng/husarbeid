export type ThemeName = "sage" | "ocean" | "berry";

export interface Child {
  id: string;
  name: string;
  color: string;
  emoji: string;
  email?: string;
  authUid?: string;
  role?: "child";
}

export interface Chore {
  id: string;
  title: string;
  description: string;
  price: number;
  repeatable: boolean;
  dueDate?: string;
  repeatEveryDays?: 1;
  repeatEveryWeeks?: number;
  dueWeekday?: number;
  onlyOnDueDay?: boolean;
  recurrenceStartDate?: string;
  availableWeekdays?: number[];
  icon: string;
  aiImageUrl?: string;
  aiImagePrompt?: string;
  requiresPhoto?: boolean;
  assignedChildIds?: string[];
  schedule?: "daily" | "always";
  archived?: boolean;
}

export interface Completion {
  id: string;
  childId: string;
  choreId: string;
  completedAt: string;
  statusChangedAt?: string;
  paid: boolean;
  paidAt?: string;
  status?: "pending" | "approved" | "rejected";
  photoUrl?: string;
}

export interface Routine {
  id: string;
  title: string;
  weekdays: number[];
}

export interface RoutineCheck {
  childId: string;
  routineId: string;
  date: string;
  done: boolean;
}

export interface FamilyState {
  children: Child[];
  chores: Chore[];
  completions: Completion[];
  routines: Routine[];
  routineChecks: RoutineCheck[];
  periodStartedAt: string;
  theme: ThemeName;
}
