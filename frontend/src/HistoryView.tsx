import { Check, ChevronDown, History } from "lucide-react";
import { formatDateTime, formatMoney } from "./appUtils";
import type { Child, Completion, FamilyState } from "./types";
import { Avatar, Button, Card, EmptyState } from "./ui";

interface HistoryViewProps {
  family: FamilyState;
  onSetCompletionStatus: (id: string, status: "approved" | "rejected") => void;
}

interface Payout {
  key: string;
  child: Child | undefined;
  paidAt?: string;
  completions: Completion[];
}

export function HistoryView({ family, onSetCompletionStatus }: HistoryViewProps) {
  const unpaid = family.completions
    .filter((item) =>
      !item.paid && item.status !== "rejected",
    )
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  const rejected = family.completions
    .filter((item) => item.status === "rejected")
    .sort((a, b) => (b.statusChangedAt ?? b.completedAt).localeCompare(a.statusChangedAt ?? a.completedAt));
  const paid = family.completions
    .filter((item) => item.paid && item.status !== "rejected")
    .reduce<Payout[]>((payouts, completion) => {
      const child = family.children.find((entry) => entry.id === completion.childId);
      const key = `${completion.childId}:${completion.paidAt ?? "legacy"}`;
      const existing = payouts.find((payout) => payout.key === key);
      if (existing) {
        existing.completions.push(completion);
      } else {
        payouts.push({
          key,
          child,
          paidAt: completion.paidAt,
          completions: [completion],
        });
      }
      return payouts;
    }, [])
    .sort((a, b) => (b.paidAt ?? "").localeCompare(a.paidAt ?? ""));

  function amount(completions: Completion[]) {
    return completions.reduce(
      (sum, item) => sum + (family.chores.find((chore) => chore.id === item.choreId)?.price ?? 0),
      0,
    );
  }

  function taskName(item: Completion) {
    return family.chores.find((chore) => chore.id === item.choreId)?.title ?? "Oppgave";
  }

  function childFor(item: Completion) {
    return family.children.find((child) => child.id === item.childId);
  }

  return (
    <>
      <header className="history-heading">
        <div>
          <span className="eyebrow">Foreldre</span>
          <h1>Historikk</h1>
          <p>Utbetalinger, oppgaver som venter på utbetaling og avviste oppgaver.</p>
        </div>
        <History size={25} aria-hidden="true" />
      </header>

      <section className="section-block history-section">
        <div className="section-heading"><h2>Utført – ikke utbetalt</h2><span className="count-badge">{unpaid.length}</span></div>
        {unpaid.length ? (
          <div className="history-list">
            {unpaid.map((item) => {
              const child = childFor(item);
              const chore = family.chores.find((entry) => entry.id === item.choreId);
              return (
                <Card className="history-task" key={item.id}>
                  <Avatar emoji={child?.emoji ?? "🙂"} color={child?.color ?? "#ddd"} small />
                  <div className="history-task-copy">
                    <strong>{taskName(item)}</strong>
                    <small>{child?.name ?? "Barn"} · {item.status === "pending" ? "Venter på godkjenning" : "Ikke utbetalt"} · Utført {formatDateTime(item.completedAt)}{item.status === "approved" && item.statusChangedAt ? ` · Godkjent ${formatDateTime(item.statusChangedAt)}` : ""}</small>
                  </div>
                  <span className="activity-price">{formatMoney(chore?.price ?? 0)}</span>
                </Card>
              );
            })}
          </div>
        ) : (
          <Card><EmptyState icon="🎉" title="Ingen ubetalte oppgaver" detail="Oppgaver som venter på godkjenning eller utbetaling vises her." /></Card>
        )}
      </section>

      <section className="section-block history-section">
        <div className="section-heading"><h2>Tidligere utbetalinger</h2><span className="count-badge">{paid.length}</span></div>
        {paid.length ? (
          <div className="payout-history-list">
            {paid.map((payout) => (
              <details className="card payout-history-card" key={payout.key}>
                <summary>
                  <Avatar emoji={payout.child?.emoji ?? "🙂"} color={payout.child?.color ?? "#ddd"} small />
                  <span className="payout-summary-copy">
                    <strong>{payout.child?.name ?? "Barn"}</strong>
                    <small>{payout.paidAt ? `Utbetalt ${formatDateTime(payout.paidAt)}` : "Tidligere utbetaling · dato ikke registrert"} · {payout.completions.length} {payout.completions.length === 1 ? "oppgave" : "oppgaver"}</small>
                  </span>
                  <strong className="activity-price">{formatMoney(amount(payout.completions))}</strong>
                  <ChevronDown className="payout-chevron" size={18} />
                </summary>
                <div className="payout-task-list">
                  {payout.completions
                    .slice()
                    .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
                    .map((item) => (
                      <div className="payout-task" key={item.id}>
                        <span>{taskName(item)}</span>
                        <small>Utført {formatDateTime(item.completedAt)}</small>
                        <strong>{formatMoney(family.chores.find((chore) => chore.id === item.choreId)?.price ?? 0)}</strong>
                      </div>
                    ))}
                </div>
              </details>
            ))}
          </div>
        ) : (
          <Card><EmptyState icon="🪙" title="Ingen utbetalinger ennå" detail="Tidligere utbetalinger vises her." /></Card>
        )}
      </section>

      <section className="section-block history-section">
        <div className="section-heading"><h2>Avviste oppgaver</h2><span className="count-badge">{rejected.length}</span></div>
        {rejected.length ? (
          <div className="history-list">
            {rejected.map((item) => {
              const child = childFor(item);
              const chore = family.chores.find((entry) => entry.id === item.choreId);
              return (
                <Card className="history-task rejected-history-task" key={item.id}>
                  <Avatar emoji={child?.emoji ?? "🙂"} color={child?.color ?? "#ddd"} small />
                  <div className="history-task-copy">
                    <strong>{taskName(item)} <span className="rejected-by">· {child?.name ?? "Barn"}</span></strong>
                    <small>{item.statusChangedAt ? `Avvist ${formatDateTime(item.statusChangedAt)}` : "Avvist · tidspunkt ikke registrert"} · Utført {formatDateTime(item.completedAt)}</small>
                  </div>
                  <span className="rejected-task-price">− {formatMoney(chore?.price ?? 0)}</span>
                  <Button variant="soft" onClick={() => onSetCompletionStatus(item.id, "approved")} aria-label={`Godkjenn ${taskName(item)} for ${child?.name ?? "barnet"}`}>
                    <Check size={15} /> Godkjenn
                  </Button>
                </Card>
              );
            })}
          </div>
        ) : (
          <Card><EmptyState icon="✅" title="Ingen avviste oppgaver" detail="Avviste oppgaver vises her." /></Card>
        )}
      </section>
    </>
  );
}
