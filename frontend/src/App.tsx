import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  Bell,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Camera,
  ClipboardList,
  Cloud,
  Coins,
  House,
  LogIn,
  LogOut,
  Palette,
  Pencil,
  Plus,
  QrCode,
  Settings2,
  Sparkles,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { User } from "firebase/auth";
import { QRCodeSVG } from "qrcode.react";
import {
  cloudEnabled,
  createChildAccount,
  createChildLoginLink,
  createParentInvite,
  generateChoreImage,
  getAccountInfo,
  joinFamily,
  loadCompletionImage,
  loadFamily,
  logoutChildSession,
  redeemChildLoginLink,
  saveFamily,
  signInChild,
  signInParent,
  signOutParent,
  uploadCompletionImage,
  watchUser,
  type AccountInfo,
} from "./cloud";
import { formatChoreDate, getRecurrenceWindow, isChoreAvailable, recurrenceLabel } from "./choreSchedule";
import type { Chore, FamilyState, Routine, ThemeName } from "./types";
import { Avatar, Button, Card, EmptyState, Modal } from "./ui";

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
type Role = "child" | "parent";
type View = Role | "admin";
type Dialog = "chore" | "routine" | "child" | "edit-child" | "child-login" | "theme" | "parent-invite" | "join-family" | null;
type ChoreForm = Omit<Chore, "id">;

function emptyChoreForm(): ChoreForm {
  return {
    title: "",
    description: "",
    price: 10,
    repeatable: false,
    dueDate: "",
    dueWeekday: weekdayToday(),
    onlyOnDueDay: false,
    icon: "✨",
    requiresPhoto: false,
    assignedChildIds: [],
    schedule: "daily",
  };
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

function dateFromKey(key: string) {
  return new Date(`${key}T12:00:00`);
}

function shiftDate(key: string, days: number) {
  const date = dateFromKey(key);
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

function weekdayToday() {
  return new Date().getDay() || 7;
}

async function enableNotifications() {
  if (!("Notification" in window)) throw new Error("Pushvarsler støttes ikke i denne nettleseren.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Varsler ble ikke tillatt.");
  new Notification("Husvenn", { body: "Pushvarsler er slått på." });
}

async function resizeImage(file: File, maxSize = 1280): Promise<string> {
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

function App() {
  const [family, setFamily] = useState<FamilyState>(emptyFamily);
  const [view, setView] = useState<View>("parent");
  const [childId, setChildId] = useState(family.children[0]?.id ?? "");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [user, setUser] = useState<User | null>(null);
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [selectedDate, setSelectedDate] = useState(dateKey());
  const [authChecked, setAuthChecked] = useState(false);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudError, setCloudError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [choreForm, setChoreForm] = useState<ChoreForm>(emptyChoreForm);
  const [editingChoreId, setEditingChoreId] = useState<string | null>(null);
  const [routineTitle, setRoutineTitle] = useState("");
  const [routineWeekdays, setRoutineWeekdays] = useState([1, 2, 3, 4, 5]);
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [childName, setChildName] = useState("");
  const [childEmail, setChildEmail] = useState("");
  const [childPassword, setChildPassword] = useState("");
  const [accountChildId, setAccountChildId] = useState<string | undefined>();
  const [editingChildId, setEditingChildId] = useState<string | null>(null);
  const [childEmoji, setChildEmoji] = useState("");
  const [childColor, setChildColor] = useState("#e8a180");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [accountActionPending, setAccountActionPending] = useState(false);
  const [parentInviteCode, setParentInviteCode] = useState("");
  const [familyInviteCode, setFamilyInviteCode] = useState("");
  const [childLoginStatus, setChildLoginStatus] = useState<"idle" | "pending" | "error">("idle");
  const [childLoginMessage, setChildLoginMessage] = useState("");
  const [childLoginUrl, setChildLoginUrl] = useState("");
  const [childLoginName, setChildLoginName] = useState("");
  const childLoginAttempted = useRef(false);
  const saveTimer = useRef<number | undefined>(undefined);

  const selectedChild = account?.role === "child"
    ? family.children.find((child) => child.id === account.childId)
    : family.children.find((child) => child.id === childId) ?? family.children[0];
  const selectedWeekday = dateFromKey(selectedDate).getDay() || 7;
  const todayRoutines = family.routines.filter((routine) => routine.weekdays.includes(selectedWeekday));
  const todayChecks = family.routineChecks.filter(
    (check) => check.childId === selectedChild?.id && check.date === selectedDate && check.done,
  );
  const completedRoutineIds = new Set(todayChecks.map((check) => check.routineId));
  const periodCompletions = useMemo(
    () => family.completions.filter((item) =>
      item.completedAt >= family.periodStartedAt
      && item.status !== "rejected"
      && item.status !== "pending",
    ),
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

  useEffect(() => {
    if (childLoginAttempted.current) return;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const token = params.get("childLogin");
    const familyUid = params.get("familyUid");
    const qrChildId = params.get("childId");
    if (!token && !familyUid && !qrChildId) return;
    childLoginAttempted.current = true;
    window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}`);
    if (!token || !familyUid || !qrChildId) {
      setChildLoginStatus("error");
      setChildLoginMessage("QR-koden er ugyldig. Be forelderen lage en ny.");
      return;
    }
    setChildLoginStatus("pending");
    void redeemChildLoginLink(familyUid, qrChildId, token)
      .then(() => setChildLoginStatus("idle"))
      .catch((error: unknown) => {
        setChildLoginStatus("error");
        setChildLoginMessage(error instanceof Error ? error.message : "QR-innlogging feilet.");
      });
  }, []);

  useEffect(() => {
    let active = true;
    let generation = 0;
    const unsubscribe = watchUser((nextUser) => {
      const currentGeneration = ++generation;
      setUser(nextUser);
      setAuthChecked(!nextUser);
      setAccount(null);
      setCloudReady(false);
      setCloudError("");
      setFamily(emptyFamily);
      setDialog(null);
      if (!nextUser) return;
      void (async () => {
        try {
          if (loadAttempt > 0) await nextUser.getIdToken(true);
          const nextAccount = await getAccountInfo(nextUser);
          if (!active || currentGeneration !== generation) return;
          setAccount(nextAccount);
          setView(nextAccount.role);
          setAuthChecked(true);
          const saved = await loadFamily();
          if (!active || currentGeneration !== generation) return;
          setFamily(saved ?? { ...emptyFamily, periodStartedAt: new Date().toISOString() });
          setCloudReady(true);
        } catch (error: unknown) {
          if (!active || currentGeneration !== generation) return;
          setAuthChecked(true);
          setCloudError(error instanceof Error ? error.message : "Kunne ikke hente data.");
        }
      })();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadAttempt]);

  useEffect(() => {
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
    const timer = window.setInterval(() => {
      const now = new Date();
      if (now.getHours() !== 19 || now.getMinutes() !== 0) return;
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      const selected = family.children.find((entry) => entry.id === childId);
      if (selected) new Notification("Husvenn", { body: `Det er 19:00 – husk dagens oppgaver, ${selected.name}.` });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [family.children, childId]);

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

  function completeChore(chore: Chore, photoUrl?: string, completionId?: string) {
    if (!selectedChild) return;
    if (selectedDate > dateKey()) {
      notify("Du kan ikke registrere en oppgave for en framtidig dag.");
      return;
    }
    if (!isChoreAvailable(chore, selectedChild.id, family.completions, selectedDate, family.periodStartedAt)) {
      notify(chore.onlyOnDueDay ? "Denne oppgaven kan bare gjøres på fristdagen." : "Denne oppgaven er allerede gjort i denne perioden.");
      return;
    }
    const completedAt = dateFromKey(selectedDate);
    if (selectedDate === dateKey()) completedAt.setTime(Date.now());
    updateFamily((current) => ({
      ...current,
      completions: [
        {
          id: completionId ?? crypto.randomUUID(),
          childId: selectedChild.id,
          choreId: chore.id,
          completedAt: completedAt.toISOString(),
          paid: false,
          status: "pending",
          ...(photoUrl ? { photoUrl } : {}),
        },
        ...current.completions,
      ],
    }));
    notify(`Så bra, ${selectedChild.name}! Oppgaven er registrert.`);
  }

  function toggleRoutine(routine: Routine) {
    if (!selectedChild) return;
    if (selectedDate > dateKey()) {
      notify("Du kan ikke registrere basisoppgaver for en framtidig dag.");
      return;
    }
    const existingIndex = family.routineChecks.findIndex(
      (check) => check.childId === selectedChild.id && check.routineId === routine.id && check.date === selectedDate,
    );
    updateFamily((current) => {
      const currentIndex = current.routineChecks.findIndex(
        (check) => check.childId === selectedChild.id && check.routineId === routine.id && check.date === selectedDate,
      );
      if (currentIndex >= 0) {
        const checks = [...current.routineChecks];
        checks[currentIndex] = { ...checks[currentIndex], done: !checks[currentIndex].done };
        return { ...current, routineChecks: checks };
      }
      return {
        ...current,
        routineChecks: [...current.routineChecks, { childId: selectedChild.id, routineId: routine.id, date: selectedDate, done: true }],
      };
    });
    if (existingIndex < 0) notify("En liten ting til i boks! 🌱");
  }

  function openNewChore() {
    setChoreForm(emptyChoreForm());
    setEditingChoreId(null);
    setDialog("chore");
  }

  function openEditChore(chore: Chore) {
    const { id, ...form } = chore;
    setChoreForm(form);
    setEditingChoreId(id);
    setDialog("chore");
  }

  function saveChore(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!choreForm.title.trim()) return;
    const choreId = editingChoreId ?? crypto.randomUUID();
    const savedChore: Chore = {
      ...choreForm,
      id: choreId,
      title: choreForm.title.trim(),
      ...(choreForm.repeatEveryWeeks
        ? { recurrenceStartDate: choreForm.recurrenceStartDate ?? dateKey() }
        : { dueWeekday: undefined, onlyOnDueDay: false, recurrenceStartDate: undefined }),
    };
    updateFamily((current) => ({
      ...current,
      chores: editingChoreId
        ? current.chores.map((chore) => chore.id === editingChoreId ? savedChore : chore)
        : [...current.chores, savedChore],
    }));
    const wasEditing = Boolean(editingChoreId);
    setChoreForm(emptyChoreForm());
    setEditingChoreId(null);
    setDialog(null);
    notify(wasEditing ? "Oppgaven er oppdatert." : "Oppgaven er lagt til.");
    if (user && !wasEditing) {
      void generateChoreImage(savedChore.title, savedChore.description)
        .then((aiImageUrl) => updateFamily((current) => ({
          ...current,
          chores: current.chores.map((chore) => chore.id === savedChore.id ? { ...chore, aiImageUrl } : chore),
        })))
        .catch((error: unknown) => notify(error instanceof Error ? `Oppgaven er lagret, men bildet kunne ikke lages: ${error.message}` : "Oppgaven er lagret, men bildet kunne ikke lages."));
    }
  }

  function openNewRoutine() {
    setRoutineTitle("");
    setRoutineWeekdays([1, 2, 3, 4, 5]);
    setEditingRoutineId(null);
    setDialog("routine");
  }

  function openEditRoutine(routine: Routine) {
    setRoutineTitle(routine.title);
    setRoutineWeekdays(routine.weekdays);
    setEditingRoutineId(routine.id);
    setDialog("routine");
  }

  function saveRoutine(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!routineTitle.trim() || !routineWeekdays.length) return;
    updateFamily((current) => ({
      ...current,
      routines: editingRoutineId
        ? current.routines.map((routine) => routine.id === editingRoutineId
          ? { ...routine, title: routineTitle.trim(), weekdays: routineWeekdays }
          : routine)
        : [...current.routines, {
          id: crypto.randomUUID(),
          title: routineTitle.trim(),
          weekdays: routineWeekdays,
        }],
    }));
    setRoutineTitle("");
    setRoutineWeekdays([1, 2, 3, 4, 5]);
    const wasEditing = Boolean(editingRoutineId);
    setEditingRoutineId(null);
    setDialog(null);
    notify(wasEditing ? "Basisoppgaven er oppdatert." : "Basisoppgaven er lagt til.");
  }

  async function addChild(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!childName.trim() || !childEmail.trim() || childPassword.length < 6) return;
    setAccountActionPending(true);
    try {
      const updated = await createChildAccount(childName.trim(), childEmail.trim(), childPassword, accountChildId);
      const child = updated.children.find((entry) => entry.email?.toLowerCase() === childEmail.trim().toLowerCase());
      setFamily(updated);
      if (child) setChildId(child.id);
      setChildName("");
      setChildEmail("");
      setChildPassword("");
      setAccountChildId(undefined);
      setDialog(null);
      notify(`${child?.name ?? "Barnet"} har fått egen konto.`);
    } catch (error: unknown) {
      notify(error instanceof Error ? error.message : "Barnets konto kunne ikke opprettes.");
    } finally {
      setAccountActionPending(false);
    }
  }

  function openEditChild(child: FamilyState["children"][number]) {
    setEditingChildId(child.id);
    setChildName(child.name);
    setChildEmoji(child.emoji);
    setChildColor(child.color);
    setDialog("edit-child");
  }

  function saveChild(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = childName.trim();
    const emoji = childEmoji.trim();
    if (!editingChildId) return;
    if (!name || !emoji) {
      notify("Fyll inn barnets navn og profilfigur.");
      return;
    }
    updateFamily((current) => ({
      ...current,
      children: current.children.map((child) => child.id === editingChildId
        ? { ...child, name, emoji, color: childColor }
        : child),
    }));
    setEditingChildId(null);
    setDialog(null);
    notify("Barneprofilen er oppdatert.");
  }

  async function logoutChild(child: FamilyState["children"][number]) {
    if (!child.authUid) return;
    setAccountActionPending(true);
    try {
      await logoutChildSession(child.id);
      notify(`${child.name} er logget ut på alle enheter.`);
    } catch (error: unknown) {
      notify(error instanceof Error ? error.message : `Kunne ikke logge ut ${child.name}.`);
    } finally {
      setAccountActionPending(false);
    }
  }

  async function openChildLogin(child: FamilyState["children"][number]) {
    setAccountActionPending(true);
    try {
      const { token, familyUid } = await createChildLoginLink(child.id);
      const loginUrl = new URL(window.location.href);
      loginUrl.hash = new URLSearchParams({
        childLogin: token,
        familyUid,
        childId: child.id,
      }).toString();
      setChildLoginName(child.name);
      setChildLoginUrl(loginUrl.toString());
      setDialog("child-login");
    } catch (error: unknown) {
      notify(error instanceof Error ? error.message : `Kunne ikke lage QR-kode for ${child.name}.`);
    } finally {
      setAccountActionPending(false);
    }
  }

  async function createParentInviteCode() {
    setAccountActionPending(true);
    try {
      setParentInviteCode(await createParentInvite());
    } catch (error: unknown) {
      notify(error instanceof Error ? error.message : "Invitasjonskoden kunne ikke opprettes.");
    } finally {
      setAccountActionPending(false);
    }
  }

  async function acceptFamilyInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !familyInviteCode.trim()) return;
    setAccountActionPending(true);
    setCloudReady(false);
    let joined = false;
    try {
      await joinFamily(familyInviteCode);
      joined = true;
      await user.getIdToken(true);
      const saved = await loadFamily();
      if (!saved) throw new Error("Familiedataene ble ikke funnet etter innmelding. Prøv å hente familien på nytt.");
      const nextAccount = await getAccountInfo(user);
      setFamily(saved);
      setAccount(nextAccount);
      setFamilyInviteCode("");
      setDialog(null);
      setCloudReady(true);
      notify("Du er nå med i familien.");
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Kunne ikke bli med i familien.";
      if (joined) {
        setCloudError(message);
      } else {
        setCloudReady(true);
        notify(message);
      }
    } finally {
      setAccountActionPending(false);
    }
  }

  async function copyParentInviteCode() {
    try {
      await navigator.clipboard.writeText(parentInviteCode);
      notify("Invitasjonskoden er kopiert.");
    } catch (error: unknown) {
      notify(error instanceof Error ? error.message : "Koden kunne ikke kopieres.");
    }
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

  function deleteChore(choreId: string) {
    updateFamily((current) => ({
      ...current,
      chores: current.chores.map((chore) => chore.id === choreId ? { ...chore, archived: true } : chore),
    }));
    notify("Oppgaven er fjernet. Tidligere utføringer og utbetalingshistorikk er bevart.");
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
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Husvenn", { body: `Foreldrene har lukket et oppgjør for ${child.name}.` });
    }
  }

  function restartPeriod() {
    updateFamily((current) => ({ ...current, periodStartedAt: new Date().toISOString() }));
    notify("En ny opptjeningsperiode har startet.");
  }

  function setCompletionStatus(completionId: string, status: "approved" | "rejected") {
    updateFamily((current) => ({
      ...current,
      completions: current.completions.map((item) =>
        item.id === completionId ? { ...item, status } : item,
      ),
    }));
    notify(status === "approved" ? "Oppgaven er godkjent." : "Oppgaven er flyttet til avvist-listen.");
  }

  function switchRole(nextRole: Role) {
    setView(nextRole);
  }

  const activeTab: View = account?.role === "child" ? "child" : view;
  const onNav = (nextView: View) => {
    if (account?.role !== "child") setView(nextView);
  };

  if (!cloudEnabled || !authChecked || !user || !cloudReady) {
    return (
      <div className="app">
        <main className="login-page">
          <Card className="login-card">
            <span className="brand-mark"><House size={19} strokeWidth={2.5} /></span>
            <h1>Velkommen til Husvenn</h1>
            {!cloudEnabled ? (
              <p>Firebase er ikke konfigurert. Sett miljøvariablene for frontend og bygg appen på nytt.</p>
            ) : childLoginStatus === "pending" ? (
              <p>Logger inn som barn …</p>
            ) : !authChecked ? (
              <p>Sjekker innlogging …</p>
            ) : !user ? (
              <>
                <p>Foreldre logger inn med Google. Barn kan skanne QR-koden eller bruke e-post og passord.</p>
                {childLoginStatus === "error" && <p role="alert">{childLoginMessage}</p>}
                <Button onClick={() => void signInParent().catch((error: unknown) => notify(error instanceof Error ? error.message : "Innlogging feilet."))}>
                  <LogIn size={17} /> Logg inn med Google
                </Button>
                <form className="form-stack login-child-form" onSubmit={(event) => {
                  event.preventDefault();
                  void signInChild(loginEmail, loginPassword).catch((error: unknown) => notify(error instanceof Error ? error.message : "Innlogging feilet."));
                }}>
                  <label>Barnets e-post<input required type="email" autoComplete="username" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} /></label>
                  <label>Passord<input required type="password" autoComplete="current-password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} /></label>
                  <Button type="submit" variant="soft" className="full-button"><LogIn size={17} /> Logg inn som barn</Button>
                </form>
              </>
            ) : cloudError ? (
              <>
                <p role="alert">Kunne ikke hente familien: {cloudError}</p>
                <Button onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Prøv igjen</Button>
                <button className="sync-chip" onClick={() => void signOutParent().catch((error: unknown) => notify(error instanceof Error ? error.message : "Kunne ikke logge ut."))}>Logg ut</button>
              </>
            ) : (
              <p>Henter familien din …</p>
            )}
          </Card>
        </main>
        {notice && <div className="toast" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Lukk melding"><X size={15} /></button></div>}
      </div>
    );
  }

  return (
    <div className={`app theme-${family.theme}`}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><House size={19} strokeWidth={2.5} /></span>
          <span>husvenn<span className="brand-period">.</span></span>
        </div>
        <div className="topbar-actions">
          <button className="sync-chip" title="Slå på pushvarsler" onClick={() => void enableNotifications().catch((error: unknown) => notify(error instanceof Error ? error.message : "Kunne ikke slå på varsler."))}>
            <Bell size={15} /><span>Varsler</span>
          </button>
          <button className="sync-chip" onClick={() => void signOutParent().catch((error: unknown) => notify(error instanceof Error ? error.message : "Kunne ikke logge ut."))} title="Logg ut">
            <Cloud size={15} /> <span>{account?.role === "child" ? selectedChild?.name ?? "Innlogget" : user.displayName?.split(" ")[0] ?? "Innlogget"}</span><LogOut size={14} />
          </button>
          {account?.role !== "child" && (
            <div className="role-switch" aria-label="Velg visning">
              <button className={activeTab === "child" ? "selected" : ""} onClick={() => switchRole("child")}>Barn</button>
              <button className={activeTab !== "child" ? "selected" : ""} onClick={() => switchRole("parent")}>Forelder</button>
            </div>
          )}
        </div>
      </header>

      <main className="main-content">
        {activeTab === "child" ? (
          <ChildView
            family={family}
            child={selectedChild}
            isChildAccount={account?.role === "child"}
            earned={childEarned}
            unpaid={childUnpaid}
            todayRoutines={todayRoutines}
            doneRoutineIds={completedRoutineIds}
            periodCompletions={periodCompletions}
            selectedDate={selectedDate}
            onSelectedDateChange={setSelectedDate}
            onSelectChild={setChildId}
            onComplete={completeChore}
            onToggleRoutine={toggleRoutine}
            onError={notify}
          />
        ) : activeTab === "parent" ? (
          <ParentView
            family={family}
            selectedChild={selectedChild}
            todayRoutines={todayRoutines}
            periodCompletions={periodCompletions}
            onSelectChild={setChildId}
            onAddChore={openNewChore}
            onEditChore={openEditChore}
            onDeleteChore={deleteChore}
            onAddRoutine={openNewRoutine}
            onEditRoutine={openEditRoutine}
            onOpenAdmin={() => onNav("admin")}
            onRemoveRoutine={removeRoutine}
            onMarkPaid={markPaid}
            onRestartPeriod={restartPeriod}
            onChangeTheme={() => setDialog("theme")}
            onSetCompletionStatus={setCompletionStatus}
          />
        ) : (
          <UserAdminView
            family={family}
            onAddChild={() => {
              setAccountChildId(undefined);
              setChildName("");
              setChildEmail("");
              setChildPassword("");
              setDialog("child");
            }}
            onEditChild={openEditChild}
            onLogoutChild={(child) => void logoutChild(child)}
            onGenerateChildLogin={(child) => void openChildLogin(child)}
            onInviteParent={() => {
              setParentInviteCode("");
              setDialog("parent-invite");
            }}
            onJoinFamily={() => {
              setFamilyInviteCode("");
              setDialog("join-family");
            }}
            onCreateChildAccount={(child) => {
              setAccountChildId(child.id);
              setChildName(child.name);
              setChildEmail("");
              setChildPassword("");
              setDialog("child");
            }}
            accountActionPending={accountActionPending}
          />
        )}
      </main>

      {account?.role !== "child" && <nav className="bottom-nav" aria-label="Hovedmeny">
        <button className={activeTab === "child" ? "active" : ""} aria-current={activeTab === "child" ? "page" : undefined} onClick={() => onNav("child")}>
          <ClipboardList size={20} /><span>Oppgaver</span>
        </button>
        <button className={activeTab === "parent" ? "active" : ""} aria-current={activeTab === "parent" ? "page" : undefined} onClick={() => onNav("parent")}>
          <Settings2 size={20} /><span>Foreldre</span>
        </button>
        <button className={activeTab === "admin" ? "active" : ""} aria-current={activeTab === "admin" ? "page" : undefined} onClick={() => onNav("admin")}>
          <Users size={20} /><span>Brukere</span>
        </button>
      </nav>}

      {dialog === "chore" && (
        <Modal title={editingChoreId ? "Rediger oppgave" : "Ny oppgave"} onClose={() => setDialog(null)}>
          <form className="form-stack" onSubmit={saveChore}>
            <label>Hva skal gjøres?<input required autoFocus value={choreForm.title} onChange={(event) => setChoreForm({ ...choreForm, title: event.target.value })} placeholder="F.eks. Vanne plantene" /></label>
            <label>En liten beskrivelse <span className="optional">(valgfritt)</span><input value={choreForm.description} onChange={(event) => setChoreForm({ ...choreForm, description: event.target.value })} placeholder="Slik vet barna hva de skal gjøre" /></label>
            <div className="form-row">
              <label>Belønning (kr)<input type="number" min="0" step="1" value={choreForm.price} onChange={(event) => setChoreForm({ ...choreForm, price: Number(event.target.value) })} /></label>
              {!choreForm.repeatEveryWeeks && <label>Frist <span className="optional">(valgfritt)</span><input type="date" value={choreForm.dueDate} onChange={(event) => setChoreForm({ ...choreForm, dueDate: event.target.value })} /></label>}
            </div>
            <label className="toggle-row"><input type="checkbox" checked={Boolean(choreForm.repeatEveryWeeks)} onChange={(event) => setChoreForm({ ...choreForm, repeatEveryWeeks: event.target.checked ? 1 : undefined, dueDate: "" })} /><span>Repeterende oppgave<small>Velg hvor ofte oppgaven skal komme tilbake</small></span></label>
            {choreForm.repeatEveryWeeks && (
              <>
                <div className="form-row">
                  <label>Periodisitet<select value={choreForm.repeatEveryWeeks} onChange={(event) => setChoreForm({ ...choreForm, repeatEveryWeeks: Number(event.target.value) })}><option value={1}>Hver uke</option><option value={2}>Annenhver uke</option><option value={4}>Hver 4. uke</option></select></label>
                  <label>Fristdag<select value={choreForm.dueWeekday} onChange={(event) => setChoreForm({ ...choreForm, dueWeekday: Number(event.target.value) })}>{weekdays.map((day) => <option key={day.id} value={day.id}>{day.name}</option>)}</select></label>
                </div>
                <label className="toggle-row"><input type="checkbox" checked={Boolean(choreForm.onlyOnDueDay)} onChange={(event) => setChoreForm({ ...choreForm, onlyOnDueDay: event.target.checked })} /><span>Kan bare gjøres på fristdagen<small>Skjul oppgaven de andre dagene</small></span></label>
              </>
            )}
            <label className="toggle-row"><input type="checkbox" checked={choreForm.repeatable} onChange={(event) => setChoreForm({ ...choreForm, repeatable: event.target.checked })} /><span>Kan gjøres flere ganger i perioden<small>F.eks. tømme søppel flere ganger før neste frist</small></span></label>
            <label className="toggle-row"><input type="checkbox" checked={Boolean(choreForm.requiresPhoto)} onChange={(event) => setChoreForm({ ...choreForm, requiresPhoto: event.target.checked })} /><span>Bildedokumentasjon kreves<small>Barnet må legge ved et bilde ved utføring</small></span></label>
            <label>Oppgavetype
              <select value={choreForm.schedule ?? "daily"} onChange={(event) => setChoreForm({ ...choreForm, schedule: event.target.value as "daily" | "always" })}>
                <option value="daily">Dagens oppgaver</option>
                <option value="always">Oppgaver som alltid kan gjøres</option>
              </select>
            </label>
            <fieldset className="child-access">
              <legend>Dette barnet/barna har tilgang</legend>
              {family.children.map((child) => (
                <label className="access-option" key={child.id}>
                  <input type="checkbox" checked={!choreForm.assignedChildIds?.length || choreForm.assignedChildIds.includes(child.id)} onChange={(event) => {
                    const current = choreForm.assignedChildIds?.length ? [...choreForm.assignedChildIds] : family.children.map((item) => item.id);
                    const next = event.target.checked ? [...new Set([...current, child.id])] : current.filter((id) => id !== child.id);
                    setChoreForm({ ...choreForm, assignedChildIds: next.length === family.children.length ? [] : next });
                  }} />
                  <span>{child.name}</span>
                </label>
              ))}
            </fieldset>
            <Button type="submit" className="full-button">
              {editingChoreId ? <Pencil size={17} /> : <Plus size={18} />}
              {editingChoreId ? "Lagre endringer" : "Legg til oppgave"}
            </Button>
          </form>
        </Modal>
      )}
      {dialog === "routine" && (
        <Modal title={editingRoutineId ? "Rediger basisoppgave" : "Ny basisoppgave"} onClose={() => setDialog(null)}>
          <form className="form-stack" onSubmit={saveRoutine}>
            <label>Hva skal huskes?<input required autoFocus value={routineTitle} onChange={(event) => setRoutineTitle(event.target.value)} placeholder="F.eks. Henge opp jakka" /></label>
            <fieldset className="child-access">
              <legend>Hvilke dager?</legend>
              {weekdays.map((day) => (
                <label className="access-option" key={day.id}>
                  <input
                    type="checkbox"
                    checked={routineWeekdays.includes(day.id)}
                    onChange={(event) => setRoutineWeekdays((current) => event.target.checked
                      ? [...current, day.id].sort((a, b) => a - b)
                      : current.filter((weekday) => weekday !== day.id))}
                  />
                  <span>{day.name}</span>
                </label>
              ))}
            </fieldset>
            <Button type="submit" className="full-button" disabled={!routineWeekdays.length}>
              {editingRoutineId ? <Pencil size={17} /> : <Plus size={18} />}
              {editingRoutineId ? "Lagre endringer" : "Legg til basisoppgave"}
            </Button>
          </form>
        </Modal>
      )}
      {dialog === "child" && (
        <Modal title={accountChildId ? `Opprett konto for ${childName}` : "Legg til barn"} onClose={() => {
          setDialog(null);
          setChildPassword("");
          setAccountChildId(undefined);
        }}>
          <form className="form-stack" onSubmit={addChild}>
            <label>Barnets navn<input required autoFocus value={childName} onChange={(event) => setChildName(event.target.value)} placeholder="F.eks. Nora" /></label>
            <label>Barnets e-post<input required type="email" autoComplete="email" value={childEmail} onChange={(event) => setChildEmail(event.target.value)} /></label>
            <label>Startpassord<input required type="password" minLength={6} autoComplete="new-password" value={childPassword} onChange={(event) => setChildPassword(event.target.value)} /><small>Brukes av barnet ved innlogging. Minst 6 tegn.</small></label>
            <Button type="submit" className="full-button" disabled={accountActionPending}><Plus size={18} /> Opprett barnekonto</Button>
          </form>
        </Modal>
      )}
      {dialog === "edit-child" && (
        <Modal title="Rediger barneprofil" onClose={() => {
          setDialog(null);
          setEditingChildId(null);
        }}>
          <form className="form-stack" onSubmit={saveChild}>
            <label>Barnets navn<input required autoFocus maxLength={80} value={childName} onChange={(event) => setChildName(event.target.value)} /></label>
            <label>Profilfigur<input required value={childEmoji} onChange={(event) => setChildEmoji(event.target.value)} /></label>
            <label>Profilfarge<input type="color" value={childColor} onChange={(event) => setChildColor(event.target.value)} /></label>
            <small>Innloggingens e-postadresse og passord endres ikke her.</small>
            <Button type="submit" className="full-button"><Pencil size={17} /> Lagre endringer</Button>
          </form>
        </Modal>
      )}
      {dialog === "child-login" && childLoginUrl && (
        <Modal title={`Logg inn for ${childLoginName}`} onClose={() => {
          setDialog(null);
          setChildLoginUrl("");
        }}>
          <div className="child-login-qr">
            <QRCodeSVG value={childLoginUrl} size={240} level="M" />
            <p>La barnet skanne koden med kameraet. Koden kan brukes én gang og utløper etter fem minutter.</p>
          </div>
        </Modal>
      )}
      {dialog === "parent-invite" && (
        <Modal title="Inviter en forelder" onClose={() => setDialog(null)}>
          <div className="form-stack">
            <p>Del koden med den andre forelderen. Den kan brukes én gang og utløper etter 7 dager.</p>
            {parentInviteCode ? (
              <>
                <label>Invitasjonskode<input readOnly value={parentInviteCode} /></label>
                <Button className="full-button" onClick={() => void copyParentInviteCode()}><UserPlus size={17} /> Kopier kode</Button>
              </>
            ) : (
              <Button className="full-button" onClick={() => void createParentInviteCode()} disabled={accountActionPending}>
                <UserPlus size={17} /> Opprett invitasjonskode
              </Button>
            )}
          </div>
        </Modal>
      )}
      {dialog === "join-family" && (
        <Modal title="Bli med i en familie" onClose={() => setDialog(null)}>
          <form className="form-stack" onSubmit={(event) => void acceptFamilyInvite(event)}>
            <p>Logg inn med Google-kontoen din. Kontoen må ikke allerede ha familiedata.</p>
            <label>Invitasjonskode<input required autoFocus value={familyInviteCode} onChange={(event) => setFamilyInviteCode(event.target.value)} /></label>
            <Button type="submit" className="full-button" disabled={accountActionPending}><UserPlus size={17} /> Bli med i familien</Button>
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
    </div>
  );
}

function ChildView({
  family,
  child,
  isChildAccount,
  earned,
  unpaid,
  todayRoutines,
  doneRoutineIds,
  periodCompletions,
  selectedDate,
  onSelectedDateChange,
  onSelectChild,
  onComplete,
  onToggleRoutine,
  onError,
}: {
  family: FamilyState;
  child: FamilyState["children"][number] | undefined;
  isChildAccount: boolean;
  earned: number;
  unpaid: number;
  todayRoutines: Routine[];
  doneRoutineIds: Set<string>;
  periodCompletions: FamilyState["completions"];
  selectedDate: string;
  onSelectedDateChange: (date: string) => void;
  onSelectChild: (id: string) => void;
  onComplete: (chore: Chore, photoUrl?: string, completionId?: string) => void;
  onToggleRoutine: (routine: Routine) => void;
  onError: (message: string) => void;
}) {
  const completedToday = periodCompletions.filter(
    (item) => item.childId === child?.id && dateKey(new Date(item.completedAt)) === selectedDate,
  ).length;
  const selectedDay = dateFromKey(selectedDate);
  const weekdayName = new Intl.DateTimeFormat("nb-NO", { weekday: "long" }).format(selectedDay);
  const dateName = new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "long" }).format(selectedDay);
  const isToday = selectedDate === dateKey();
  const isFutureDate = selectedDate > dateKey();
  const sectionTitle = isToday ? "Dagens oppgaver" : `Oppgaver for ${weekdayName.toLowerCase()}`;
  const availableChores = family.chores.filter((chore) =>
    !chore.archived
    && isChoreAvailable(chore, child?.id, family.completions, selectedDate, family.periodStartedAt),
  );

  if (!child) return <div className="empty-page"><EmptyState icon="👋" title="Velkommen til Husvenn!" detail="En forelder kan legge til barna i Foreldre-fanen." /></div>;

  return (
    <>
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
              <div><span className="eyebrow">En god start og slutt på dagen</span><h1>Basisoppgaver</h1></div>
              <span className="count-badge">{doneRoutineIds.size}/{todayRoutines.length}</span>
            </div>
            <div className="routine-progress">
              <div className="progress-track"><span style={{ width: `${todayRoutines.length ? doneRoutineIds.size / todayRoutines.length * 100 : 0}%` }} /></div>
              <span>{todayRoutines.length && doneRoutineIds.size === todayRoutines.length ? "Du klarte alt i dag! ✨" : `${todayRoutines.length - doneRoutineIds.size} småting igjen`}</span>
            </div>
            <div className="routine-list">
              {todayRoutines.length ? todayRoutines.map((routine, index) => (
                <button className={`routine-card ${doneRoutineIds.has(routine.id) ? "done" : ""}`} key={routine.id} disabled={isFutureDate} onClick={() => onToggleRoutine(routine)}>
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
                <ChoreCard key={chore.id} chore={chore} childId={child.id} disabled={isFutureDate} onComplete={(item, photoUrl, completionId) => onComplete(item, photoUrl, completionId)} onError={onError} />
              )) : <EmptyState icon="🎉" title="Alt er gjort!" detail="Du er helt rå. Kom tilbake litt senere." />}
            </div>
            {availableChores.some((chore) => chore.schedule === "always") && (
              <div className="always-section">
                <div className="section-heading"><div><span className="eyebrow">Når du vil</span><h2>Oppgaver som alltid kan gjøres</h2></div></div>
                <div className="chore-list">
                  {availableChores.filter((chore) => chore.schedule === "always").map((chore) => (
                    <ChoreCard key={chore.id} chore={chore} childId={child.id} disabled={isFutureDate} onComplete={(item, photoUrl, completionId) => onComplete(item, photoUrl, completionId)} onError={onError} />
                  ))}
                </div>
              </div>
            )}
          </section>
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

function CompletionImage({ src, alt }: { src: string; alt: string }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    setImageUrl(null);
    setFailed(false);
    void loadCompletionImage(src)
      .then((loadedUrl) => {
        if (!active) {
          if (loadedUrl.startsWith("blob:")) URL.revokeObjectURL(loadedUrl);
          return;
        }
        if (loadedUrl.startsWith("blob:")) objectUrl = loadedUrl;
        setImageUrl(loadedUrl);
      })
      .catch((error: unknown) => {
        console.error("Kunne ikke hente oppgavebildet.", error);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed) return <span role="img" aria-label="Bildet kunne ikke lastes">⚠️</span>;
  if (!imageUrl) return null;
  return <img src={imageUrl} alt={alt} />;
}

function ChoreCard({
  chore,
  childId,
  disabled,
  onComplete,
  onError,
}: {
  chore: Chore;
  childId: string;
  disabled: boolean;
  onComplete: (chore: Chore, photoUrl?: string, completionId?: string) => void;
  onError: (message: string) => void;
}) {
  const recurrence = recurrenceLabel(chore);
  const dueDate = chore.repeatEveryWeeks
    ? getRecurrenceWindow(chore, dateKey())?.dueDate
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
          <label className="done-button photo-upload-button">
            <Camera size={16} /> Ta eller legg ved bilde
            <input type="file" accept="image/*" capture="environment" disabled={disabled} onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              const completionId = crypto.randomUUID();
              void resizeImage(file)
                .then((dataUrl) => cloudEnabled ? uploadCompletionImage(dataUrl, completionId, childId) : dataUrl)
                .then((photoUrl) => onComplete(chore, photoUrl, completionId))
                .catch((error: unknown) => onError(error instanceof Error ? error.message : "Bildet kunne ikke lastes opp."));
            }} />
          </label>
        ) : (
          <Button className="done-button" disabled={disabled} onClick={() => onComplete(chore)}><Check size={16} /> Jeg har gjort den!</Button>
        )}
      </div>
    </Card>
  );
}

function UserAdminView({
  family,
  onAddChild,
  onEditChild,
  onLogoutChild,
  onGenerateChildLogin,
  onInviteParent,
  onJoinFamily,
  onCreateChildAccount,
  accountActionPending,
}: {
  family: FamilyState;
  onAddChild: () => void;
  onEditChild: (child: FamilyState["children"][number]) => void;
  onLogoutChild: (child: FamilyState["children"][number]) => void;
  onGenerateChildLogin: (child: FamilyState["children"][number]) => void;
  onInviteParent: () => void;
  onJoinFamily: () => void;
  onCreateChildAccount: (child: FamilyState["children"][number]) => void;
  accountActionPending: boolean;
}) {
  return (
    <>
      <div className="parent-heading"><div><h1>Brukere</h1><p>Administrer barnekontoer og del familien med en annen forelder.</p></div></div>

      <section className="section-block parent-section">
        <div className="section-heading"><h2>Barnekontoer</h2><Button onClick={onAddChild}><Plus size={16} /> Legg til barn</Button></div>
        {family.children.length ? (
          <Card className="child-account-list">
            {family.children.map((child) => (
              <div className="child-account-row" key={child.id}>
                <Avatar emoji={child.emoji} color={child.color} small />
                <div className="child-account-copy">
                  <strong>{child.name}</strong>
                  <small>{child.email ?? "Ingen e-postkonto tilknyttet"}</small>
                </div>
                <Button variant="soft" onClick={() => onEditChild(child)}><Pencil size={15} /> Rediger</Button>
                {child.authUid ? (
                  <>
                    <Button variant="soft" disabled={accountActionPending} onClick={() => onGenerateChildLogin(child)}><QrCode size={15} /> Vis QR-kode</Button>
                    <Button variant="soft" disabled={accountActionPending} onClick={() => onLogoutChild(child)}><LogOut size={15} /> Logg ut</Button>
                  </>
                ) : (
                  <Button variant="soft" disabled={accountActionPending} onClick={() => onCreateChildAccount(child)}><Plus size={15} /> Opprett konto</Button>
                )}
              </div>
            ))}
          </Card>
        ) : <Card><EmptyState icon="👨‍👩‍👧‍👦" title="Ingen barn lagt til" detail="Legg til et barn for å komme i gang." /></Card>}
      </section>

      <section className="section-block parent-section">
        <div className="section-heading"><h2>Foreldre</h2></div>
        <div className="family-sharing-grid">
          <Card className="family-sharing-card">
            <h3>Inviter forelder</h3>
            <p>Lag en kode som en annen forelder kan bruke for å få tilgang til familien.</p>
            <Button onClick={onInviteParent}><UserPlus size={16} /> Inviter forelder</Button>
          </Card>
          <Card className="family-sharing-card">
            <h3>Bli med i en familie</h3>
            <p>Har du fått en invitasjonskode? Bruk den for å bli med i familien.</p>
            <Button variant="soft" onClick={onJoinFamily}>Jeg har en kode</Button>
          </Card>
        </div>
      </section>
    </>
  );
}

function ParentView({
  family,
  selectedChild,
  todayRoutines,
  periodCompletions,
  onSelectChild,
  onAddChore,
  onEditChore,
  onDeleteChore,
  onAddRoutine,
  onEditRoutine,
  onOpenAdmin,
  onRemoveRoutine,
  onMarkPaid,
  onRestartPeriod,
  onChangeTheme,
  onSetCompletionStatus,
}: {
  family: FamilyState;
  selectedChild: FamilyState["children"][number] | undefined;
  todayRoutines: Routine[];
  periodCompletions: FamilyState["completions"];
  onSelectChild: (id: string) => void;
  onAddChore: () => void;
  onEditChore: (chore: Chore) => void;
  onDeleteChore: (id: string) => void;
  onAddRoutine: () => void;
  onEditRoutine: (routine: Routine) => void;
  onOpenAdmin: () => void;
  onRemoveRoutine: (id: string, day: number | "all") => void;
  onMarkPaid: (child: FamilyState["children"][number] | undefined) => void;
  onRestartPeriod: () => void;
  onChangeTheme: () => void;
  onSetCompletionStatus: (id: string, status: "approved" | "rejected") => void;
}) {
  const activeChores = family.chores.filter((chore) => !chore.archived);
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
        <div><h1>Hei, forelder <span>👋</span></h1><p>Små oppgaver, store mestringsøyeblikk.</p></div>
      </div>

      {!family.children.length ? (
        <Card className="parent-empty"><EmptyState icon="👨‍👩‍👧‍👦" title="Start med å legge til barna" detail="Deretter kan du lage oppgaver og følge med på dagens rutiner." /><Button variant="soft" onClick={onOpenAdmin}><Users size={16} /> Gå til brukere</Button></Card>
      ) : (
        <>
          <section className="section-block parent-section">
            <div className="section-heading"><h2>Til godkjenning</h2><span className="count-badge">{periodCompletions.length ? family.completions.filter((item) => item.status === "pending").length : 0}</span></div>
            <div className="approval-list">
              {family.completions.filter((item) => item.status === "pending").map((item) => {
                const child = family.children.find((entry) => entry.id === item.childId);
                const chore = family.chores.find((entry) => entry.id === item.choreId);
                return (
                  <Card className="approval-card" key={item.id}>
                    {item.photoUrl && <CompletionImage src={item.photoUrl} alt={`Bilde levert for ${chore?.title ?? "oppgaven"}`} />}
                    <div className="approval-copy"><strong>{chore?.title ?? "Oppgave"}</strong><small>{child?.name ?? "Barn"} · {formatMoney(chore?.price ?? 0)}</small></div>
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
          {family.completions.some((item) => item.status === "rejected") && (
            <section className="section-block parent-section">
              <div className="section-heading"><h2>Avviste oppgaver</h2></div>
              <div className="rejected-list">
                {family.completions.filter((item) => item.status === "rejected").map((item) => {
                  const chore = family.chores.find((entry) => entry.id === item.choreId);
                  return <Card className="rejected-item" key={item.id}><span>{chore?.title ?? "Oppgave"}</span><strong>− {formatMoney(chore?.price ?? 0)}</strong></Card>;
                })}
              </div>
            </section>
          )}
          <section className="section-block parent-section">
            <div className="section-heading"><h2>Barna dine</h2><span className="section-caption"><span className="green-dot" /> Alle oppgaver gjort = grønt</span></div>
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
              <div className="panel-heading"><h2>Til utbetaling</h2><CircleDollarSign size={20} /></div>
              <label className="select-label">Velg barn<select value={selectedChild?.id ?? ""} onChange={(event) => onSelectChild(event.target.value)}>{family.children.map((child) => <option key={child.id} value={child.id}>{child.name}</option>)}</select></label>
              <div className="payout-amount"><span>{selectedChild?.name ?? "Barnet"} har til gode</span><strong>{formatMoney(childItems.find((item) => item.child.id === selectedChild?.id)?.pending ?? 0)}</strong></div>
              <Button variant="soft" className="full-button" onClick={() => onMarkPaid(selectedChild)} disabled={!childItems.some((item) => item.child.id === selectedChild?.id && item.pending > 0)}><BadgeCheck size={17} /> Marker som utbetalt</Button>
              <button className="text-button" onClick={onRestartPeriod}>Start en ny opptjeningsperiode <ArrowUpRight size={14} /></button>
            </Card>

            <Card className="parent-panel">
              <div className="panel-heading"><h2>Sist utførte oppgaver</h2><Sparkles size={20} /></div>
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
            <div className="section-heading"><h2>Basisoppgaver</h2><Button variant="soft" onClick={onAddRoutine}><Plus size={16} /> Ny basisoppgave</Button></div>
            {family.routines.length ? (
              <Card className="basis-manage">
                {family.routines.map((routine) => (
                  <div className="basis-manage-row" key={routine.id}>
                    <span className="routine-emoji">🌱</span><strong>{routine.title}</strong>
                    <span className="basis-days">{routine.weekdays.map((day) => weekdays.find((item) => item.id === day)?.short).join(" · ")}</span>
                    <div className="basis-controls">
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
                  <span className="manage-chore-icon">{chore.icon}</span>
                  <div><strong>{chore.title}</strong><small>{recurrenceLabel(chore) ?? (chore.repeatable ? "Kan gjentas" : "Én gang per periode")}{chore.repeatEveryWeeks && chore.dueWeekday ? ` · Frist ${weekdays.find((day) => day.id === chore.dueWeekday)?.name.toLowerCase()}` : chore.dueDate ? ` · Frist ${chore.dueDate}` : ""}{chore.onlyOnDueDay ? " · Kun fristdagen" : ""}</small></div>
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

export default App;
