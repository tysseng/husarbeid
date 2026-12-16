import { getApp, getApps, initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type IdTokenResult,
  type User,
} from "firebase/auth";
import type { FamilyState } from "./types";

const apiUrl = import.meta.env.VITE_API_URL?.replace(/\/$/, "");
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const cloudEnabled = Boolean(
  apiUrl && Object.values(firebaseConfig).every(Boolean),
);

const auth = cloudEnabled
  ? getAuth(getApps().length ? getApp() : initializeApp(firebaseConfig))
  : null;
const authPersistence = auth ? setPersistence(auth, browserLocalPersistence) : Promise.resolve();

export interface AccountInfo {
  role: "parent" | "child";
  childId?: string;
  familyUid?: string;
}

export function watchUser(callback: (user: User | null) => void): () => void {
  if (!auth) return () => undefined;
  return onAuthStateChanged(auth, callback);
}

export async function getAccountInfo(user: User): Promise<AccountInfo> {
  const tokenResult: IdTokenResult = await user.getIdTokenResult();
  if (tokenResult.claims.role === "child" && typeof tokenResult.claims.childId === "string") {
    return { role: "child", childId: tokenResult.claims.childId };
  }
  return {
    role: "parent",
    familyUid: typeof tokenResult.claims.familyUid === "string" ? tokenResult.claims.familyUid : undefined,
  };
}

export async function signInParent(): Promise<void> {
  if (!auth) throw new Error("Firebase er ikke konfigurert.");
  await authPersistence;
  await signInWithPopup(auth, new GoogleAuthProvider());
}

export async function signInChild(email: string, password: string): Promise<void> {
  if (!auth) throw new Error("Firebase er ikke konfigurert.");
  await authPersistence;
  await signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function createChildLoginLink(childId: string): Promise<{ token: string; familyUid: string }> {
  const result = await request(`/api/children/${encodeURIComponent(childId)}/login-link`, "POST") as {
    token: string;
    familyUid: string;
  };
  return result;
}

export async function redeemChildLoginLink(familyUid: string, childId: string, token: string): Promise<void> {
  if (!apiUrl || !auth) throw new Error("Firebase er ikke konfigurert.");
  const response = await fetch(`${apiUrl}/api/children/login-link/redeem`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ familyUid, childId, token }),
  });
  if (!response.ok) {
    const result = await response.json() as { error?: unknown };
    throw new Error(typeof result.error === "string" ? result.error : `QR-innlogging feilet (${response.status}).`);
  }
  const result = await response.json() as { customToken: string };
  await authPersistence;
  await signInWithCustomToken(auth, result.customToken);
}

export async function signOutParent(): Promise<void> {
  if (auth) await signOut(auth);
}

export async function updateParentName(user: User, name: string): Promise<void> {
  await updateProfile(user, { displayName: name });
}

async function request(path: string, method: "GET" | "PUT" | "POST", payload?: unknown, signal?: AbortSignal) {
  if (!apiUrl || !auth?.currentUser) throw new Error("Logg inn for å bruke skylagring.");
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(`${apiUrl}${path}`, {
    method,
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(payload ? { "Content-Type": "application/json" } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  if (!response.ok) {
    const result = await response.json() as { error?: unknown };
    throw new Error(typeof result.error === "string" ? result.error : `Skylagring feilet (${response.status}).`);
  }
  return response.status === 204 ? null : response.json();
}

export async function loadFamily(signal?: AbortSignal): Promise<FamilyState | null> {
  const result = await request("/api/state", "GET", undefined, signal) as { state: FamilyState | null };
  return result.state;
}

export async function saveFamily(state: FamilyState): Promise<void> {
  await request("/api/state", "PUT", state);
}

export async function createChildAccount(name: string, email: string, password: string, childId?: string): Promise<FamilyState> {
  const result = await request("/api/children", "POST", { name, email, password, childId }) as { state: FamilyState };
  return result.state;
}

export async function createParentInvite(): Promise<string> {
  const result = await request("/api/parent-invites", "POST") as { code: string };
  return result.code;
}

export async function joinFamily(code: string): Promise<void> {
  await request("/api/parent-invites/join", "POST", { code });
}

export async function logoutChildSession(childId: string): Promise<void> {
  await request(`/api/children/${encodeURIComponent(childId)}/logout`, "POST");
}

export async function generateChoreImage(title: string, description: string): Promise<string> {
  const result = await request("/api/images/chore", "POST", { title, description }) as { imageUrl: string };
  return result.imageUrl;
}

export async function loadCompletionImage(imageUrl: string): Promise<string> {
  if (!imageUrl.startsWith("private-completion:")) return imageUrl;
  if (!apiUrl || !auth?.currentUser) throw new Error("Logg inn for å vise bildet.");
  const imageId = imageUrl.slice("private-completion:".length);
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(`${apiUrl}/api/images/completion/${imageId.split(":").map(encodeURIComponent).join("/")}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Bildet kunne ikke hentes (${response.status}).`);
  return URL.createObjectURL(await response.blob());
}

export async function uploadCompletionImage(dataUrl: string, completionId: string, childId: string): Promise<string> {
  const result = await request("/api/images/completion", "POST", { dataUrl, completionId, childId }) as { imageUrl: string };
  return result.imageUrl;
}
