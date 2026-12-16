import { createHash } from "node:crypto";

interface Payout {
  id: string;
  childUid?: string;
  childId: string;
  paidAt: string;
  count: number;
}

export function newPayouts(current: Record<string, unknown>, incoming: Record<string, unknown>): Payout[] {
  const previous = new Map(
    (current.completions as Array<Record<string, unknown>>).map((item) => [item.id, item]),
  );
  const children = incoming.children as Array<Record<string, unknown>>;
  const payouts = new Map<string, Payout>();
  for (const item of incoming.completions as Array<Record<string, unknown>>) {
    const old = previous.get(item.id);
    if (!old || old.paid === true || item.paid !== true || old.childId !== item.childId
      || typeof item.id !== "string" || typeof item.childId !== "string"
      || typeof item.paidAt !== "string" || !Number.isFinite(Date.parse(item.paidAt))) continue;
    const child = children.find((entry) => entry.id === item.childId);
    if (!child) continue;
    const key = JSON.stringify([item.childId, item.paidAt]);
    const payout = payouts.get(key);
    if (payout) {
      payout.count++;
    } else {
      payouts.set(key, {
        id: createHash("sha256").update(key).digest("hex"),
        childUid: typeof child.authUid === "string" && child.authUid ? child.authUid : undefined,
        childId: item.childId,
        paidAt: item.paidAt,
        count: 1,
      });
    }
  }
  return [...payouts.values()];
}
