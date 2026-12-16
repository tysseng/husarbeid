import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onRequest } from "firebase-functions/v2/https";
import { defineString } from "firebase-functions/params";
import { GoogleAuth } from "google-auth-library";

const runtimeServiceAccount = defineString("FUNCTIONS_SERVICE_ACCOUNT");
const storageBucketName = defineString("HUSVENN_STORAGE_BUCKET");

if (!getApps().length) initializeApp();

declare global {
  namespace Express {
    interface Request {
      uid?: string;
      familyUid?: string;
      accountRole?: "parent" | "child";
      childId?: string;
    }
  }
}

const app = express();
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? "http://localhost:5173,http://localhost:4173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error("Origin is not allowed."));
  },
  methods: ["GET", "PUT", "POST", "OPTIONS"],
  allowedHeaders: ["Authorization", "Content-Type"],
}));
app.use(express.json({ limit: "4.2mb" }));

function requireParent(req: Request, res: Response, next: NextFunction) {
  const authorization = req.header("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  void getAuth().verifyIdToken(token, true)
    .then((decoded) => {
      if (decoded.role === "child") {
        res.status(403).json({ error: "Parent access is required." });
        return;
      }
      req.uid = decoded.uid;
      req.familyUid = decoded.uid;
      req.accountRole = "parent";
      next();
    })
    .catch(() => res.status(401).json({ error: "Invalid authentication token." }));
}

function requireFamilyAccess(req: Request, res: Response, next: NextFunction) {
  const authorization = req.header("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }
  void getAuth().verifyIdToken(token, true)
    .then((decoded) => {
      if (decoded.role !== "child") {
        req.uid = decoded.uid;
        req.familyUid = decoded.uid;
        req.accountRole = "parent";
        next();
        return;
      }
      const familyUid = typeof decoded.familyUid === "string" ? decoded.familyUid : "";
      const childId = typeof decoded.childId === "string" ? decoded.childId : "";
      if (!familyUid || !childId) {
        res.status(403).json({ error: "Child account is not linked to a family." });
        return;
      }
      void getFirestore().collection("families").doc(familyUid).get()
        .then((snapshot) => {
          const children = snapshot.get("state.children");
          const child = Array.isArray(children)
            ? children.find((entry) => entry?.id === childId && entry?.authUid === decoded.uid)
            : undefined;
          if (!child) {
            res.status(403).json({ error: "Child account is no longer linked to this family." });
            return;
          }
          req.uid = decoded.uid;
          req.familyUid = familyUid;
          req.accountRole = "child";
          req.childId = childId;
          next();
        })
        .catch(next);
    })
    .catch(() => res.status(401).json({ error: "Invalid authentication token." }));
}

function getFamilyUid(req: Request, res: Response): string | undefined {
  if (!req.familyUid) {
    res.status(401).json({ error: "Authentication required." });
    return undefined;
  }
  return req.familyUid;
}

function isFamilyState(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const state = value as Record<string, unknown>;
  return ["children", "chores", "completions", "routines", "routineChecks"].every(
    (key) => Array.isArray(state[key]) && (state[key] as unknown[]).length <= 500,
  ) && typeof state.periodStartedAt === "string"
    && ["sage", "ocean", "berry"].includes(String(state.theme));
}

function getChildState(state: Record<string, unknown>, childId: string): Record<string, unknown> {
  return {
    ...state,
    children: (state.children as Array<Record<string, unknown>>).filter((child) => child.id === childId),
    chores: (state.chores as Array<Record<string, unknown>>)
      .filter((chore) => {
        const assignedChildIds = Array.isArray(chore.assignedChildIds) ? chore.assignedChildIds : [];
        return assignedChildIds.length === 0 || assignedChildIds.includes(childId);
      })
      .map((chore) => ({ ...chore, assignedChildIds: [childId] })),
    completions: (state.completions as Array<Record<string, unknown>>).filter((item) => item.childId === childId),
    routineChecks: (state.routineChecks as Array<Record<string, unknown>>).filter((item) => item.childId === childId),
  };
}

function updateChildState(
  current: Record<string, unknown>,
  incoming: Record<string, unknown>,
  childId: string,
): Record<string, unknown> | null {
  const currentCompletions = current.completions as Array<Record<string, unknown>>;
  const incomingCompletions = incoming.completions as Array<Record<string, unknown>>;
  const currentChecks = current.routineChecks as Array<Record<string, unknown>>;
  const incomingChecks = incoming.routineChecks as Array<Record<string, unknown>>;
  const ownCompletions = currentCompletions.filter((item) => item.childId === childId);
  const ownChecks = currentChecks.filter((item) => item.childId === childId);
  const completionMap = new Map(incomingCompletions.map((item) => [item.id, item]));
  const checkMap = new Map(incomingChecks.map((item) => [`${item.routineId}:${item.date}`, item]));
  const chores = current.chores as Array<Record<string, unknown>>;
  const routines = current.routines as Array<Record<string, unknown>>;

  if (completionMap.size !== incomingCompletions.length || checkMap.size !== incomingChecks.length) return null;
  if (incomingCompletions.some((item) => item.childId !== childId) || incomingChecks.some((item) => item.childId !== childId)) return null;
  if (ownCompletions.some((item) => !completionMap.has(item.id))) return null;
  if (ownChecks.some((item) => !checkMap.has(`${item.routineId}:${item.date}`))) return null;

  const existingCompletionIds = new Set(ownCompletions.map((item) => item.id));
  const allCompletionIds = new Set(currentCompletions.map((item) => item.id));
  for (const item of incomingCompletions) {
    if (existingCompletionIds.has(String(item.id))) continue;
    const chore = chores.find((entry) => entry.id === item.choreId);
    const completedAt = Date.parse(String(item.completedAt));
    const assignedChildIds = Array.isArray(chore?.assignedChildIds) ? chore.assignedChildIds : [];
    if (
      !chore
      || (assignedChildIds.length > 0 && !assignedChildIds.includes(childId))
      || typeof item.id !== "string"
      || !/^[A-Za-z0-9_-]{1,100}$/.test(item.id)
      || allCompletionIds.has(item.id)
      || !Number.isFinite(completedAt)
      || completedAt > Date.now()
      || item.paid !== false
      || (item.status !== undefined && item.status !== "pending")
      || (chore.requiresPhoto === true && item.photoUrl !== `private-completion:${childId}:${item.id}`)
      || (item.photoUrl !== undefined && item.photoUrl !== `private-completion:${childId}:${item.id}`)
    ) return null;
  }

  const existingCheckKeys = new Set(ownChecks.map((item) => `${item.routineId}:${item.date}`));
  for (const item of incomingChecks) {
    const date = typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
      ? new Date(`${item.date}T12:00:00Z`)
      : null;
    if (
      !date
      || Number.isNaN(date.getTime())
      || date.toISOString().slice(0, 10) !== item.date
      || date.getTime() > Date.now()
      || typeof item.done !== "boolean"
    ) return null;
    const key = `${item.routineId}:${item.date}`;
    if (!existingCheckKeys.has(key)) {
      const routine = routines.find((entry) => entry.id === item.routineId);
      const weekday = date.getUTCDay() || 7;
      if (!routine || !Array.isArray(routine.weekdays) || !routine.weekdays.includes(weekday)) return null;
    } else {
      const old = ownChecks.find((entry) => `${entry.routineId}:${entry.date}` === key);
      if (old && (old.childId !== item.childId || old.routineId !== item.routineId || old.date !== item.date)) return null;
    }
  }

  return {
    ...current,
    completions: [
      ...currentCompletions.filter((item) => item.childId !== childId),
      ...ownCompletions,
      ...incomingCompletions.filter((item) => !existingCompletionIds.has(String(item.id))),
    ],
    routineChecks: [
      ...currentChecks.filter((item) => item.childId !== childId),
      ...incomingChecks,
    ],
  };
}

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.get("/api/state", requireFamilyAccess, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  try {
    const snapshot = await getFirestore().collection("families").doc(uid).get();
    const state = snapshot.exists ? snapshot.get("state") : null;
    if (req.accountRole === "child" && !isFamilyState(state)) {
      res.status(409).json({ error: "Family state is unavailable." });
      return;
    }
    res.json({
      state: req.accountRole === "child" && isFamilyState(state)
        ? getChildState(state, req.childId!)
        : state,
    });
  } catch (error) {
    next(error);
  }
});

app.put("/api/state", requireFamilyAccess, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  if (Buffer.byteLength(JSON.stringify(req.body)) > 900_000) {
    res.status(413).json({ error: "Family state is too large." });
    return;
  }
  if (!isFamilyState(req.body)) {
    res.status(400).json({ error: "Invalid family state." });
    return;
  }
  try {
    if (req.accountRole === "child") {
      const familyRef = getFirestore().collection("families").doc(uid);
      const updateError = await getFirestore().runTransaction(async (transaction) => {
        const snapshot = await transaction.get(familyRef);
        const current = snapshot.get("state");
        if (!isFamilyState(current)) return "unavailable";
        const updated = updateChildState(current, req.body, req.childId!);
        if (!updated) return "forbidden";
        transaction.set(familyRef, { state: updated, updatedAt: new Date().toISOString() });
        return null;
      });
      if (updateError === "unavailable") {
        res.status(409).json({ error: "Family state is unavailable." });
        return;
      }
      if (updateError === "forbidden") {
        res.status(403).json({ error: "Child changes are not allowed." });
        return;
      }
      res.status(204).end();
      return;
    }
    await getFirestore().collection("families").doc(uid).set({
      state: req.body,
      updatedAt: new Date().toISOString(),
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/children", requireParent, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 80) : "";
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const requestedChildId = typeof req.body?.childId === "string" ? req.body.childId : "";
  if (!name || !email || password.length < 6) {
    res.status(400).json({ error: "Barnets navn, e-post og et passord på minst 6 tegn kreves." });
    return;
  }
  const palette = ["#e8a180", "#82a9a0", "#a38aba", "#e1bc68"];
  const emojis = ["🌼", "🦊", "🐻", "🐸"];
  let childUid: string | undefined;
  try {
    const familyRef = getFirestore().collection("families").doc(uid);
    const snapshot = await familyRef.get();
    const current = snapshot.get("state");
    const state = isFamilyState(current)
      ? current
      : {
        children: [],
        chores: [],
        completions: [],
        routines: [],
        routineChecks: [],
        periodStartedAt: new Date().toISOString(),
        theme: "sage",
      };
    const children = state.children as Array<Record<string, unknown>>;
    if (children.some((child) => typeof child.email === "string" && child.email.toLowerCase() === email)) {
      res.status(409).json({ error: "E-postadressen er allerede brukt i familien." });
      return;
    }
    const existingChild = requestedChildId
      ? children.find((child) => child.id === requestedChildId && !child.authUid)
      : undefined;
    if (requestedChildId && !existingChild) {
      res.status(409).json({ error: "Barnet finnes ikke eller har allerede en konto." });
      return;
    }
    const childId = existingChild ? String(existingChild.id) : randomUUID();
    const user = await getAuth().createUser({ email, password, displayName: name });
    childUid = user.uid;
    await getAuth().setCustomUserClaims(childUid, {
      role: "child",
      familyUid: uid,
      childId,
    });
    const child = existingChild
      ? { ...existingChild, name, email, authUid: childUid, role: "child" }
      : {
        id: childId,
        name,
        email,
        authUid: childUid,
        color: palette[children.length % palette.length],
        emoji: emojis[children.length % emojis.length],
        role: "child",
      };
    const updatedChildren = existingChild
      ? children.map((entry) => entry.id === childId ? child : entry)
      : [...children, child];
    const updatedState = { ...state, children: updatedChildren };
    await familyRef.set({ state: updatedState, updatedAt: new Date().toISOString() });
    res.status(201).json({ state: updatedState });
  } catch (error) {
    if (childUid) await getAuth().deleteUser(childUid).catch((cleanupError: unknown) => {
      console.error("Could not clean up an incomplete child account.", cleanupError);
    });
    const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
      ? error.code
      : "";
    if (code === "auth/email-already-exists") {
      res.status(409).json({ error: "E-postadressen er allerede knyttet til en konto." });
      return;
    }
    if (code === "auth/invalid-email" || code === "auth/invalid-password") {
      res.status(400).json({ error: "E-postadressen eller passordet er ugyldig." });
      return;
    }
    next(error);
  }
});

app.post("/api/children/:childId/logout", requireParent, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  try {
    const snapshot = await getFirestore().collection("families").doc(uid).get();
    const children = snapshot.get("state.children");
    const child = Array.isArray(children)
      ? children.find((entry) => entry?.id === req.params.childId && typeof entry.authUid === "string")
      : undefined;
    if (!child) {
      res.status(404).json({ error: "Barnet har ingen tilknyttet konto." });
      return;
    }
    await getAuth().revokeRefreshTokens(child.authUid);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/images/completion", requireFamilyAccess, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  const dataUrl = typeof req.body?.dataUrl === "string" ? req.body.dataUrl : "";
  const completionId = typeof req.body?.completionId === "string" ? req.body.completionId : "";
  const childId = req.accountRole === "child"
    ? req.childId!
    : typeof req.body?.childId === "string" ? req.body.childId : "";
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(completionId)) {
    res.status(400).json({ error: "Gyldig bilde-ID kreves." });
    return;
  }
  if (!childId || (req.accountRole === "child" && childId !== req.childId)) {
    res.status(403).json({ error: "Barnets konto kan bare laste opp egne bilder." });
    return;
  }
  const match = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl);
  if (!match) {
    res.status(400).json({ error: "Gyldig bilde-Data-URL kreves." });
    return;
  }
  try {
    const image = Buffer.from(match[1], "base64");
    if (image.length > 3_000_000) {
      res.status(413).json({ error: "Bildet er for stort." });
      return;
    }
    const bucket = getStorage().bucket(storageBucketName.value());
    const file = bucket.file(`completion-images/${uid}/${childId}/${completionId}.jpg`);
    await file.save(image, {
      contentType: "image/jpeg",
      resumable: false,
    });
    res.status(201).json({ imageUrl: `private-completion:${childId}:${completionId}` });
  } catch (error) {
    next(error);
  }
});

app.get("/api/images/completion/:childId/:completionId", requireFamilyAccess, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  const { childId, completionId } = req.params;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(childId) || !/^[A-Za-z0-9_-]{1,100}$/.test(completionId)) {
    res.status(400).json({ error: "Gyldig bilde-ID kreves." });
    return;
  }
  if (req.accountRole === "child" && childId !== req.childId) {
    res.status(403).json({ error: "Barnets konto kan bare vise egne bilder." });
    return;
  }
  try {
    const file = getStorage().bucket(storageBucketName.value()).file(`completion-images/${uid}/${childId}/${completionId}.jpg`);
    const [exists] = await file.exists();
    if (!exists) {
      res.status(404).json({ error: "Image not found." });
      return;
    }
    const [image] = await file.download();
    res.set("Cache-Control", "private, no-store");
    res.set("X-Content-Type-Options", "nosniff");
    res.type("image/jpeg").send(image);
  } catch (error) {
    next(error);
  }
});

app.get("/api/images/completion/:completionId", requireParent, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  const { completionId } = req.params;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(completionId)) {
    res.status(400).json({ error: "Gyldig bilde-ID kreves." });
    return;
  }
  try {
    const file = getStorage().bucket(storageBucketName.value()).file(`completion-images/${uid}/${completionId}.jpg`);
    const [exists] = await file.exists();
    if (!exists) {
      res.status(404).json({ error: "Image not found." });
      return;
    }
    const [image] = await file.download();
    res.set("Cache-Control", "private, no-store");
    res.set("X-Content-Type-Options", "nosniff");
    res.type("image/jpeg").send(image);
  } catch (error) {
    next(error);
  }
});

app.post("/api/images/chore", requireParent, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 100) : "";
  const description = typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 250) : "";
  if (!title) {
    res.status(400).json({ error: "A chore title is required." });
    return;
  }
  try {
    const projectId = process.env.GCLOUD_PROJECT;
    if (!projectId) throw new Error("Missing Google Cloud project configuration.");
    const location = process.env.VERTEX_AI_LOCATION ?? "europe-west4";
    const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
    const client = await auth.getClient();
    const endpoint = `https://${location}-aiplatform.googleapis.com/v1/projects/${projectId}/locations/${location}/publishers/google/models/imagen-3.0-generate-002:predict`;
    const response = await client.request<{
      predictions?: Array<{ bytesBase64Encoded?: string; mimeType?: string }>;
    }>({
      url: endpoint,
      method: "POST",
      data: {
        instances: [{ prompt: `A warm, playful, simple children's book illustration for a family chore called "${title}". ${description}. No text, no letters, square composition, soft natural colors.` }],
        parameters: { sampleCount: 1, aspectRatio: "1:1", personGeneration: "dont_allow" },
      },
    });
    const prediction = response.data.predictions?.[0];
    if (!prediction?.bytesBase64Encoded) throw new Error("Image model returned no image.");
    const image = Buffer.from(prediction.bytesBase64Encoded, "base64");
    const bucket = getStorage().bucket(storageBucketName.value());
    const file = bucket.file(`chore-images/${uid}/${randomUUID()}.png`);
    const downloadToken = randomUUID();
    await file.save(image, {
      contentType: prediction.mimeType ?? "image/png",
      metadata: { metadata: { firebaseStorageDownloadTokens: downloadToken } },
    });
    const imageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(file.name)}?alt=media&token=${downloadToken}`;
    res.status(201).json({ imageUrl });
  } catch (error) {
    next(error);
  }
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Husvenn API request failed.", error);
  if (error instanceof Error && error.message === "Origin is not allowed.") {
    res.status(403).json({ error: "Origin is not allowed." });
    return;
  }
  res.status(500).json({ error: "The server could not complete the request." });
});

export const api = onRequest({
  region: "europe-west1",
  maxInstances: 1,
  serviceAccount: runtimeServiceAccount,
}, app);
