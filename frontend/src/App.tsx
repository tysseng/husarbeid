import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  ClipboardList,
  Cloud,
  Coins,
  House,
  LogIn,
  LogOut,
  Palette,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
  Trophy,
  Wallet,
  X,
} from "lucide-react";
import type { User } from "firebase/auth";
import { cloudEnabled, generateChoreImage, loadFamily, saveFamily, signInParent, signOutParent, watchUser } from "./cloud";
import { initialState } from "./seed";
import type { Chore, FamilyState, Routine, ThemeName } from "./types";
import { Avatar, Button, Card, EmptyState, Modal } from "./ui";

const storageKey = "husvenn-family-state";
const emptyFamily: FamilyState = {
  children: [],
  chores: [],
  completions: [],
  routines: [],
  routineChecks: [],
  periodStartedAt: new Date().toISOString(),
  theme: "sage",
};
const themes: { id: ThemeName; name: string; color: string }[] = [
  { id: "sage", name: "Salvie", color: "#527662" },
  { id: "ocean", name: "Hav", color: "#477b91" },
  { id: "berry", name: "Bær", color: "#9b6479" },
];
const weekdays = [
  { id: 1, short: "Ma", name: "Mandag" },
  { id: 2, short: "Ti", name: "Tirsdag" },
  { id: 3, short: "On", name: "Onsdag" },
  { id: 4, short: "To", name: "Torsdag" },
  { id: 5, short: "Fr", name: "Fredag" },
  { id: 6, short: "Lø", name: "Lørdag" },
  { id: 7, short: "Sø", name: "Søndag" },
];
type View = "chores" | "routine" | "parent";
type Role = "child" | "parent";
type Dialog = "chore" | "routine" | "child" | "theme" | null;
type ChoreForm = Omit<Chore, "id">;

function readSavedState(): FamilyState {
  try {
    const stored = localStorage.getItem(storageKey);
    return stored ? { ...initialState, ...JSON.parse(stored) as Partial<FamilyState> } : initialState;
  } catch (error) {
    console.error("Kunne ikke lese demodata fra denne enheten.", error);
    return initialState;
  }
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("nb-NO", {
    style: "currency",
    currency: "NOK",
    maximumFractionDigits: 0,
  }).format(value);
}

function dateKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function weekdayToday() {
  return new Date().getDay() || 7;
}

function App() {
  const [family, setFamily] = useState<FamilyState>(readSavedState);
  const [role, setRole] = useState<Role>("child");
  const [view, setView] = useState<View>("chores");
  const [childId, setChildId] = useState(family.children[0]?.id ?? "");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [user, setUser] = useState<User | null>(null);
  const [cloudReady, setCloudReady] = useState(false);
  const [notice, setNotice] = useState("");
  const [choreForm, setChoreForm] = useState<ChoreForm>({
    title: "",
    description: "",
    price: 10,
    repeatable: false,
    dueDate: "",
    icon: "✨",
  });
  const [routineTitle, setRoutineTitle] = useState("");
  const [childName, setChildName] = useState("");
  const saveTimer = useRef<number | undefined>(undefined);

  const selectedChild = family.children.find((child) => child.id === childId) ?? family.children[0];
  const todayRoutines = family.routines.filter((routine) => routine.weekdays.includes(weekdayToday()));
  const todayChecks = family.routineChecks.filter(
    (check) => check.childId === selectedChild?.id && check.date === dateKey() && check.done,
  );
  const completedRoutineIds = new Set(todayChecks.map((check) => check.routineId));
  const periodCompletions = useMemo(
    () => family.completions.filter((item) => item.completedAt >= family.periodStartedAt),
    [family.completions, family.periodStartedAt],
  );
  const childEarned = selectedChild
    ? periodCompletions
      .filter((item) => item.childId === selectedChild.id)
      .reduce((sum, item) => sum + (family.chores.find((chore) => chore.id === item.choreId)?.price ?? 0), 0)
    : 0;
  const childUnpaid = selectedChild
    ? periodCompletions
      .filter((item) => item.childId === selectedChild.id && !item.paid)
      .reduce((sum, item) => sum + (family.chores.find((chore) => chore.id === item.choreId)?.price ?? 0), 0)
    : 0;

  useEffect(() => watchUser((nextUser) => {
    setUser(nextUser);
    setCloudReady(false);
    if (!nextUser) {
      setFamily(readSavedState());
      setCloudReady(true);
      return;
    }
    void loadFamily()
      .then((saved) => setFamily(saved ?? emptyFamily))
      .then(() => setCloudReady(true))
      .catch((error: unknown) => {
        setNotice(error instanceof Error ? error.message : "Kunne ikke hente data.");
        setCloudReady(true);
      });
  }), []);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(family));
    } catch (error) {
      console.error("Kunne ikke lagre demodata på denne enheten.", error);
    }
    if (!user || !cloudReady) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void saveFamily(family).catch((error: unknown) => {
        setNotice(error instanceof Error ? error.message : "Kunne ikke lagre endringen.");
      });
    }, 500);
    return () => window.clearTimeout(saveTimer.current);
  }, [family, user, cloudReady]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3800);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function updateFamily(update: (current: FamilyState) => FamilyState) {
    setFamily(update);
  }

  function notify(message: string) {
    setNotice(message);
  }

  function completeChore(chore: Chore) {
    if (!selectedChild) return;
    const alreadyDone = periodCompletions.some(
      (item) => item.childId === selectedChild.id && item.choreId === chore.id,
    );
    if (!chore.repeatable && alreadyDone) {
      notify("Denne oppgaven er allerede gjort i perioden.");
      return;
    }
    updateFamily((current) => ({
      ...current,
      completions: [
        { id: crypto.randomUUID(), childId: selectedChild.id, choreId: chore.id, completedAt: new Date().toISOString(), paid: false },
        ...current.completions,
      ],
    }));
    notify(`Så bra, ${selectedChild.name}! Oppgaven er registrert.`);
  }

  function toggleRoutine(routine: Routine) {
    if (!selectedChild) return;
    const existingIndex = family.routineChecks.findIndex(
      (check) => check.childId === selectedChild.id && check.routineId === routine.id && check.date === dateKey(),
    );
    updateFamily((current) => {
      const currentIndex = current.routineChecks.findIndex(
        (check) => check.childId === selectedChild.id && check.routineId === routine.id && check.date === dateKey(),
      );
      if (currentIndex >= 0) {
        const checks = [...current.routineChecks];
        checks[currentIndex] = { ...checks[currentIndex], done: !checks[currentIndex].done };
        return { ...current, routineChecks: checks };
      }
      return {
        ...current,
        routineChecks: [...current.routineChecks, { childId: selectedChild.id, routineId: routine.id, date: dateKey(), done: true }],
      };
    });
    if (existingIndex < 0) notify("En liten ting til i boks! 🌱");
  }

  function addChore(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!choreForm.title.trim()) return;
    const newChore: Chore = { ...choreForm, id: crypto.randomUUID(), title: choreForm.title.trim() };
    updateFamily((current) => ({
      ...current,
      chores: [...current.chores, newChore],
    }));
    setChoreForm({ title: "", description: "", price: 10, repeatable: false, dueDate: "", icon: "✨" });
    setDialog(null);
    notify("Oppgaven er lagt til.");
    if (user) {
      void generateChoreImage(newChore.title, newChore.description)
        .then((aiImageUrl) => updateFamily((current) => ({
          ...current,
          chores: current.chores.map((chore) => chore.id === newChore.id ? { ...chore, aiImageUrl } : chore),
        })))
        .catch((error: unknown) => notify(error instanceof Error ? `Oppgaven er lagret, men bildet kunne ikke lages: ${error.message}` : "Oppgaven er lagret, men bildet kunne ikke lages."));
    }
  }

  function addRoutine(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!routineTitle.trim()) return;
    updateFamily((current) => ({
      ...current,
      routines: [...current.routines, { id: crypto.randomUUID(), title: routineTitle.trim(), weekdays: [1, 2, 3, 4, 5] }],
    }));
    setRoutineTitle("");
    setDialog(null);
    notify("Basisoppgaven er lagt til for ukedagene.");
  }

  function addChild(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!childName.trim()) return;
    const child = {
      id: crypto.randomUUID(),
      name: childName.trim(),
      color: ["#e8a180", "#82a9a0", "#a38aba", "#e1bc68"][family.children.length % 4],
      emoji: ["🌼", "🦊", "🐻", "🐸"][family.children.length % 4],
    };
    updateFamily((current) => ({ ...current, children: [...current.children, child] }));
    setChildId(child.id);
    setChildName("");
    setDialog(null);
    notify(`${child.name} er lagt til i familien.`);
  }

  function removeRoutine(routineId: string, day: number | "all") {
    updateFamily((current) => ({
      ...current,
      routines: current.routines
        .map((routine) => routine.id !== routineId ? routine : {
          ...routine,
          weekdays: day === "all" ? [] : routine.weekdays.filter((weekday) => weekday !== day),
        })
        .filter((routine) => routine.weekdays.length > 0),
    }));
    notify(day === "all" ? "Basisoppgaven er fjernet." : "Basisoppgaven er fjernet for denne dagen.");
  }

  function markPaid(child: FamilyState["children"][number] | undefined) {
    if (!child) return;
    updateFamily((current) => ({
      ...current,
      completions: current.completions.map((item) =>
        item.childId === child.id && item.completedAt >= current.periodStartedAt ? { ...item, paid: true } : item,
      ),
    }));
    notify(`Oppgavene til ${child.name} er markert som utbetalt.`);
  }

  function restartPeriod() {
    updateFamily((current) => ({ ...current, periodStartedAt: new Date().toISOString() }));
    notify("En ny opptjeningsperiode har startet.");
  }

  function switchRole(nextRole: Role) {
    setRole(nextRole);
    setView(nextRole === "parent" ? "parent" : "chores");
  }

  const activeTab = role === "parent" ? "parent" : view;
  const onNav = (nextView: View) => {
    setView(nextView);
    if (nextView === "parent") setRole("parent");
    else setRole("child");
  };

  return (
    <div className={`app theme-${family.theme}`}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><House size={19} strokeWidth={2.5} /></span>
          <span>husvenn<span className="brand-period">.</span></span>
        </div>
        <div className="topbar-actions">
          {cloudEnabled ? (
            user ? (
              <button className="sync-chip" onClick={() => void signOutParent()} title="Logg ut">
                <Cloud size={15} /> <span>{user.displayName?.split(" ")[0] ?? "Synkronisert"}</span><LogOut size={14} />
              </button>
            ) : (
              <button className="sync-chip" onClick={() => void signInParent().catch((error: unknown) => notify(error instanceof Error ? error.message : "Innlogging feilet."))}>
                <LogIn size={15} /><span>Logg inn</span>
              </button>
            )
          ) : <span className="demo-pill"><span /> DEMO</span>}
          <div className="role-switch" aria-label="Velg visning">
            <button className={role === "child" ? "selected" : ""} onClick={() => switchRole("child")}>Barn</button>
            <button className={role === "parent" ? "selected" : ""} onClick={() => switchRole("parent")}>Forelder</button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {role === "child" ? (
          <ChildView
            family={family}
            child={selectedChild}
            earned={childEarned}
            unpaid={childUnpaid}
            view={view === "routine" ? "routine" : "chores"}
            todayRoutines={todayRoutines}
            doneRoutineIds={completedRoutineIds}
            periodCompletions={periodCompletions}
            onSelectChild={setChildId}
            onComplete={completeChore}
            onToggleRoutine={toggleRoutine}
          />
        ) : (
          <ParentView
            family={family}
            selectedChild={selectedChild}
            todayRoutines={todayRoutines}
            periodCompletions={periodCompletions}
            onSelectChild={setChildId}
            onAddChore={() => setDialog("chore")}
            onAddRoutine={() => setDialog("routine")}
            onAddChild={() => setDialog("child")}
            onRemoveRoutine={removeRoutine}
            onMarkPaid={markPaid}
            onRestartPeriod={restartPeriod}
            onChangeTheme={() => setDialog("theme")}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="Hovedmeny">
        <button className={activeTab === "chores" ? "active" : ""} onClick={() => onNav("chores")}>
          <ClipboardList size={20} /><span>Oppgaver</span>
        </button>
        <button className={activeTab === "routine" ? "active" : ""} onClick={() => onNav("routine")}>
          <CheckCircle2 size={20} /><span>Hver dag</span>
        </button>
        <button className={activeTab === "parent" ? "active" : ""} onClick={() => onNav("parent")}>
          <Settings2 size={20} /><span>Foreldre</span>
        </button>
      </nav>

      {dialog === "chore" && (
        <Modal title="Ny oppgave" onClose={() => setDialog(null)}>
          <form className="form-stack" onSubmit={addChore}>
            <label>Hva skal gjøres?<input required autoFocus value={choreForm.title} onChange={(event) => setChoreForm({ ...choreForm, title: event.target.value })} placeholder="F.eks. Vanne plantene" /></label>
            <label>En liten beskrivelse <span className="optional">(valgfritt)</span><input value={choreForm.description} onChange={(event) => setChoreForm({ ...choreForm, description: event.target.value })} placeholder="Slik vet barna hva de skal gjøre" /></label>
            <div className="form-row">
              <label>Belønning (kr)<input type="number" min="0" step="1" value={choreForm.price} onChange={(event) => setChoreForm({ ...choreForm, price: Number(event.target.value) })} /></label>
              <label>Frist <span className="optional">(valgfritt)</span><input type="date" value={choreForm.dueDate} onChange={(event) => setChoreForm({ ...choreForm, dueDate: event.target.value })} /></label>
            </div>
            <label className="toggle-row"><input type="checkbox" checked={choreForm.repeatable} onChange={(event) => setChoreForm({ ...choreForm, repeatable: event.target.checked })} /><span>Kan gjøres flere ganger <small>F.eks. tømme søppel</small></span></label>
            <Button type="submit" className="full-button"><Plus size={18} /> Legg til oppgave</Button>
          </form>
        </Modal>
      )}
      {dialog === "routine" && (
        <Modal title="Ny basisoppgave" onClose={() => setDialog(null)}>
          <form className="form-stack" onSubmit={addRoutine}>
            <p className="form-hint">Basisoppgaven legges til for hver ukedag. Du kan endre dager fra lista.</p>
            <label>Hva skal huskes?<input required autoFocus value={routineTitle} onChange={(event) => setRoutineTitle(event.target.value)} placeholder="F.eks. Henge opp jakka" /></label>
            <Button type="submit" className="full-button"><Plus size={18} /> Legg til basisoppgave</Button>
          </form>
        </Modal>
      )}
      {dialog === "child" && (
        <Modal title="Legg til barn" onClose={() => setDialog(null)}>
          <form className="form-stack" onSubmit={addChild}>
            <label>Barnets navn<input required autoFocus value={childName} onChange={(event) => setChildName(event.target.value)} placeholder="F.eks. Nora" /></label>
            <Button type="submit" className="full-button"><Plus size={18} /> Legg til barn</Button>
          </form>
        </Modal>
      )}
      {dialog === "theme" && (
        <Modal title="Velg fargetema" onClose={() => setDialog(null)}>
          <div className="theme-picker">
            {themes.map((theme) => (
              <button key={theme.id} className={`theme-option ${family.theme === theme.id ? "chosen" : ""}`} onClick={() => {
                updateFamily((current) => ({ ...current, theme: theme.id }));
                setDialog(null);
              }}>
                <span style={{ background: theme.color }} /><span>{theme.name}</span>{family.theme === theme.id && <Check size={17} />}
              </button>
            ))}
          </div>
        </Modal>
      )}

      {notice && <div className="toast" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Lukk melding"><X size={15} /></button></div>}
      {cloudEnabled && !user && <div className="cloud-note"><Cloud size={15} /> Endringene lagres bare på denne enheten i demomodus.</div>}
      {cloudEnabled && user && <div className="cloud-note cloud-live"><Cloud size={15} /> Synkronisert med familien din</div>}
    </div>
  );
}

function ChildView({
  family,
  child,
  earned,
  unpaid,
  view,
  todayRoutines,
  doneRoutineIds,
  periodCompletions,
  onSelectChild,
  onComplete,
  onToggleRoutine,
}: {
  family: FamilyState;
  child: FamilyState["children"][number] | undefined;
  earned: number;
  unpaid: number;
  view: "chores" | "routine";
  todayRoutines: Routine[];
  doneRoutineIds: Set<string>;
  periodCompletions: FamilyState["completions"];
  onSelectChild: (id: string) => void;
  onComplete: (chore: Chore) => void;
  onToggleRoutine: (routine: Routine) => void;
}) {
  const completedToday = periodCompletions.filter(
    (item) => item.childId === child?.id && dateKey(new Date(item.completedAt)) === dateKey(),
  ).length;
  const todayName = new Intl.DateTimeFormat("nb-NO", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const availableChores = family.chores.filter((chore) => {
    if (chore.dueDate && chore.dueDate < dateKey()) return false;
    return chore.repeatable || !periodCompletions.some((item) => item.childId === child?.id && item.choreId === chore.id);
  });

  if (!child) return <div className="empty-page"><EmptyState icon="👋" title="Velkommen til Husvenn!" detail="En forelder kan legge til barna i Foreldre-fanen." /></div>;

  return (
    <>
      <div className="child-greeting">
        <div className="child-select-wrap">
          <Avatar emoji={child.emoji} color={child.color} />
          <div className="child-select-block">
            <span className="eyebrow">Hei,</span>
            <label className="child-select">
              <select value={child.id} onChange={(event) => onSelectChild(event.target.value)} aria-label="Velg barn">
                {family.children.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
              </select>
              <ChevronDown size={17} />
            </label>
          </div>
        </div>
        <p className="today-date">{todayName}</p>
      </div>

      <div className="child-layout">
        <div className="child-main-column">
          <Card className="money-card">
            <div className="money-orbit"><Coins size={27} /></div>
            <div className="money-copy">
              <span className="eyebrow">Du har tjent denne perioden</span>
              <strong>{formatMoney(earned)}</strong>
              <span className="money-pending"><span className="pending-dot" /> {formatMoney(unpaid)} venter på utbetaling</span>
            </div>
            <Sparkles className="money-sparkle" size={22} />
          </Card>

          {view === "chores" ? (
            <section className="section-block">
              <div className="section-heading">
                <div><span className="eyebrow">Små steg, stor forskjell</span><h1>Dagens oppgaver</h1></div>
                <span className="count-badge">{availableChores.length}</span>
              </div>
              <div className="chore-list">
                {availableChores.length ? availableChores.map((chore) => (
                  <ChoreCard key={chore.id} chore={chore} onComplete={() => onComplete(chore)} />
                )) : <EmptyState icon="🎉" title="Alt er gjort!" detail="Du er helt rå. Kom tilbake litt senere." />}
              </div>
            </section>
          ) : (
            <section className="section-block">
              <div className="section-heading">
                <div><span className="eyebrow">En god start og slutt på dagen</span><h1>Basisoppgaver</h1></div>
                <span className="count-badge">{doneRoutineIds.size}/{todayRoutines.length}</span>
              </div>
              <div className="routine-progress">
                <div className="progress-track"><span style={{ width: `${todayRoutines.length ? doneRoutineIds.size / todayRoutines.length * 100 : 0}%` }} /></div>
                <span>{todayRoutines.length && doneRoutineIds.size === todayRoutines.length ? "Du klarte alt i dag! ✨" : `${todayRoutines.length - doneRoutineIds.size} småting igjen`}</span>
              </div>
              <div className="routine-list">
                {todayRoutines.length ? todayRoutines.map((routine, index) => (
                  <button className={`routine-card ${doneRoutineIds.has(routine.id) ? "done" : ""}`} key={routine.id} onClick={() => onToggleRoutine(routine)}>
                    <span className={`routine-check ${doneRoutineIds.has(routine.id) ? "checked" : ""}`}>{doneRoutineIds.has(routine.id) && <Check size={18} />}</span>
                    <span className="routine-title">{routine.title}</span><span className="routine-emoji">{["🧥", "🎒", "🍎", "🍽️", "👟"][index % 5]}</span>
                  </button>
                )) : <EmptyState icon="🌈" title="Fridag!" detail="Ingen basisoppgaver for i dag." />}
              </div>
            </section>
          )}
        </div>

        <aside className="child-side-column">
          <Card className="mini-progress">
            <div className="mini-progress-heading"><Trophy size={18} /><span>Fin innsats i dag</span></div>
            <strong>{completedToday} <small>{completedToday === 1 ? "oppgave" : "oppgaver"} unnagjort</small></strong>
            <div className="progress-track"><span style={{ width: `${Math.min(completedToday * 25, 100)}%` }} /></div>
            <p>Hver lille innsats teller 🌱</p>
          </Card>
          <Card className="tip-card"><span>💡</span><div><strong>Dagens påminnelse</strong><p>Det er lov å be om hjelp hvis en oppgave føles vanskelig.</p></div></Card>
        </aside>
      </div>
    </>
  );
}

function ChoreCard({ chore, onComplete }: { chore: Chore; onComplete: () => void }) {
  return (
    <Card className="chore-card">
      {chore.aiImageUrl ? <img className="chore-image" src={chore.aiImageUrl} alt="" /> : <span className="chore-illustration">{chore.icon}</span>}
      <div className="chore-details">
        <div className="chore-title-row"><h2>{chore.title}</h2><span className="price-tag">{formatMoney(chore.price)}</span></div>
        {chore.description && <p>{chore.description}</p>}
        <div className="chore-meta">
          {chore.repeatable && <span className="meta-pill"><ArrowDownLeft size={13} /> Kan gjentas</span>}
          {chore.dueDate && <span className="meta-pill"><CalendarDays size={13} /> Frist {new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "short" }).format(new Date(`${chore.dueDate}T12:00:00`))}</span>}
        </div>
        <Button className="done-button" onClick={onComplete}><Check size={16} /> Jeg har gjort den!</Button>
      </div>
    </Card>
  );
}

function ParentView({
  family,
  selectedChild,
  todayRoutines,
  periodCompletions,
  onSelectChild,
  onAddChore,
  onAddRoutine,
  onAddChild,
  onRemoveRoutine,
  onMarkPaid,
  onRestartPeriod,
  onChangeTheme,
}: {
  family: FamilyState;
  selectedChild: FamilyState["children"][number] | undefined;
  todayRoutines: Routine[];
  periodCompletions: FamilyState["completions"];
  onSelectChild: (id: string) => void;
  onAddChore: () => void;
  onAddRoutine: () => void;
  onAddChild: () => void;
  onRemoveRoutine: (id: string, day: number | "all") => void;
  onMarkPaid: (child: FamilyState["children"][number] | undefined) => void;
  onRestartPeriod: () => void;
  onChangeTheme: () => void;
}) {
  const childItems = family.children.map((child) => {
    const todayRoutinesForChild = family.routineChecks.filter(
      (check) => check.childId === child.id && check.date === dateKey() && check.done,
    );
    const done = todayRoutines.filter((routine) => todayRoutinesForChild.some((check) => check.routineId === routine.id)).length;
    const pending = periodCompletions
      .filter((item) => item.childId === child.id && !item.paid)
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
        <div><span className="eyebrow">FAMILIEOVERSIKT</span><h1>Hei, forelder <span>👋</span></h1><p>Små oppgaver, store mestringsøyeblikk.</p></div>
        <button className="theme-button" onClick={onChangeTheme}><Palette size={17} /><span>Tema</span></button>
      </div>

      <div className="parent-action-row">
        <Button variant="soft" onClick={onAddChild}><Plus size={17} /> Legg til barn</Button>
        <Button onClick={onAddChore}><Plus size={17} /> Ny oppgave</Button>
      </div>

      {!family.children.length ? (
        <Card><EmptyState icon="👨‍👩‍👧‍👦" title="Start med å legge til barna" detail="Deretter kan du lage oppgaver og følge med på dagens rutiner." /></Card>
      ) : (
        <>
          <section className="section-block parent-section">
            <div className="section-heading"><div><span className="eyebrow">DAGENS STATUS</span><h2>Barna dine</h2></div><span className="section-caption"><span className="green-dot" /> Alle oppgaver gjort = grønt</span></div>
            <div className="children-grid">
              {childItems.map(({ child, done, routinesCount, pending }) => {
                const allDone = routinesCount > 0 && done === routinesCount;
                return (
                  <Card className={`child-status-card ${allDone ? "all-done" : ""}`} key={child.id} onClick={() => onSelectChild(child.id)}>
                    <div className="child-status-top"><Avatar emoji={child.emoji} color={child.color} /><span className={`status-mark ${allDone ? "is-done" : ""}`}>{allDone ? <Check size={15} /> : <span>{routinesCount - done}</span>}</span></div>
                    <h3>{child.name}</h3>
                    <p className="status-description">{routinesCount === 0 ? "Ingen basisoppgaver i dag" : allDone ? "Alle basisoppgaver gjort!" : `${done} av ${routinesCount} basisoppgaver`}</p>
                    <div className="status-bottom"><span><Wallet size={14} /> {formatMoney(pending)}</span><button onClick={(event) => { event.stopPropagation(); onSelectChild(child.id); }}>Se oversikt <ArrowUpRight size={14} /></button></div>
                  </Card>
                );
              })}
            </div>
          </section>

          <div className="parent-columns">
            <Card className="parent-panel">
              <div className="panel-heading"><div><span className="eyebrow">OPPTJENING</span><h2>Utbetaling</h2></div><CircleDollarSign size={20} /></div>
              <label className="select-label">Velg barn<select value={selectedChild?.id ?? ""} onChange={(event) => onSelectChild(event.target.value)}>{family.children.map((child) => <option key={child.id} value={child.id}>{child.name}</option>)}</select></label>
              <div className="payout-amount"><span>{selectedChild?.name ?? "Barnet"} har til gode</span><strong>{formatMoney(childItems.find((item) => item.child.id === selectedChild?.id)?.pending ?? 0)}</strong></div>
              <Button variant="soft" className="full-button" onClick={() => onMarkPaid(selectedChild)} disabled={!childItems.some((item) => item.child.id === selectedChild?.id && item.pending > 0)}><BadgeCheck size={17} /> Marker som utbetalt</Button>
              <button className="text-button" onClick={onRestartPeriod}>Start en ny opptjeningsperiode <ArrowUpRight size={14} /></button>
            </Card>

            <Card className="parent-panel">
              <div className="panel-heading"><div><span className="eyebrow">DET SOM HAR SKJEDD</span><h2>Siste oppgaver</h2></div><Sparkles size={20} /></div>
              {recent.length ? (
                <div className="activity-list">
                  {recent.map((item) => {
                    const child = family.children.find((entry) => entry.id === item.childId);
                    const chore = family.chores.find((entry) => entry.id === item.choreId);
                    return <div className="activity-item" key={item.id}>
                      <Avatar emoji={child?.emoji ?? "🙂"} color={child?.color ?? "#ddd"} small />
                      <div><strong>{child?.name ?? "Barn"} <span>gjorde</span> {chore?.title ?? "en oppgave"}</strong><small>{new Intl.DateTimeFormat("nb-NO", { hour: "2-digit", minute: "2-digit" }).format(new Date(item.completedAt))}</small></div>
                      <span className="activity-price">{formatMoney(chore?.price ?? 0)}</span>
                    </div>;
                  })}
                </div>
              ) : <EmptyState icon="🫧" title="Stille og rolig" detail="Gjorte oppgaver dukker opp her." />}
            </Card>
          </div>

          <section className="section-block parent-section">
            <div className="section-heading"><div><span className="eyebrow">GJØR HVER DAG LITT ENKLERE</span><h2>Basisoppgaver</h2></div><Button variant="soft" onClick={onAddRoutine}><Plus size={16} /> Ny basisoppgave</Button></div>
            {family.routines.length ? (
              <Card className="basis-manage">
                {family.routines.map((routine) => (
                  <div className="basis-manage-row" key={routine.id}>
                    <span className="routine-emoji">🌱</span><strong>{routine.title}</strong>
                    <span className="basis-days">{routine.weekdays.map((day) => weekdays.find((item) => item.id === day)?.short).join(" · ")}</span>
                    <div className="basis-controls">
                      <select aria-label={`Fjern ${routine.title} fra en dag`} defaultValue="" onChange={(event) => {
                        if (event.target.value) onRemoveRoutine(routine.id, Number(event.target.value));
                        event.target.value = "";
                      }}><option value="">Fjern dag…</option>{routine.weekdays.map((day) => <option key={day} value={day}>{weekdays.find((item) => item.id === day)?.name}</option>)}</select>
                      <button className="icon-button danger-icon" aria-label={`Fjern ${routine.title} helt`} onClick={() => onRemoveRoutine(routine.id, "all")}><Trash2 size={17} /></button>
                    </div>
                  </div>
                ))}
              </Card>
            ) : <Card><EmptyState icon="🌤️" title="Ingen basisoppgaver i dag" detail="Legg til en oppgave, eller nyt en rolig dag." /></Card>}
          </section>

          <section className="section-block parent-section">
            <div className="section-heading"><div><span className="eyebrow">FAMILIENS OPPGAVER</span><h2>Oppgaveliste</h2></div><span className="count-badge">{family.chores.length}</span></div>
            <div className="manage-chore-list">
              {family.chores.map((chore) => (
                <Card className="manage-chore" key={chore.id}>
                  <span className="manage-chore-icon">{chore.icon}</span>
                  <div><strong>{chore.title}</strong><small>{chore.repeatable ? "Kan gjentas" : "Én gang per periode"}{chore.dueDate ? ` · Frist ${chore.dueDate}` : ""}</small></div>
                  <span className="price-tag">{formatMoney(chore.price)}</span>
                </Card>
              ))}
              {!family.chores.length && <Card><EmptyState icon="✨" title="Ingen oppgaver ennå" detail="Legg til den første oppgaven for familien." /></Card>}
            </div>
          </section>
        </>
      )}
      <footer className="parent-footer"><button onClick={onChangeTheme}><Palette size={15} /> Velg fargetema</button><span>Husvenn · En god vane om gangen</span></footer>
    </>
  );
}

export default App;
