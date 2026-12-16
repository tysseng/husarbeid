export interface ImageGenerationResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
}

function choreImagePath(value: unknown, familyUid: string, bucketName: string): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.host !== "firebasestorage.googleapis.com"
      || !url.pathname.startsWith(`/v0/b/${bucketName}/o/`)) return undefined;
    const path = decodeURIComponent(url.pathname.slice(`/v0/b/${bucketName}/o/`.length));
    const prefix = `chore-images/${familyUid}/`;
    if (!path.startsWith(prefix) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/i.test(path.slice(prefix.length))) return undefined;
    return path;
  } catch {
    return undefined;
  }
}

export function prepareArchivedChoreImages(
  current: Record<string, unknown> | undefined,
  incoming: Record<string, unknown>,
  familyUid: string,
  bucketName: string,
  pending: unknown,
): { state: Record<string, unknown>; pending: string[] } {
  const chores = incoming.chores as Array<Record<string, unknown>>;
  const archivedIds = new Set(chores.filter((chore) => chore?.archived === true).map((chore) => chore.id));
  const previous = Array.isArray(current?.chores) ? current.chores as Array<Record<string, unknown>> : [];
  const candidates = [
    ...(Array.isArray(pending) ? pending.filter((path): path is string => typeof path === "string") : []),
    ...[...previous.filter((chore) => chore && archivedIds.has(chore.id)), ...chores.filter((chore) => chore?.archived === true)]
      .map((chore) => choreImagePath(chore.aiImageUrl, familyUid, bucketName))
      .filter((path): path is string => Boolean(path)),
  ];
  const activePaths = new Set(chores.filter((chore) => chore?.archived !== true)
    .map((chore) => choreImagePath(chore?.aiImageUrl, familyUid, bucketName)));
  return {
    state: {
      ...incoming,
      chores: chores.map((chore) => {
        if (chore?.archived !== true) return chore;
        const { aiImageUrl: _imageUrl, ...archived } = chore;
        return archived;
      }),
    },
    pending: [...new Set(candidates)].filter((path) => !activePaths.has(path)),
  };
}

export async function deleteQueuedChoreImages(
  paths: string[],
  deleteImage: (path: string) => Promise<unknown>,
  acknowledge: (paths: string[]) => Promise<unknown>,
): Promise<void> {
  if (!paths.length) return;
  await Promise.all(paths.map(deleteImage));
  await acknowledge(paths);
}

export function choreImageRequest(projectId: string, prompt: string) {
  return {
    url: `https://aiplatform.googleapis.com/v1/projects/${projectId}/locations/global/publishers/google/models/gemini-3.1-flash-lite-image:generateContent`,
    method: "POST" as const,
    data: {
      systemInstruction: { parts: [{ text: "Create a simple, readable app icon for a small 48px UI tile. Use one centered object or symbol, a flat vector style, thick clean outlines, minimal detail, two to four solid colors, and no text, letters, people, realistic shading, gradients, shadows, or background scenery." }] },
      contents: [{ role: "user", parts: [{ text: `Icon only: ${prompt}. Keep the icon extremely simple and recognizable at small size, with a single subject, generous margins, flat colors, and no detailed scene or illustration.` }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "1:1" } },
    },
  };
}

export function generatedChoreImage(response: ImageGenerationResponse): { image: Buffer; mimeType: string; extension: string } {
  const part = response.candidates?.flatMap((candidate) => candidate.content?.parts ?? [])
    .find((item) => item.inlineData?.data && item.inlineData.mimeType?.startsWith("image/"));
  const data = part?.inlineData?.data;
  const mimeType = part?.inlineData?.mimeType;
  const extensions: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
  if (!data || !mimeType || !extensions[mimeType]) {
    const reason = response.promptFeedback?.blockReason ?? response.candidates?.[0]?.finishReason ?? "unknown";
    throw new Error(`Image model returned no supported image (reason: ${reason}).`);
  }
  const image = Buffer.from(data, "base64");
  if (!image.length) throw new Error("Image model returned an empty image.");
  return { image, mimeType, extension: extensions[mimeType] };
}
