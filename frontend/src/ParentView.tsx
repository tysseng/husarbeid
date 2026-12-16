import {
  ArrowUpRight,
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  Check,
  CircleDollarSign,
  Palette,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import { dateKey, formatDateTime, formatMoney, getPerfectRoutineDays } from "./appUtils";
import { weekdays } from "./appData";
import { recurrenceLabel } from "./choreSchedule";
import type { Chore, FamilyState, Routine } from "./types";
import { Avatar, Button, Card, EmptyState } from "./ui";
import { CompletionImage } from "./CompletionImage";

interface ParentViewProps {
  family: FamilyState;
  parentName: string;
  selectedChild: FamilyState["children"][number] | undefined;
  todayRoutines: Routine[];
  periodCompletions: FamilyState["completions"];
  onSelectChild: (id: string) => void;
  onAddChore: () => void;
  onEditChore: (chore: Chore) => void;
  onDeleteChore: (id: string) => void;
  onAddRoutine: () => void;
  onEditRoutine: (routine: Routine) => void;
  onMoveRoutine: (routineId: string, direction: -1 | 1) => void;
  onOpenAdmin: () => void;
  onRemoveRoutine: (id: string, day: number | "all") => void;
  onMarkPaid: (child: FamilyState["children"][number] | undefined) => void;
  onRestartPeriod: () => void;
  onChangeTheme: () => void;
  onSetCompletionStatus: (id: string, status: "approved" | "rejected") => void;
  onOpenHistory: () => void;
}

export function ParentView({
  family,
  parentName,
  selectedChild,
  todayRoutines,
  periodCompletions,
  onSelectChild,
  onAddChore,
  onEditChore,
  onDeleteChore,
  onAddRoutine,
  onEditRoutine,
  onMoveRoutine,
  onOpenAdmin,
  onRemoveRoutine,
  onMarkPaid,
  onRestartPeriod,
  onChangeTheme,
  onSetCompletionStatus,
  onOpenHistory,
}: ParentViewProps) {
  const activeChores = family.chores.filter((chore) => !chore.archived);
  const childItems = family.children.map((child) => {
    const todayRoutinesForChild = family.routineChecks.filter(
      (check) => check.childId === child.id && check.date === dateKey() && check.done,
    );
    const done = todayRoutines.filter((routine) => todayRoutinesForChild.some((check) => check.routineId === routine.id)).length;
    const pending = family.completions
      .filter((item) =>
        item.childId === child.id
        && !item.paid
        && item.status !== "pending"
        && item.status !== "rejected",
      )
      .reduce((sum, item) => sum + (family.chores.find((chore) => chore.id === item.choreId)?.price ?? 0), 0);
    return { child, done, routinesCount: todayRoutines.length, pending };
  });
  const recent = periodCompletions
    .slice()
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
    .slice(0, 8);

  return (
    <>
      <div className="parent-heading">
        <div><h1>Hei, {parentName || "forelder"} <span>👋</span></h1><p>Små oppgaver, store mestringsøyeblikk.</p></div>
      </div>

      {!family.children.length ? (
        <Card className="parent-empty"><EmptyState icon="👨‍👩‍👧‍👦" title="Start med å legge til barna" detail="Deretter kan du lage oppgaver og følge med på dagens rutiner." /><Button variant="soft" onClick={onOpenAdmin}><Users size={16} /> Gå til brukere</Button></Card>
      ) : (
        <>
          <section className="section-block parent-section">
            <div className="section-heading"><h2>Til godkjenning</h2><span className="count-badge">{family.completions.filter((item) => item.status === "pending").length}</span></div>
            <div className="approval-list">
              {family.completions.filter((item) => item.status === "pending").map((item) => {
                const child = family.children.find((entry) => entry.id === item.childId);
                const chore = family.chores.find((entry) => entry.id === item.choreId);
                return (
                  <Card className="approval-card" key={item.id}>
                    {item.photoUrl && <CompletionImage src={item.photoUrl} alt={`Bilde levert for ${chore?.title ?? "oppgaven"}`} />}
                    <div className="approval-copy"><strong>{chore?.title ?? "Oppgave"}</strong><small>{child?.name ?? "Barn"} · Utført {formatDateTime(item.completedAt)} · {formatMoney(chore?.price ?? 0)}</small></div>
                    <div className="approval-actions">
                      <Button variant="danger" onClick={() => onSetCompletionStatus(item.id, "rejected")}>Avvis</Button>
                      <Button onClick={() => onSetCompletionStatus(item.id, "approved")}><Check size={16} /> Godkjenn</Button>
                    </div>
                  </Card>
                );
              })}
              {!family.completions.some((item) => item.status === "pending") && <Card><EmptyState icon="✅" title="Ingen oppgaver venter" detail="Alt som er registrert er behandlet." /></Card>}
            </div>
          </section>
          <section className="section-block parent-section">
            <div className="section-heading"><h2>Barna dine</h2><span className="section-caption"><span className="green-dot" /> Alle oppgaver gjort = grønt</span></div>
            <div className="children-grid">
              {childItems.map(({ child, done, routinesCount, pending }) => {
                const allDone = routinesCount > 0 && done === routinesCount;
                const stars = getPerfectRoutineDays(family.routines, family.routineChecks, child.id).length;
                return (
                  <Card className={`child-status-card ${allDone ? "all-done" : ""}`} key={child.id} onClick={() => onSelectChild(child.id)}>
                    <div className="child-status-top"><Avatar emoji={child.emoji} color={child.color} /><span className={`status-mark ${allDone ? "is-done" : ""}`}>{allDone ? <Check size={15} /> : <span>{routinesCount - done}</span>}</span></div>
                    <h3>{child.name}</h3>
                    <p className="status-description">{routinesCount === 0 ? "Ingen basisoppgaver i dag" : allDone ? "Alle basisoppgaver gjort!" : `${done} av ${routinesCount} basisoppgaver`}</p>
                    <div className="status-bottom"><span><Wallet size={14} /> {formatMoney(pending)}</span><span className="status-stars"><Sparkles size={13} /> {stars}</span><button onClick={(event) => { event.stopPropagation(); onSelectChild(child.id); }}>Se oversikt <ArrowUpRight size={14} /></button></div>
                  </Card>
                );
              })}
            </div>
          </section>

          <div className="parent-columns">
            <Card className="parent-panel">
              <div className="panel-heading"><h2>Til utbetaling</h2><CircleDollarSign size={20} /></div>
              <label className="select-label">Velg barn<select value={selectedChild?.id ?? ""} onChange={(event) => onSelectChild(event.target.value)}>{family.children.map((child) => <option key={child.id} value={child.id}>{child.name}</option>)}</select></label>
              <div className="payout-amount"><span>{selectedChild?.name ?? "Barnet"} har til gode</span><strong>{formatMoney(childItems.find((item) => item.child.id === selectedChild?.id)?.pending ?? 0)}</strong></div>
              <Button variant="soft" className="full-button" onClick={() => onMarkPaid(selectedChild)} disabled={!childItems.some((item) => item.child.id === selectedChild?.id && item.pending > 0)}><BadgeCheck size={17} /> Marker som utbetalt</Button>
              <button className="text-button" onClick={onRestartPeriod}>Start en ny opptjeningsperiode <ArrowUpRight size={14} /></button>
            </Card>

            <Card className="parent-panel">
              <div className="panel-heading">
                <h2>Sist utførte oppgaver</h2>
                <div className="activity-heading-actions">
                  <Button variant="soft" onClick={onOpenHistory}>Se alle</Button>
                  <Sparkles size={20} />
                </div>
              </div>
              {recent.length ? (
                <div className="activity-list">
                  {recent.map((item) => {
                    const child = family.children.find((entry) => entry.id === item.childId);
                    const chore = family.chores.find((entry) => entry.id === item.choreId);
                    return <div className="activity-item" key={item.id}>
                      <Avatar emoji={child?.emoji ?? "🙂"} color={child?.color ?? "#ddd"} small />
                      <div><strong>{child?.name ?? "Barn"} <span>gjorde</span> {chore?.title ?? "en oppgave"}</strong><small>{formatDateTime(item.completedAt)}</small></div>
                      <span className="activity-price">{formatMoney(chore?.price ?? 0)}</span>
                    </div>;
                  })}
                </div>
              ) : <EmptyState icon="🫧" title="Stille og rolig" detail="Gjorte oppgaver dukker opp her." />}
            </Card>
          </div>

          <section className="section-block parent-section">
            <div className="section-heading"><h2>Basisoppgaver</h2><Button variant="soft" onClick={onAddRoutine}><Plus size={16} /> Ny basisoppgave</Button></div>
            {family.routines.length ? (
              <Card className="basis-manage">
                {family.routines.map((routine, index) => (
                  <div className="basis-manage-row" key={routine.id}>
                    <span className="routine-emoji">🌱</span><strong>{routine.title}</strong>
                    <span className="basis-days">{routine.weekdays.map((day) => weekdays.find((item) => item.id === day)?.short).join(" · ")}</span>
                    <div className="basis-controls">
                      <button className="icon-button" aria-label={`Flytt ${routine.title} opp`} disabled={index === 0} onClick={() => onMoveRoutine(routine.id, -1)}><ArrowUp size={16} /></button>
                      <button className="icon-button" aria-label={`Flytt ${routine.title} ned`} disabled={index === family.routines.length - 1} onClick={() => onMoveRoutine(routine.id, 1)}><ArrowDown size={16} /></button>
                      <button className="icon-button" aria-label={`Rediger ${routine.title}`} onClick={() => onEditRoutine(routine)}><Pencil size={16} /></button>
                      <button className="icon-button danger-icon" aria-label={`Fjern ${routine.title} helt`} onClick={() => onRemoveRoutine(routine.id, "all")}><Trash2 size={17} /></button>
                    </div>
                  </div>
                ))}
              </Card>
            ) : <Card><EmptyState icon="🌤️" title="Ingen basisoppgaver i dag" detail="Legg til en oppgave, eller nyt en rolig dag." /></Card>}
          </section>

          <section className="section-block parent-section">
            <div className="section-heading"><h2>Oppgaveliste</h2><span className="count-badge">{activeChores.length}</span><Button variant="soft" onClick={onAddChore}><Plus size={16} /> Ny oppgave</Button></div>
            <div className="manage-chore-list">
              {activeChores.map((chore) => (
                <Card className="manage-chore" key={chore.id}>
                  {chore.aiImageUrl
                    ? <img className="manage-chore-image" src={chore.aiImageUrl} alt="" />
                    : <span className="manage-chore-icon">{chore.icon}</span>}
                  <div><strong>{chore.title}</strong><small>{recurrenceLabel(chore) ?? (chore.repeatable ? "Kan gjentas" : "Én gang per periode")}{chore.repeatEveryWeeks && chore.dueWeekday ? ` · Frist ${weekdays.find((day) => day.id === chore.dueWeekday)?.name.toLowerCase()}` : chore.dueDate ? ` · Frist ${chore.dueDate}` : ""}{chore.onlyOnDueDay ? " · Kun fristdagen" : ""}{chore.availableWeekdays && chore.availableWeekdays.length < weekdays.length ? ` · ${weekdays.filter((day) => chore.availableWeekdays?.includes(day.id)).map((day) => day.short).join(" · ")}` : ""}</small></div>
                  <span className="price-tag">{formatMoney(chore.price)}</span>
                  <button className="icon-button" aria-label={`Rediger ${chore.title}`} onClick={() => onEditChore(chore)}><Pencil size={16} /></button>
                  <button className="icon-button danger-icon" aria-label={`Slett ${chore.title}`} onClick={() => onDeleteChore(chore.id)}><Trash2 size={17} /></button>
                </Card>
              ))}
              {!activeChores.length && <Card><EmptyState icon="✨" title="Ingen oppgaver ennå" detail="Legg til den første oppgaven for familien." /></Card>}
            </div>
          </section>
        </>
      )}
      <footer className="parent-footer"><button onClick={onChangeTheme}><Palette size={15} /> Velg fargetema</button><span>Husvenn · En god vane om gangen</span></footer>
    </>
  );
}
