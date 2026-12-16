export function formatMoney(value: number) {
  return new Intl.NumberFormat("nb-NO", {
    style: "currency",
    currency: "NOK",
    maximumFractionDigits: 0,
  }).format(value);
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
