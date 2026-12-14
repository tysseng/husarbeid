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
      familyUid?: string;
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
      req.familyUid = decoded.uid;
      next();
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

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.get("/api/state", requireParent, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  try {
    const snapshot = await getFirestore().collection("families").doc(uid).get();
    res.json({ state: snapshot.exists ? snapshot.get("state") : null });
  } catch (error) {
    next(error);
  }
});

app.put("/api/state", requireParent, async (req, res, next) => {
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
    await getFirestore().collection("families").doc(uid).set({
      state: req.body,
      updatedAt: new Date().toISOString(),
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/images/completion", requireParent, async (req, res, next) => {
  const uid = getFamilyUid(req, res);
  if (!uid) return;
  const dataUrl = typeof req.body?.dataUrl === "string" ? req.body.dataUrl : "";
  const completionId = typeof req.body?.completionId === "string" ? req.body.completionId : "";
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(completionId)) {
    res.status(400).json({ error: "Gyldig bilde-ID kreves." });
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
    const file = bucket.file(`completion-images/${uid}/${completionId}.jpg`);
    await file.save(image, {
      contentType: "image/jpeg",
      resumable: false,
    });
    res.status(201).json({ imageUrl: `private-completion:${completionId}` });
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
