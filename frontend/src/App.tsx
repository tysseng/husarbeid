import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  Check,
  ClipboardList,
  Cloud,
  Copy,
  Download,
  History,
  House,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  Settings2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { User } from "firebase/auth";
import { QRCodeSVG } from "qrcode.react";
import { ChildView } from "./ChildView";
import {
  cloudEnabled,
  createChildAccount,
  createChildLoginLink,
  createParentInvite,
  generateChoreImage,
  getAccountInfo,
  joinFamily,
  loadFamily,
  logoutChildSession,
  redeemChildLoginLink,
  registerPayoutPush,
  saveFamily,
  signInChild,
  signInParent,
  signOutParent,
  updateParentName,
  watchUser,
  type AccountInfo,
} from "./cloud";
import { isChoreAvailable } from "./choreSchedule";
import { emptyChoreForm, emptyFamily, themes, weekdays, type ChoreForm, type Dialog, type Role, type View } from "./appData";
import { dateFromKey, dateKey, enableNotifications } from "./appUtils";
import { ParentView } from "./ParentView";
import { HistoryView } from "./HistoryView";
import { PayoutNotifications } from "./PayoutNotifications";
import type { Chore, FamilyState, Routine } from "./types";
import { UserAdminView } from "./UserAdminView";
import { useChildLogin } from "./useChildLogin";
import { useFamilyState } from "./useFamilyState";
import { Button, Card, Modal } from "./ui";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

function App() {
  const [view, setView] = useState<View>("parent");
  const [childId, setChildId] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [user, setUser] = useState<User | null>(null);
  const [parentDisplayName, setParentDisplayName] = useState("");
  const [parentNameDraft, setParentNameDraft] = useState("");
  const [parentProfileIsFirstLogin, setParentProfileIsFirstLogin] = useState(false);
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
  const [childLoginUrl, setChildLoginUrl] = useState("");
  const [childLoginName, setChildLoginName] = useState("");
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [appInstalled, setAppInstalled] = useState(() => window.matchMedia("(display-mode: standalone)").matches);
  const parentProfilePromptedFor = useRef<string | null>(null);
  const notify = useCallback((message: string) => setNotice(message), []);
  const { status: childLoginStatus, message: childLoginMessage } = useChildLogin(redeemChildLoginLink, notify);
  const familyState = useFamilyState({
    sessionKey: JSON.stringify([user?.uid, account?.familyUid, loadAttempt]),
    enabled: Boolean(user && account && cloudReady),
    load: async (signal) => await loadFamily(signal) ?? { ...emptyFamily, periodStartedAt: new Date().toISOString() },
    save: saveFamily,
    onError: notify,
  });
  const family = familyState.family ?? emptyFamily;
  const { updateFamily, replaceFamily } = familyState;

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
  const payableCompletions = useMemo(
    () => family.completions.filter((item) =>
      !item.paid && item.status !== "pending" && item.status !== "rejected",
    ),
    [family.completions],
  );
  const earnedCompletions = useMemo(
    () => family.completions.filter((item) =>
      item.completedAt >= family.periodStartedAt && item.status !== "rejected",
    ),
    [family.completions, family.periodStartedAt],
  );
  const childEarned = selectedChild
    ? earnedCompletions
      .filter((item) => item.childId === selectedChild.id)
      .reduce((sum, item) => sum + (family.chores.find((chore) => chore.id === item.choreId)?.price ?? 0), 0)
    : 0;
  const childUnpaid = selectedChild
    ? payableCompletions
      .filter((item) => item.childId === selectedChild.id)
      .reduce((sum, item) => sum + (family.chores.find((chore) => chore.id === item.choreId)?.price ?? 0), 0)
    : 0;

  useEffect(() => {
    let active = true;
    let generation = 0;
    const unsubscribe = watchUser((nextUser) => {
      const currentGeneration = ++generation;
      setUser(nextUser);
      setParentDisplayName(nextUser?.displayName ?? "");
      setAuthChecked(!nextUser);
      setAccount(null);
      setCloudReady(false);
      setCloudError("");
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
    if (!user || account?.role !== "parent" || parentProfilePromptedFor.current === user.uid) return;
    parentProfilePromptedFor.current = user.uid;
    const profileKey = `husvenn-parent-name:${user.uid}`;
    let profileComplete = false;
    try {
      profileComplete = window.localStorage.getItem(profileKey) === "done";
    } catch (error: unknown) {
      notify(error instanceof Error ? `Kunne ikke lese foreldreprofilen: ${error.message}` : "Kunne ikke lese foreldreprofilen.");
    }
    if (profileComplete || user.displayName?.trim()) return;
    setParentNameDraft(user.displayName ?? "");
    setParentProfileIsFirstLogin(true);
    setDialog("parent-profile");
  }, [user, account, notify]);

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

  useEffect(() => {
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setAppInstalled(true);
      setInstallPrompt(null);
      notify("Husvenn er lagt til på hjem-skjermen.");
    };
    window.addEventListener("beforeinstallprompt", handleInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [notify]);

  useEffect(() => {
    if (account?.role !== "child" || !user || !("Notification" in window)
      || Notification.permission !== "granted" || !import.meta.env.VITE_FIREBASE_VAPID_KEY) return;
    void registerPayoutPush(false).catch((error: unknown) =>
      notify(error instanceof Error ? `Kunne ikke oppdatere pushvarsler: ${error.message}` : "Kunne ikke oppdatere pushvarsler."));
  }, [account, user, notify]);

  function completeChore(chore: Chore, photoUrl?: string, completionId?: string) {
    if (!selectedChild) return;
    if (selectedDate > dateKey()) {
      notify("Du kan ikke registrere en oppgave for en framtidig dag.");
      return;
    }
    if (!isChoreAvailable(chore, selectedChild.id, family.completions, selectedDate, family.periodStartedAt)) {
      notify("Denne oppgaven er ikke tilgjengelig på den valgte dagen.");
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
    if (choreForm.availableWeekdays?.length === 0 || (choreForm.repeatEveryWeeks && choreForm.onlyOnDueDay && choreForm.availableWeekdays && choreForm.dueWeekday && !choreForm.availableWeekdays.includes(choreForm.dueWeekday))) {
      notify("Velg gyldige dager for oppgaven.");
      return;
    }
    const choreId = editingChoreId ?? crypto.randomUUID();
    const savedChore: Chore = {
      ...choreForm,
      id: choreId,
      title: choreForm.title.trim(),
      ...(choreForm.repeatEveryDays || choreForm.repeatEveryWeeks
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
      replaceFamily(updated);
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

  async function copyChildLoginUrl() {
    try {
      await navigator.clipboard.writeText(childLoginUrl);
      notify("Innloggingslenken er kopiert.");
    } catch (error: unknown) {
      notify(error instanceof Error ? error.message : "Lenken kunne ikke kopieres.");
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
    const paidAt = new Date().toISOString();
    updateFamily((current) => ({
      ...current,
      completions: current.completions.map((item) =>
        item.childId === child.id
        && !item.paid
        && item.status !== "pending"
        && item.status !== "rejected"
          ? { ...item, paid: true, paidAt }
          : item,
      ),
    }));
    notify(`Oppgavene til ${child.name} er markert som utbetalt.`);
  }

  function restartPeriod() {
    updateFamily((current) => ({ ...current, periodStartedAt: new Date().toISOString() }));
    notify("En ny opptjeningsperiode har startet.");
  }

  function setCompletionStatus(completionId: string, status: "approved" | "rejected") {
    const statusChangedAt = new Date().toISOString();
    updateFamily((current) => ({
      ...current,
      completions: current.completions.map((item) =>
        item.id === completionId ? { ...item, status, statusChangedAt } : item,
      ),
    }));
    notify(status === "approved" ? "Oppgaven er godkjent." : "Oppgaven er flyttet til avvist-listen.");
  }

  function moveRoutine(routineId: string, direction: -1 | 1) {
    updateFamily((current) => {
      const index = current.routines.findIndex((routine) => routine.id === routineId);
      const targetIndex = index + direction;
      if (index < 0 || targetIndex < 0 || targetIndex >= current.routines.length) return current;
      const routines = [...current.routines];
      [routines[index], routines[targetIndex]] = [routines[targetIndex], routines[index]];
      return { ...current, routines };
    });
  }

  async function saveParentProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = parentNameDraft.trim();
    if (!user || !name) return;
    try {
      await updateParentName(user, name);
      setParentDisplayName(name);
      try {
        window.localStorage.setItem(`husvenn-parent-name:${user.uid}`, "done");
      } catch (error: unknown) {
        notify(error instanceof Error ? `Navnet er lagret, men oppsettstatusen kunne ikke lagres: ${error.message}` : "Navnet er lagret, men oppsettstatusen kunne ikke lagres.");
      }
      setParentProfileIsFirstLogin(false);
      setDialog(null);
      notify("Foreldreprofilen er oppdatert.");
    } catch (error: unknown) {
      notify(error instanceof Error ? error.message : "Foreldreprofilen kunne ikke oppdateres.");
    }
  }

  function closeParentProfile() {
    if (parentProfileIsFirstLogin && user) {
      try {
        window.localStorage.setItem(`husvenn-parent-name:${user.uid}`, "done");
      } catch (error: unknown) {
        notify(error instanceof Error ? `Kunne ikke lagre oppsettstatusen: ${error.message}` : "Kunne ikke lagre oppsettstatusen.");
      }
    }
    setParentProfileIsFirstLogin(false);
    setDialog(null);
  }

  function switchRole(nextRole: Role) {
    setView(nextRole);
  }

  async function addToHomeScreen() {
    if (!installPrompt) {
      const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
      notify(isIos
        ? "Trykk på Del-knappen i Safari og velg «Legg til på Hjem-skjerm»."
        : "Åpne nettlesermenyen og velg «Installer app» eller «Legg til på startskjermen».");
      return;
    }

    try {
      await installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (outcome === "accepted") {
        setAppInstalled(true);
      }
    } catch (error: unknown) {
      notify(error instanceof Error ? `Kunne ikke legge til Husvenn: ${error.message}` : "Kunne ikke legge til Husvenn.");
    }
  }

  const activeTab: View = account?.role === "child" ? "child" : view;
  const onNav = (nextView: View) => {
    if (account?.role !== "child") setView(nextView);
  };

  if (!cloudEnabled || childLoginStatus === "pending" || !authChecked || !user || !cloudReady || !familyState.family) {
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
            ) : cloudError || familyState.error ? (
              <>
                <p role="alert">Kunne ikke hente familien: {cloudError || familyState.error?.message}</p>
                <Button onClick={() => cloudError
                  ? setLoadAttempt((attempt) => attempt + 1)
                  : void familyState.retry()}>Prøv igjen</Button>
                {account?.role !== "child" && (
                  <button className="sync-chip" onClick={() => void signOutParent().catch((error: unknown) => notify(error instanceof Error ? error.message : "Kunne ikke logge ut."))}>Logg ut</button>
                )}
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
          {!appInstalled && (
            <button className="sync-chip install-chip" title="Legg på hjem-skjerm" aria-label="Legg på hjem-skjerm" onClick={() => void addToHomeScreen()}>
              <Download size={15} /><span>Legg på hjem-skjerm</span>
            </button>
          )}
          <button className="sync-chip" title={account?.role === "child" ? "Slå på pushvarsler om utbetaling" : "Slå på påminnelser"} onClick={() => {
            const enable = account?.role === "child" ? registerPayoutPush(true) : enableNotifications();
            void enable.then(() => notify("Varsler er slått på.")).catch((error: unknown) => notify(error instanceof Error ? error.message : "Kunne ikke slå på varsler."));
          }}>
            <Bell size={15} /><span>Varsler</span>
          </button>
          {account?.role === "child" ? (
            <div className="sync-chip" aria-label="Innlogget barn">
              <Cloud size={15} /> <span>{selectedChild?.name ?? "Innlogget"}</span>
            </div>
          ) : (
            <button className="sync-chip" onClick={() => void signOutParent().catch((error: unknown) => notify(error instanceof Error ? error.message : "Kunne ikke logge ut."))} title="Logg ut">
              <Cloud size={15} /> <span>{parentDisplayName.split(" ")[0] || "Innlogget"}</span><LogOut size={14} />
            </button>
          )}
          {account?.role !== "child" && (
            <div className="role-switch" aria-label="Velg visning">
              <button className={activeTab === "child" ? "selected" : ""} onClick={() => switchRole("child")}>Barn</button>
              <button className={activeTab !== "child" ? "selected" : ""} onClick={() => switchRole("parent")}>Forelder</button>
            </div>
          )}
        </div>
      </header>

      <main className="main-content">
        {account?.role === "child" && <PayoutNotifications key={user.uid} userId={user.uid} onError={notify} />}
        {activeTab === "child" ? (
          <ChildView
            family={family}
            child={selectedChild}
            isChildAccount={account?.role === "child"}
            earned={childEarned}
            unpaid={childUnpaid}
            todayRoutines={todayRoutines}
            doneRoutineIds={completedRoutineIds}
            completions={family.completions}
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
            parentName={parentDisplayName}
            selectedChild={selectedChild}
            todayRoutines={todayRoutines}
            periodCompletions={periodCompletions}
            onSelectChild={setChildId}
            onAddChore={openNewChore}
            onEditChore={openEditChore}
            onDeleteChore={deleteChore}
            onAddRoutine={openNewRoutine}
            onEditRoutine={openEditRoutine}
            onMoveRoutine={moveRoutine}
            onOpenAdmin={() => onNav("admin")}
            onRemoveRoutine={removeRoutine}
            onMarkPaid={markPaid}
            onRestartPeriod={restartPeriod}
            onChangeTheme={() => setDialog("theme")}
            onSetCompletionStatus={setCompletionStatus}
            onOpenHistory={() => onNav("history")}
          />
        ) : activeTab === "admin" ? (
          <UserAdminView
            family={family}
            parentName={parentDisplayName}
            onEditParent={() => {
              setParentNameDraft(parentDisplayName);
              setParentProfileIsFirstLogin(false);
              setDialog("parent-profile");
            }}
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
            joinBlockedReason={
              account?.familyUid && account.familyUid !== user?.uid
                ? "Kontoen er allerede koblet til en familie. Frakobling er ikke tilgjengelig ennå."
                : [family.children, family.chores, family.completions, family.routines, family.routineChecks].some((items) => items.length > 0)
                  ? "Kontoen har allerede familiedata. Frakobling og sletting av familiedata er ikke tilgjengelig ennå."
                  : undefined
            }
          />
        ) : (
          <HistoryView
            family={family}
            onSetCompletionStatus={setCompletionStatus}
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
        <button className={activeTab === "history" ? "active" : ""} aria-current={activeTab === "history" ? "page" : undefined} onClick={() => onNav("history")}>
          <History size={20} /><span>Historikk</span>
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
              {!choreForm.repeatEveryDays && !choreForm.repeatEveryWeeks && <label>Frist <span className="optional">(valgfritt)</span><input type="date" value={choreForm.dueDate} onChange={(event) => setChoreForm({ ...choreForm, dueDate: event.target.value })} /></label>}
            </div>
            <label className="toggle-row"><input type="checkbox" checked={Boolean(choreForm.repeatEveryDays || choreForm.repeatEveryWeeks)} onChange={(event) => setChoreForm({ ...choreForm, repeatEveryDays: undefined, repeatEveryWeeks: event.target.checked ? 1 : undefined, dueWeekday: choreForm.dueWeekday ?? (new Date().getDay() || 7), dueDate: "" })} /><span>Repeterende oppgave<small>Velg hvor ofte oppgaven skal komme tilbake</small></span></label>
            {(choreForm.repeatEveryDays || choreForm.repeatEveryWeeks) && (
              <>
                <div className="form-row">
                  <label>Periodisitet<select value={choreForm.repeatEveryDays ? "daily" : String(choreForm.repeatEveryWeeks)} onChange={(event) => setChoreForm({ ...choreForm, repeatEveryDays: event.target.value === "daily" ? 1 : undefined, repeatEveryWeeks: event.target.value === "daily" ? undefined : Number(event.target.value), dueWeekday: choreForm.dueWeekday ?? (new Date().getDay() || 7), onlyOnDueDay: event.target.value === "daily" ? false : choreForm.onlyOnDueDay })}><option value="daily">Hver dag</option><option value="1">Hver uke</option><option value="2">Annenhver uke</option><option value="4">Hver 4. uke</option></select></label>
                  {choreForm.repeatEveryWeeks && <label>Fristdag<select value={choreForm.dueWeekday} onChange={(event) => setChoreForm({ ...choreForm, dueWeekday: Number(event.target.value) })}>{weekdays.map((day) => <option key={day.id} value={day.id}>{day.name}</option>)}</select></label>}
                </div>
                {choreForm.repeatEveryWeeks && <label className="toggle-row"><input type="checkbox" checked={Boolean(choreForm.onlyOnDueDay)} onChange={(event) => setChoreForm({ ...choreForm, onlyOnDueDay: event.target.checked })} /><span>Kan bare gjøres på fristdagen<small>Skjul oppgaven de andre dagene</small></span></label>}
              </>
            )}
            <fieldset className="child-access">
              <legend>Tilgjengelig på disse dagene</legend>
              {weekdays.map((day) => (
                <label className="access-option" key={day.id}>
                  <input type="checkbox" checked={choreForm.availableWeekdays?.includes(day.id) ?? true} onChange={(event) => {
                    const current = choreForm.availableWeekdays ?? weekdays.map((item) => item.id);
                    const next = event.target.checked ? [...current, day.id].sort((a, b) => a - b) : current.filter((id) => id !== day.id);
                    setChoreForm({ ...choreForm, availableWeekdays: next.length === weekdays.length ? undefined : next });
                  }} />
                  <span>{day.name}</span>
                </label>
              ))}
            </fieldset>
            {choreForm.availableWeekdays?.length === 0 && <small>Velg minst én dag.</small>}
            {choreForm.repeatEveryWeeks && choreForm.onlyOnDueDay && choreForm.availableWeekdays && choreForm.dueWeekday && !choreForm.availableWeekdays.includes(choreForm.dueWeekday) && (
              <small>Fristdagen må være valgt blant de tilgjengelige dagene når oppgaven bare kan gjøres på fristdagen.</small>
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
            <Button type="submit" className="full-button" disabled={choreForm.availableWeekdays?.length === 0 || Boolean(choreForm.repeatEveryWeeks && choreForm.onlyOnDueDay && choreForm.availableWeekdays && choreForm.dueWeekday && !choreForm.availableWeekdays.includes(choreForm.dueWeekday))}>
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
      {dialog === "parent-profile" && (
        <Modal title={parentProfileIsFirstLogin ? "Velkommen til Husvenn" : "Rediger foreldreprofil"} onClose={closeParentProfile}>
          <form className="form-stack" onSubmit={(event) => void saveParentProfile(event)}>
            {parentProfileIsFirstLogin && <p>Hva skal familien kalle deg? Du kan endre navnet senere under Brukere.</p>}
            <label>Ditt navn<input required autoFocus maxLength={80} value={parentNameDraft} onChange={(event) => setParentNameDraft(event.target.value)} /></label>
            <Button type="submit" className="full-button"><Pencil size={17} /> Lagre navn</Button>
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
            <p>La barnet skanne koden med kameraet, eller kopier lenken og åpne den på barnets enhet. Den kan brukes én gang og utløper etter fem minutter.</p>
            <div className="form-stack full-button"><label>Innloggingslenke<input readOnly value={childLoginUrl} /></label></div>
            <Button className="full-button" onClick={() => void copyChildLoginUrl()}><Copy size={17} /> Kopier lenke</Button>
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
                <Button className="full-button" onClick={() => void copyParentInviteCode()}><Copy size={17} /> Kopier kode</Button>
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

export default App;
