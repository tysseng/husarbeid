import type { Routine, RoutineCheck } from "./types";

export function formatMoney(value: number) {
  return new Intl.NumberFormat("nb-NO", {
    style: "currency",
    currency: "NOK",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("nb-NO", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function formatDateWithoutYear(value: string) {
  return new Intl.DateTimeFormat("nb-NO", {
    day: "numeric",
    month: "long",
  }).format(new Date(value));
}

export function formatTime(value: string) {
  return new Intl.DateTimeFormat("nb-NO", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function getPerfectRoutineDays(routines: Routine[], checks: RoutineCheck[], childId: string) {
  const completedByDate = new Map<string, Set<string>>();
  for (const check of checks) {
    if (check.childId !== childId || !check.done) continue;
    const completed = completedByDate.get(check.date) ?? new Set<string>();
    completed.add(check.routineId);
    completedByDate.set(check.date, completed);
  }

  return [...completedByDate.entries()]
    .filter(([date, completed]) => {
      const weekday = dateFromKey(date).getDay() || 7;
      const scheduled = routines.filter((routine) => routine.weekdays.includes(weekday));
      return scheduled.length > 0 && scheduled.every((routine) => completed.has(routine.id));
    })
    .map(([date]) => date)
    .sort();
}

export function dateKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function dateFromKey(key: string) {
  return new Date(`${key}T12:00:00`);
}

export function shiftDate(key: string, days: number) {
  const date = dateFromKey(key);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

export async function resizeImage(file: File, maxSize = 1280): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Bildet kunne ikke behandles.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toBlob
    ? await new Promise<string>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error("Bildet kunne ikke skaleres."));
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Bildet kunne ikke leses."));
        reader.readAsDataURL(blob);
      }, "image/jpeg", 0.82);
    })
    : canvas.toDataURL("image/jpeg", 0.82);
}

export async function enableNotifications() {
  if (!("Notification" in window)) throw new Error("Pushvarsler støttes ikke i denne nettleseren.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Varsler ble ikke tillatt.");
  new Notification("Husvenn", { body: "Pushvarsler er slått på." });
}
