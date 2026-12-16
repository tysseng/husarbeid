import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowDownLeft,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Coins,
  Sparkles,
  Star,
  Trophy,
} from "lucide-react";
import { cloudEnabled, uploadCompletionImage } from "./cloud";
import { dateFromKey, dateKey, formatMoney, getPerfectRoutineDays, resizeImage, shiftDate } from "./appUtils";
import { getRecurrenceWindow, isChoreAvailable, recurrenceLabel, formatChoreDate, sortChoresByPriority } from "./choreSchedule";
import type { Chore, FamilyState, Routine } from "./types";
import type { useChoreCooldown } from "./useChoreCooldown";
import { Avatar, Button, Card, EmptyState } from "./ui";

interface ChildViewProps {
  family: FamilyState;
  child: FamilyState["children"][number] | undefined;
  isChildAccount: boolean;
  earned: number;
  unpaid: number;
  todayRoutines: Routine[];
  doneRoutineIds: Set<string>;
  completions: FamilyState["completions"];
  selectedDate: string;
  onSelectedDateChange: (date: string) => void;
  onSelectChild: (id: string) => void;
  onComplete: (chore: Chore, photoUrl?: string, completionId?: string) => void;
  choreCooldown: ReturnType<typeof useChoreCooldown>;
  onToggleRoutine: (routine: Routine) => void;
  onError: (message: string) => void;
}

export function ChildView({
  family,
  child,
  isChildAccount,
  earned,
  unpaid,
  todayRoutines,
  doneRoutineIds,
  completions,
  selectedDate,
  onSelectedDateChange,
  onSelectChild,
  onComplete,
  choreCooldown,
  onToggleRoutine,
  onError,
}: ChildViewProps) {
  const [confettiBurst, setConfettiBurst] = useState(0);
  const [confettiOrigin, setConfettiOrigin] = useState({ x: 0, y: 0 });
  const confettiTimer = useRef<number | undefined>(undefined);
  const completedCompletions = completions.filter(
    (item) =>
      item.childId === child?.id
      && item.status !== "rejected"
      && dateKey(new Date(item.completedAt)) === selectedDate,
  );
  const completedRoutineCount = todayRoutines.filter((routine) => doneRoutineIds.has(routine.id)).length;
  const completedTasks = [
      ...completedCompletions.map((item) => family.chores.find((chore) => chore.id === item.choreId)?.title ?? "Oppgave"),
      ...(completedRoutineCount ? [`Basisoppgaver (${completedRoutineCount})`] : []),
  ];
  const completedCount = completedTasks.length;
  const collectedStars = child ? getPerfectRoutineDays(family.routines, family.routineChecks, child.id).length : 0;
  const allRoutinesDone = todayRoutines.length > 0 && completedRoutineCount === todayRoutines.length;
  const progressPraise = completedCount >= 8
    ? { title: "Helt fantastisk!", detail: "For en imponerende innsats – du er en skikkelig superstjerne!" }
    : completedCount >= 5
      ? { title: "Utrolig!", detail: "Så mange oppgaver! Du har virkelig stått på i dag." }
      : completedCount >= 3
        ? { title: "For en innsats!", detail: "Du er godt i gang – dette er skikkelig bra jobbet." }
        : completedCount > 0
          ? { title: "Godt jobbet!", detail: "Hver oppgave teller. Du kan være stolt av deg selv." }
          : { title: "Klar for å sette i gang?", detail: "Hver lille innsats teller – du klarer dette!" };
  const selectedDay = dateFromKey(selectedDate);
  const weekdayName = new Intl.DateTimeFormat("nb-NO", { weekday: "long" }).format(selectedDay);
  const dateName = new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "long" }).format(selectedDay);
  const isToday = selectedDate === dateKey();
  const isFutureDate = selectedDate > dateKey();
  const sectionTitle = isToday ? "Dagens oppgaver" : `Oppgaver for ${weekdayName.toLowerCase()}`;
  const availableChores = sortChoresByPriority(family.chores.filter((chore) =>
    !chore.archived
    && isChoreAvailable(chore, child?.id, family.completions, selectedDate, family.periodStartedAt),
  ));

  useEffect(() => () => window.clearTimeout(confettiTimer.current), []);

  function celebrate(target: HTMLElement) {
    const bounds = target.getBoundingClientRect();
    setConfettiOrigin({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
    setConfettiBurst((burst) => burst + 1);
    window.clearTimeout(confettiTimer.current);
    confettiTimer.current = window.setTimeout(() => setConfettiBurst(0), 1900);
  }

  function toggleRoutine(routine: Routine, target: HTMLElement) {
    const completedCount = todayRoutines.filter((item) => doneRoutineIds.has(item.id)).length;
    if (
      todayRoutines.length > 0
      && !doneRoutineIds.has(routine.id)
      && completedCount === todayRoutines.length - 1
    ) {
      celebrate(target);
    }
    onToggleRoutine(routine);
  }

  if (!child) return <div className="empty-page"><EmptyState icon="👋" title="Velkommen til Husvenn!" detail="En forelder kan legge til barna i Foreldre-fanen." /></div>;

  return (
    <>
      {confettiBurst > 0 && <ConfettiBurst key={confettiBurst} x={confettiOrigin.x} y={confettiOrigin.y} />}
      <div className="child-greeting">
        <div className="child-select-wrap">
          <Avatar emoji={child.emoji} color={child.color} />
          <div className="child-select-block">
            <span className="eyebrow">Hei,</span>
            {isChildAccount ? (
              <strong className="child-account-name">{child.name}</strong>
            ) : (
              <label className="child-select">
                <select value={child.id} onChange={(event) => onSelectChild(event.target.value)} aria-label="Velg barn">
                  {family.children.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                </select>
                <ChevronDown size={17} />
              </label>
            )}
          </div>
        </div>
        <div className="day-navigation" aria-label="Naviger mellom dager">
          <button className="day-nav-button" type="button" onClick={() => onSelectedDateChange(shiftDate(selectedDate, -1))} aria-label="Forrige dag">
            <ChevronLeft size={18} />
            <span>Forrige dag</span>
          </button>
          <button className={`selected-day ${isToday ? "is-today" : ""}`} type="button" onClick={() => isToday ? undefined : onSelectedDateChange(dateKey())} aria-label={isToday ? "I dag" : "Gå til i dag"}>
            {isToday && <span className="today-label">I dag</span>}
            <strong>{weekdayName}</strong>
            <small>{dateName}</small>
          </button>
          <button className="day-nav-button" type="button" onClick={() => onSelectedDateChange(shiftDate(selectedDate, 1))} aria-label="Neste dag">
            <span>Neste dag</span>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <div className="child-layout">
        <div className="child-main-column">
          <Card className="money-card">
            <div className="money-orbit"><Coins size={27} /></div>
            <div className="money-copy">
              <span className="eyebrow">Du har tjent</span>
              <strong>{formatMoney(earned)}</strong>
              <span className="money-pending"><span className="pending-dot" /> {formatMoney(unpaid)} venter på utbetaling</span>
            </div>
            <Sparkles className="money-sparkle" size={22} />
          </Card>

          <section className="section-block">
            <div className="section-heading">
              <div><span className="eyebrow">En god start og slutt på dagen</span><h1>Ting du må huske</h1></div>
              <span className="count-badge">{completedRoutineCount}/{todayRoutines.length}</span>
            </div>
            <div className="routine-progress">
              <div className="progress-track"><span style={{ width: `${todayRoutines.length ? completedRoutineCount / todayRoutines.length * 100 : 0}%` }} /></div>
              <span>{allRoutinesDone ? "Alle basisoppgaver er gjort! ✨" : `${todayRoutines.length - completedRoutineCount} småting igjen`}</span>
            </div>
            <div className="routine-list">
              {todayRoutines.length ? todayRoutines.map((routine, index) => (
                <button className={`routine-card ${doneRoutineIds.has(routine.id) ? "done" : ""}`} key={routine.id} disabled={isFutureDate} onClick={(event) => toggleRoutine(routine, event.currentTarget)}>
                  <span className={`routine-check ${doneRoutineIds.has(routine.id) ? "checked" : ""}`}>{doneRoutineIds.has(routine.id) && <Check size={18} />}</span>
                  <span className="routine-title">{routine.title}</span><span className="routine-emoji">{["🧥", "🎒", "🍎", "🍽️", "👟"][index % 5]}</span>
                </button>
              )) : <EmptyState icon="🌈" title="Fridag!" detail="Ingen basisoppgaver for i dag." />}
            </div>
          </section>

          <section className="section-block">
            <div className="section-heading">
              <div><span className="eyebrow">Små steg, stor forskjell</span><h1>{sectionTitle}</h1></div>
              <span className="count-badge">{availableChores.length}</span>
            </div>
            <div className="chore-list">
              {availableChores.filter((chore) => chore.schedule !== "always").length ? availableChores.filter((chore) => chore.schedule !== "always").map((chore) => (
                <ChoreCard key={chore.id} chore={chore} childId={child.id} selectedDate={selectedDate} disabled={isFutureDate} choreCooldown={choreCooldown} onComplete={onComplete} onCelebrate={celebrate} onError={onError} />
              )) : <EmptyState icon="🎉" title="Alt er gjort!" detail="Du er helt rå. Kom tilbake litt senere." />}
            </div>
            {availableChores.some((chore) => chore.schedule === "always") && (
              <div className="always-section">
                <div className="section-heading"><div><span className="eyebrow">Når du vil</span><h2>Oppgaver som alltid kan gjøres</h2></div></div>
                <div className="chore-list">
                  {availableChores.filter((chore) => chore.schedule === "always").map((chore) => (
                    <ChoreCard key={chore.id} chore={chore} childId={child.id} selectedDate={selectedDate} disabled={isFutureDate} choreCooldown={choreCooldown} onComplete={onComplete} onCelebrate={celebrate} onError={onError} />
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        <aside className="child-side-column">
          <Card className="mini-progress">
            <div className="mini-progress-heading"><Trophy size={18} /><span>Fin innsats i dag</span></div>
            <div className="collected-stars"><Star size={15} fill="currentColor" /> {collectedStars} {collectedStars === 1 ? "stjerne samlet" : "stjerner samlet"}</div>
            <strong>{completedCount} <small>{completedCount === 1 ? "oppgave" : "oppgaver"} unnagjort</small></strong>
            <div className="progress-track"><span style={{ width: `${Math.min(completedCount * 25, 100)}%` }} /></div>
            <h3 className="progress-praise">{progressPraise.title}</h3>
            <p className="progress-praise-detail">{progressPraise.detail}</p>
            {completedTasks.length > 0 && (
              <div className="completed-task-list">
                <h4>Dette har du gjort</h4>
                <ul>{completedTasks.map((title, index) => <li key={`${title}-${index}`}>{title}</li>)}</ul>
              </div>
            )}
          </Card>
          <Card className="tip-card"><span>💡</span><div><strong>Dagens påminnelse</strong><p>Det er lov å be om hjelp hvis en oppgave føles vanskelig.</p></div></Card>
        </aside>
      </div>
    </>
  );
}

function ConfettiBurst({ x, y }: { x: number; y: number }) {
  const colors = ["#efc96f", "#527662", "#e58f7c", "#8bb6ce", "#b58db8"];
  return (
    <div className="confetti-burst" aria-hidden="true">
      {Array.from({ length: 48 }, (_, index) => {
        const angle = (index / 48) * Math.PI * 2 + (index % 3) * 0.12;
        const distance = 55 + (index * 29) % 105;
        const spin = (index % 2 ? 1 : -1) * (360 + index * 17);
        const style = {
          left: `${x}px`,
          top: `${y}px`,
          backgroundColor: colors[index % colors.length],
          "--confetti-x": `${Math.cos(angle) * distance}px`,
          "--confetti-y": `${Math.sin(angle) * distance}px`,
          "--confetti-spin": `${spin}deg`,
        } as CSSProperties;
        return <span className="confetti-piece" key={index} style={style} />;
      })}
    </div>
  );
}

function ChoreCard({
  chore,
  childId,
  selectedDate,
  disabled,
  choreCooldown,
  onComplete,
  onCelebrate,
  onError,
}: {
  chore: Chore;
  childId: string;
  selectedDate: string;
  disabled: boolean;
  choreCooldown: ReturnType<typeof useChoreCooldown>;
  onComplete: (chore: Chore, photoUrl?: string, completionId?: string) => void;
  onCelebrate: (target: HTMLElement) => void;
  onError: (message: string) => void;
}) {
  const recurrence = recurrenceLabel(chore);
  const locked = choreCooldown.isLocked(childId, chore.id);
  const dueDate = chore.repeatEveryDays || chore.repeatEveryWeeks
    ? getRecurrenceWindow(chore, selectedDate)?.dueDate
    : chore.dueDate;
  return (
    <Card className="chore-card">
      {chore.aiImageUrl ? <img className="chore-image" src={chore.aiImageUrl} alt="" /> : <span className="chore-illustration">{chore.icon}</span>}
      <div className="chore-details">
        <div className="chore-title-row"><h2>{chore.title}</h2><span className="price-tag">{formatMoney(chore.price)}</span></div>
        {chore.description && <p>{chore.description}</p>}
        <div className="chore-meta">
          {chore.repeatable && <span className="meta-pill"><ArrowDownLeft size={13} /> Kan gjentas</span>}
          {recurrence && <span className="meta-pill"><ArrowDownLeft size={13} /> {recurrence}</span>}
          {dueDate && <span className="meta-pill"><CalendarDays size={13} /> Frist {formatChoreDate(dueDate)}</span>}
          {chore.onlyOnDueDay && <span className="meta-pill">Kun fristdagen</span>}
        </div>
        {chore.requiresPhoto ? (
          <label className={`done-button photo-upload-button ${disabled || locked ? "is-disabled" : ""}`}>
            <Camera size={16} /> {locked ? "Vent litt før du prøver igjen" : "Ta eller legg ved bilde"}
            <input type="file" accept="image/*" capture="environment" disabled={disabled || locked} onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              if (!choreCooldown.acquire(childId, chore.id)) return;
              const completionId = crypto.randomUUID();
              void resizeImage(file)
                .then((dataUrl) => cloudEnabled ? uploadCompletionImage(dataUrl, completionId, childId) : dataUrl)
                .then((photoUrl) => {
                  onComplete(chore, photoUrl, completionId);
                  choreCooldown.startCooldown(childId, chore.id);
                })
                .catch((error: unknown) => {
                  choreCooldown.release(childId, chore.id);
                  onError(error instanceof Error ? error.message : "Bildet kunne ikke lastes opp.");
                });
            }} />
          </label>
        ) : (
          <Button className="done-button" disabled={disabled || locked} onClick={(event) => {
            if (!choreCooldown.acquire(childId, chore.id)) return;
            try {
              onComplete(chore);
              choreCooldown.startCooldown(childId, chore.id);
            } catch (error) {
              choreCooldown.release(childId, chore.id);
              throw error;
            }
            onCelebrate(event.currentTarget);
          }}><Check size={16} /> {locked ? "Vent litt før du prøver igjen" : "Jeg har gjort det!"}</Button>
        )}
      </div>
    </Card>
  );
}
