import { useEffect, useRef, useState } from "react";

const COOLDOWN_MS = 10_000;

export function useChoreCooldown() {
  const locks = useRef(new Map<string, ReturnType<typeof setTimeout> | null>());
  const [lockedKeys, setLockedKeys] = useState<Set<string>>(() => new Set());

  useEffect(() => () => {
    for (const timer of locks.current.values()) {
      if (timer !== null) clearTimeout(timer);
    }
    locks.current.clear();
  }, []);

  function key(childId: string, choreId: string) {
    return JSON.stringify([childId, choreId]);
  }

  function acquire(childId: string, choreId: string) {
    const id = key(childId, choreId);
    if (locks.current.has(id)) return false;
    locks.current.set(id, null);
    setLockedKeys(new Set(locks.current.keys()));
    return true;
  }

  function release(childId: string, choreId: string) {
    const id = key(childId, choreId);
    if (!locks.current.has(id)) return;
    const timer = locks.current.get(id);
    if (timer !== null && timer !== undefined) clearTimeout(timer);
    locks.current.delete(id);
    setLockedKeys(new Set(locks.current.keys()));
  }

  function startCooldown(childId: string, choreId: string) {
    const id = key(childId, choreId);
    if (!locks.current.has(id) || locks.current.get(id) !== null) return;
    locks.current.set(id, setTimeout(() => release(childId, choreId), COOLDOWN_MS));
  }

  function isLocked(childId: string, choreId: string) {
    return lockedKeys.has(key(childId, choreId));
  }

  return { acquire, release, startCooldown, isLocked };
}
