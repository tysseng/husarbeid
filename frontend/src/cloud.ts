import { getApp, getApps, initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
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

export function watchUser(callback: (user: User | null) => void): () => void {
  if (!auth) return () => undefined;
  return onAuthStateChanged(auth, callback);
}

export async function signInParent(): Promise<void> {
  if (!auth) throw new Error("Firebase er ikke konfigurert.");
  await signInWithPopup(auth, new GoogleAuthProvider());
}

export async function signOutParent(): Promise<void> {
  if (auth) await signOut(auth);
}

async function request(path: string, method: "GET" | "PUT" | "POST", payload?: unknown) {
  if (!apiUrl || !auth?.currentUser) throw new Error("Logg inn for å bruke skylagring.");
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(payload ? { "Content-Type": "application/json" } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  if (!response.ok) throw new Error(`Skylagring feilet (${response.status}).`);
  return response.status === 204 ? null : response.json();
}

export async function loadFamily(): Promise<FamilyState | null> {
  const result = await request("/api/state", "GET") as { state: FamilyState | null };
  return result.state;
}

export async function saveFamily(state: FamilyState): Promise<void> {
  await request("/api/state", "PUT", state);
}

export async function generateChoreImage(title: string, description: string): Promise<string> {
  const result = await request("/api/images/chore", "POST", { title, description }) as { imageUrl: string };
  return result.imageUrl;
}

export async function loadCompletionImage(imageUrl: string): Promise<string> {
  if (!imageUrl.startsWith("private-completion:")) return imageUrl;
  if (!apiUrl || !auth?.currentUser) throw new Error("Logg inn for å vise bildet.");
  const completionId = imageUrl.slice("private-completion:".length);
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(`${apiUrl}/api/images/completion/${encodeURIComponent(completionId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Bildet kunne ikke hentes (${response.status}).`);
  return URL.createObjectURL(await response.blob());
}

export async function uploadCompletionImage(dataUrl: string, completionId: string): Promise<string> {
  const result = await request("/api/images/completion", "POST", { dataUrl, completionId }) as { imageUrl: string };
  return result.imageUrl;
}
