import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDateTime } from "./appUtils";
import { loadPayoutNotifications, markPayoutNotificationRead } from "./cloud";
import { Button, Card } from "./ui";

export function PayoutNotifications({ userId, onError }: { userId: string; onError: (message: string) => void }) {
  const client = useQueryClient();
  const queryKey = ["payout-notifications", userId];
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => loadPayoutNotifications(signal),
    refetchInterval: 60_000,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    retry: false,
  });
  const markRead = useMutation({
    mutationFn: markPayoutNotificationRead,
    onSuccess: () => { void client.invalidateQueries({ queryKey }); },
    onError: (error) => onError(`Kunne ikke lukke meldingen: ${error.message}`),
  });

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "payout") void client.invalidateQueries({ queryKey: ["payout-notifications", userId] });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [client, userId]);

  if (query.isError) return <Card role="alert">Kunne ikke hente utbetalingsmeldinger: {query.error.message} <Button variant="soft" onClick={() => void query.refetch()}>Prøv igjen</Button></Card>;
  const notifications = [...(query.data ?? [])].sort((a, b) => a.paidAt.localeCompare(b.paidAt));
  if (!notifications.length) return null;
  return (
    <section className="payout-notifications" aria-label="Utbetalingsmeldinger" aria-live="polite">
      {notifications.map((item) => (
        <Card className="payout-notification" key={item.id}>
          <div>
            <strong>Oppgavene dine er utbetalt! 🎉</strong>
            <p>{item.count} {item.count === 1 ? "oppgave er" : "oppgaver er"} markert som utbetalt {formatDateTime(item.paidAt)}.</p>
          </div>
          <Button variant="soft" disabled={markRead.isPending} onClick={() => markRead.mutate(item.id)}>OK</Button>
        </Card>
      ))}
    </section>
  );
}
