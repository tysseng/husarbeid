import { createHash, randomBytes, randomUUID } from "node:crypto";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { getStorage } from "firebase-admin/storage";
import { onRequest } from "firebase-functions/v2/https";
import { defineString } from "firebase-functions/params";
import { GoogleAuth } from "google-auth-library";
import { choreImageRequest, deleteQueuedChoreImages, generatedChoreImage, prepareArchivedChoreImages, type ImageGenerationResponse } from "./choreImages";
import { newPayouts } from "./payouts";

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
      authProvider?: string;
    }
  }
}

const app = express();
const imageGenerationDailyLimit = 20;
const imageGenerationMonthlyLimit = 160;
const imageGenerationPerMinuteLimit = 3;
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
      req.familyUid = typeof decoded.familyUid === "string" ? decoded.familyUid : decoded.uid;
      req.accountRole = "parent";
      req.authProvider = decoded.firebase?.sign_in_provider;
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
        req.familyUid = typeof decoded.familyUid === "string" ? decoded.familyUid : decoded.uid;
        req.accountRole = "parent";
        req.authProvider = decoded.firebase?.sign_in_provider;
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

function getChildLoginLinkRef(familyUid: string, childId: string) {
  const id = createHash("sha256").update(`${familyUid}:${childId}`).digest("hex");
  return getFirestore().collection("childLoginLinks").doc(id);
}

function payoutNotifications(familyUid: string, childId: string) {
  const id = createHash("sha256").update(JSON.stringify([familyUid, childId])).digest("hex");
  return getFirestore().collection("payoutNotifications").doc(id).collection("items");
}

function isFamilyState(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const state = value as Record<string, unknown>;
  return ["children", "chores", "completions", "routines", "routineChecks"].every(
    (key) => Array.isArray(state[key]) && (state[key] as unknown[]).length <= 500,
  ) && typeof state.periodStartedAt === "string"
    && ["sage", "ocean", "berry"].includes(String(state.theme));
}

function isEmptyFamilyState(value: unknown): boolean {
  return isFamilyState(value)
    && ["children", "chores", "completions", "routines", "routineChecks"]
      .every((key) => (value[key] as unknown[]).length === 0);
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

app.post("/api/parent-invites", requireParent, async (req, res, next) => {
  const familyUid = getFamilyUid(req, res);
  if (!familyUid || !req.uid) return;
  const code = randomBytes(24).toString("base64url");
  const codeHash = createHash("sha256").update(code).digest("hex");
  try {
    await getFirestore().collection("parentInvites").doc(codeHash).create({
      familyUid,
      createdBy: req.uid,
      createdAt: Date.now(),
      expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    res.status(201).json({ code });
  } catch (error) {
    next(error);
  }
});

app.post("/api/parent-invites/join", requireParent, async (req, res, next) => {
  const uid = req.uid;
  const currentFamilyUid = getFamilyUid(req, res);
  const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
  if (!uid || !currentFamilyUid) return;
  if (req.authProvider !== "google.com") {
    res.status(403).json({ error: "Logg inn med Google for å bli med i en familie." });
    return;
  }
  if (currentFamilyUid !== uid) {
    res.status(409).json({ error: "Denne foreldrekontoen er allerede knyttet til en familie." });
    return;
  }
  if (!code || code.length > 64) {
    res.status(400).json({ error: "Skriv inn en gyldig invitasjonskode." });
    return;
  }

  const firestore = getFirestore();
  const inviteRef = firestore.collection("parentInvites")
    .doc(createHash("sha256").update(code).digest("hex"));
  const ownFamilyRef = firestore.collection("families").doc(uid);
  try {
    const result = await firestore.runTransaction(async (transaction) => {
      const [inviteSnapshot, ownFamilySnapshot] = await Promise.all([
        transaction.get(inviteRef),
        transaction.get(ownFamilyRef),
      ]);
      if (!inviteSnapshot.exists) return { error: "invalid" as const };
      const invite = inviteSnapshot.data();
      if (typeof invite?.familyUid !== "string" || typeof invite.expiresAt !== "number"
        || invite.expiresAt <= Date.now()) {
        return { error: "expired" as const };
      }
      if (invite.familyUid === uid) return { error: "same-family" as const };
      if (typeof invite.joinedBy === "string" && invite.joinedBy !== uid) {
        return { error: "used" as const };
      }
      const ownState = ownFamilySnapshot.get("state");
      if (ownState !== undefined && !isEmptyFamilyState(ownState)) {
        return { error: "has-data" as const };
      }
      transaction.set(inviteRef, { joinedBy: uid, joinedAt: Date.now() }, { merge: true });
      return { familyUid: invite.familyUid };
    });
    if ("error" in result && result.error) {
      const responses = {
        invalid: [404, "Invitasjonskoden finnes ikke."],
        expired: [410, "Invitasjonskoden er utløpt."],
        "same-family": [409, "Du er allerede i denne familien."],
        used: [409, "Invitasjonskoden er allerede brukt."],
        "has-data": [409, "Denne kontoen har allerede familiedata og kan ikke flyttes automatisk."],
      } as const;
      const [status, error] = responses[result.error];
      res.status(status).json({ error });
      return;
    }

    const auth = getAuth();
    const user = await auth.getUser(uid);
    await auth.setCustomUserClaims(uid, {
      ...user.customClaims,
      role: "parent",
      familyUid: result.familyUid,
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/parent-family/leave", requireParent, async (req, res, next) => {
  const uid = req.uid;
  const currentFamilyUid = getFamilyUid(req, res);
  if (!uid || !currentFamilyUid) return;
  if (currentFamilyUid === uid) {
    res.status(409).json({ error: "Denne kontoen er ikke koblet til en annen familie." });
    return;
  }

  try {
    const auth = getAuth();
    const user = await auth.getUser(uid);
    if (user.customClaims?.familyUid !== currentFamilyUid) {
      res.status(409).json({ error: "Familietilknytningen er allerede endret. Oppdater kontoen og prøv igjen." });
      return;
    }
    await auth.setCustomUserClaims(uid, {
      ...user.customClaims,
      role: "parent",
      familyUid: uid,
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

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

app.get("/api/payout-notifications", requireFamilyAccess, async (req, res, next) => {
  if (req.accountRole !== "child" || !req.familyUid || !req.childId) {
    res.status(403).json({ error: "Child access is required." });
    return;
  }
  try {
    const snapshot = await payoutNotifications(req.familyUid, req.childId).where("read", "==", false).get();
    res.json({ notifications: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/payout-notifications/:id/read", requireFamilyAccess, async (req, res, next) => {
  if (req.accountRole !== "child" || !req.familyUid || !req.childId) {
    res.status(403).json({ error: "Child access is required." });
    return;
  }
  if (!/^[a-f0-9]{64}$/.test(req.params.id)) {
    res.status(400).json({ error: "Invalid notification." });
    return;
  }
  try {
    const ref = payoutNotifications(req.familyUid, req.childId).doc(req.params.id);
    await ref.update({ read: true });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.put("/api/push-token", requireFamilyAccess, async (req, res, next) => {
  if (req.accountRole !== "child" || !req.uid || !req.familyUid || !req.childId) {
    res.status(403).json({ error: "Child access is required." });
    return;
  }
  const token = req.body?.token;
  if (typeof token !== "string" || token.length < 20 || token.length > 4096) {
    res.status(400).json({ error: "Invalid push token." });
    return;
  }
  try {
    const id = createHash("sha256").update(token).digest("hex");
    await getFirestore().collection("pushTokens").doc(id).set({
      token, childUid: req.uid, familyUid: req.familyUid, childId: req.childId,
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

async function sendPayoutPush(childUid: string, familyUid: string, childId: string) {
  const tokens = await getFirestore().collection("pushTokens").where("childUid", "==", childUid).get();
  for (const doc of tokens.docs) {
    const data = doc.data();
    if (data.familyUid !== familyUid || data.childId !== childId || typeof data.token !== "string") continue;
    try {
      await getMessaging().send({
        token: data.token,
        data: { title: "Husvenn", body: "Oppgavene dine er markert som utbetalt!" },
        webpush: { headers: { TTL: "86400" } },
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") {
        await getFirestore().runTransaction(async (transaction) => {
          const current = await transaction.get(doc.ref);
          if (current.get("childUid") === childUid && current.get("familyUid") === familyUid
            && current.get("childId") === childId && current.get("token") === data.token) {
            transaction.delete(doc.ref);
          }
        });
      } else {
        console.error("Could not send payout push notification.", error);
      }
    }
  }
}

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
        transaction.set(familyRef, { state: updated, updatedAt: new Date().toISOString() }, { merge: true });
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
    const db = getFirestore();
    const familyRef = db.collection("families").doc(uid);
    const { payouts, pendingImages } = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(familyRef);
      const current = snapshot.get("state");
      const candidates = isFamilyState(current) ? newPayouts(current, req.body) : [];
      const prepared = prepareArchivedChoreImages(
        isFamilyState(current) ? current : undefined,
        req.body,
        uid,
        storageBucketName.value(),
        snapshot.get("pendingChoreImageDeletions"),
      );
      const refs = candidates.map((payout) => payoutNotifications(uid, payout.childId).doc(payout.id));
      const existing = await Promise.all(refs.map((ref) => transaction.get(ref)));
      const created = candidates.filter((_payout, index) => !existing[index].exists);
      candidates.forEach((payout, index) => {
        if (!existing[index].exists) {
          transaction.create(refs[index], { paidAt: payout.paidAt, count: payout.count, read: false });
        }
      });
      transaction.set(familyRef, {
        state: prepared.state,
        pendingChoreImageDeletions: prepared.pending,
        updatedAt: new Date().toISOString(),
      }, { merge: true });
      return { payouts: created, pendingImages: prepared.pending };
    });
    for (const payout of payouts) {
      if (!payout.childUid) continue;
      try {
        await sendPayoutPush(payout.childUid, uid, payout.childId);
      } catch (error) {
        console.error("Could not process payout push notification.", error);
      }
    }
    await deleteQueuedChoreImages(
      pendingImages,
      (path) => getStorage().bucket(storageBucketName.value()).file(path).delete({ ignoreNotFound: true }),
      (deleted) => db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(familyRef);
        const pending = snapshot.get("pendingChoreImageDeletions");
        if (!Array.isArray(pending)) return;
        transaction.update(familyRef, {
          pendingChoreImageDeletions: pending.filter((path: unknown) => typeof path !== "string" || !deleted.includes(path)),
        });
      }),
    );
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
    await getChildLoginLinkRef(uid, req.params.childId).delete();
    const tokens = await getFirestore().collection("pushTokens").where("childUid", "==", child.authUid).get();
    await Promise.all(tokens.docs.map((doc) => doc.ref.delete()));
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/children/:childId/login-link", requireParent, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  const childId = req.params.childId;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(childId)) {
    res.status(400).json({ error: "Gyldig barnekonto kreves." });
    return;
  }
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = Date.now() + 5 * 60 * 1000;
  const familyRef = getFirestore().collection("families").doc(uid);
  const linkRef = getChildLoginLinkRef(uid, childId);

  try {
    const created = await getFirestore().runTransaction(async (transaction) => {
      const familySnapshot = await transaction.get(familyRef);
      const children = familySnapshot.get("state.children");
      const child = Array.isArray(children)
        ? children.find((entry) => entry?.id === childId && typeof entry.authUid === "string")
        : undefined;
      if (!child) return false;
      transaction.set(linkRef, {
        familyUid: uid,
        childId,
        authUid: child.authUid,
        tokenHash,
        expiresAt,
      });
      return true;
    });
    if (!created) {
      res.status(404).json({ error: "Barnet har ingen tilknyttet konto." });
      return;
    }
    res.set("Cache-Control", "no-store").json({ token, familyUid: uid, expiresAt });
  } catch (error) {
    next(error);
  }
});

app.post("/api/children/login-link/redeem", async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const familyUid = typeof req.body?.familyUid === "string" ? req.body.familyUid : "";
  const childId = typeof req.body?.childId === "string" ? req.body.childId : "";
  const token = typeof req.body?.token === "string" ? req.body.token : "";
  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(familyUid)
    || !/^[A-Za-z0-9_-]{1,100}$/.test(childId)
    || !/^[A-Za-z0-9_-]{43}$/.test(token)
  ) {
    res.status(400).json({ error: "QR-koden er ugyldig eller utløpt. Be forelderen lage en ny." });
    return;
  }

  const familyRef = getFirestore().collection("families").doc(familyUid);
  const linkRef = getChildLoginLinkRef(familyUid, childId);
  const tokenHash = createHash("sha256").update(token).digest("hex");
  try {
    const childUid = await getFirestore().runTransaction(async (transaction) => {
      const [linkSnapshot, familySnapshot] = await Promise.all([
        transaction.get(linkRef),
        transaction.get(familyRef),
      ]);
      const link = linkSnapshot.data();
      const children = familySnapshot.get("state.children");
      const child = Array.isArray(children)
        ? children.find((entry) => entry?.id === childId && entry?.authUid === link?.authUid)
        : undefined;
      if (
        !linkSnapshot.exists
        || link?.familyUid !== familyUid
        || link?.childId !== childId
        || link?.tokenHash !== tokenHash
        || typeof link?.expiresAt !== "number"
        || link.expiresAt <= Date.now()
        || typeof link?.authUid !== "string"
        || !child
      ) return null;
      transaction.delete(linkRef);
      return link.authUid;
    });
    if (!childUid) {
      res.status(401).json({ error: "QR-koden er ugyldig, utløpt eller allerede brukt. Be forelderen lage en ny." });
      return;
    }
    const customToken = await getAuth().createCustomToken(childUid);
    res.set("Cache-Control", "no-store").json({ customToken });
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

async function consumeImageGenerationQuota(
  familyUid: string,
  now: Date,
): Promise<{ exceeded: "monthly" | "daily" | "minute"; retryAfterSeconds?: number } | null> {
  const db = getFirestore();
  const quotaRef = db.collection("imageGenerationQuotas").doc(familyUid);
  const day = now.toISOString().slice(0, 10);
  const month = now.toISOString().slice(0, 7);
  const timestamp = now.getTime();
  let exceeded: { exceeded: "monthly" | "daily" | "minute"; retryAfterSeconds?: number } | null = null;

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(quotaRef);
    const quota = snapshot.data();
    const dailyCount = quota?.date === day && Number.isInteger(quota.dailyCount) ? quota.dailyCount as number : 0;
    const monthlyCount = quota?.month === month && Number.isInteger(quota.monthlyCount) ? quota.monthlyCount as number : 0;
    const requestTimestamps = Array.isArray(quota?.requestTimestamps)
      ? quota.requestTimestamps.filter((value: unknown) =>
        typeof value === "number" && Number.isSafeInteger(value) && value > timestamp - 60_000)
      : [];

    if (monthlyCount >= imageGenerationMonthlyLimit) {
      const nextMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
      exceeded = { exceeded: "monthly", retryAfterSeconds: Math.ceil((nextMonth - timestamp) / 1000) };
      return;
    }
    if (dailyCount >= imageGenerationDailyLimit) {
      const nextDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
      exceeded = { exceeded: "daily", retryAfterSeconds: Math.ceil((nextDay - timestamp) / 1000) };
      return;
    }
    if (requestTimestamps.length >= imageGenerationPerMinuteLimit) {
      exceeded = {
        exceeded: "minute",
        retryAfterSeconds: Math.max(1, Math.ceil((requestTimestamps[0] + 60_000 - timestamp) / 1000)),
      };
      return;
    }

    transaction.set(quotaRef, {
      date: day,
      dailyCount: dailyCount + 1,
      month,
      monthlyCount: monthlyCount + 1,
      requestTimestamps: [...requestTimestamps, timestamp],
      updatedAt: now.toISOString(),
    });
  });
  return exceeded;
}

app.post("/api/images/chore", requireParent, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid || !req.uid) return;
  const rawPrompt = req.body?.prompt;
  const rawTitle = req.body?.title;
  const rawDescription = req.body?.description ?? "";
  let prompt: string;
  if (typeof rawPrompt === "string") {
    if (!rawPrompt.trim() || rawPrompt.length > 1000) {
      res.status(400).json({ error: "A valid image prompt of at most 1000 characters is required." });
      return;
    }
    prompt = rawPrompt.trim();
  } else {
    if (
      typeof rawTitle !== "string"
      || !rawTitle.trim()
      || rawTitle.length > 100
      || typeof rawDescription !== "string"
      || rawDescription.length > 250
    ) {
      res.status(400).json({ error: "A valid chore title and description are required." });
      return;
    }
    prompt = `A simple app icon for a family chore called "${rawTitle.trim()}". ${rawDescription.trim()}.`;
  }
  try {
    const quotaExceeded = await consumeImageGenerationQuota(uid, new Date());
    if (quotaExceeded) {
      res.set("Retry-After", String(quotaExceeded.retryAfterSeconds));
      if (quotaExceeded.exceeded === "minute") {
        res.status(429).json({ error: "Image generation is limited to 3 requests per minute per family." });
      } else if (quotaExceeded.exceeded === "daily") {
        res.status(429).json({ error: "The daily image generation limit of 20 per family has been reached." });
      } else {
        res.status(429).json({ error: "The monthly image generation limit of 160 per family has been reached." });
      }
      return;
    }
    const projectId = process.env.GCLOUD_PROJECT;
    if (!projectId) throw new Error("Missing Google Cloud project configuration.");
    const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
    const client = await auth.getClient();
    const response = await client.request<ImageGenerationResponse>(choreImageRequest(projectId, prompt));
    const { image, mimeType, extension } = generatedChoreImage(response.data);
    const bucket = getStorage().bucket(storageBucketName.value());
    const file = bucket.file(`chore-images/${uid}/${randomUUID()}.${extension}`);
    const downloadToken = randomUUID();
    await file.save(image, {
      contentType: mimeType,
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
