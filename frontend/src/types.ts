export type ThemeName = "sage" | "ocean" | "berry";

export interface Child {
  id: string;
  name: string;
  color: string;
  emoji: string;
}

export interface Chore {
  id: string;
  title: string;
  description: string;
  price: number;
  repeatable: boolean;
  dueDate?: string;
  icon: string;
  aiImageUrl?: string;
}

export interface Completion {
  id: string;
  childId: string;
  choreId: string;
  completedAt: string;
  paid: boolean;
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
