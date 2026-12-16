import { useEffect, useRef, useState } from "react";

type RedeemChildLogin = (familyUid: string, childId: string, token: string) => Promise<void>;

export function useChildLogin(redeem: RedeemChildLogin, onError: (message: string) => void) {
  const [status, setStatus] = useState<"idle" | "pending" | "error">("idle");
  const [message, setMessage] = useState("");
  const queue = useRef(Promise.resolve());
  const generation = useRef(0);

  useEffect(() => {
    function handleLink() {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const token = params.get("childLogin");
      const familyUid = params.get("familyUid");
      const childId = params.get("childId");
      if (!token && !familyUid && !childId) return;

      window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`);
      const currentGeneration = ++generation.current;
      setStatus("pending");
      setMessage("");
      queue.current = queue.current.then(async () => {
        try {
          if (!token || !familyUid || !childId) {
            throw new Error("QR-koden er ugyldig. Be forelderen lage en ny.");
          }
          await redeem(familyUid, childId, token);
          if (currentGeneration === generation.current) setStatus("idle");
        } catch (error: unknown) {
          if (currentGeneration !== generation.current) return;
          const errorMessage = error instanceof Error ? error.message : "QR-innlogging feilet.";
          setStatus("error");
          setMessage(errorMessage);
          onError(errorMessage);
        }
      });
    }

    window.addEventListener("hashchange", handleLink);
    handleLink();
    return () => window.removeEventListener("hashchange", handleLink);
  }, [redeem, onError]);

  return { status, message };
}
