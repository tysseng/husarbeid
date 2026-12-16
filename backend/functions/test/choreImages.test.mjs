import assert from "node:assert/strict";
import test from "node:test";
import { choreImageRequest, deleteQueuedChoreImages, generatedChoreImage, prepareArchivedChoreImages } from "../lib/choreImages.js";

test("requests a square image with the user's prompt from Gemini's global endpoint", () => {
  const request = choreImageRequest("project", "Vann plantene");
  assert.equal(request.url, "https://aiplatform.googleapis.com/v1/projects/project/locations/global/publishers/google/models/gemini-3.1-flash-lite-image:generateContent");
  assert.equal(request.method, "POST");
  assert.match(request.data.contents[0].parts[0].text, /Icon only: Vann plantene/);
  assert.match(request.data.contents[0].parts[0].text, /extremely simple/);
  assert.deepEqual(request.data.generationConfig, { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "1:1" } });
  assert.match(request.data.systemInstruction.parts[0].text, /simple, readable app icon/);
  assert.match(request.data.systemInstruction.parts[0].text, /no text, letters, people/);
});

test("extracts the generated image even when a text part precedes it", () => {
  const result = generatedChoreImage({ candidates: [{ content: { parts: [
    { text: "Here is your image" },
    { inlineData: { data: Buffer.from("image bytes").toString("base64"), mimeType: "image/png" } },
  ] } }] });
  assert.equal(result.image.toString(), "image bytes");
  assert.equal(result.mimeType, "image/png");
  assert.equal(result.extension, "png");
  assert.equal(generatedChoreImage({ candidates: [{ content: { parts: [
    { inlineData: { data: "aQ==", mimeType: "image/jpeg" } },
  ] } }] }).extension, "jpg");
});

test("reports blocked, missing, empty and unsupported image responses", () => {
  assert.throws(() => generatedChoreImage({ promptFeedback: { blockReason: "SAFETY" } }), /SAFETY/);
  assert.throws(() => generatedChoreImage({ candidates: [{ finishReason: "STOP" }] }), /STOP/);
  assert.throws(() => generatedChoreImage({ candidates: [{ content: { parts: [
    { inlineData: { data: "aQ==", mimeType: "image/heic" } },
  ] } }] }), /no supported image/);
  assert.throws(() => generatedChoreImage({ candidates: [{ content: { parts: [
    { inlineData: { data: "!!!!", mimeType: "image/png" } },
  ] } }] }), /empty image/);
});

const imagePath = "chore-images/family/01234567-89ab-cdef-0123-456789abcdef.png";
const imageUrl = (path = imagePath, bucket = "bucket") =>
  `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=token`;

test("queues archived task images and removes their URLs while preserving history", () => {
  const current = { chores: [{ id: "one", aiImageUrl: imageUrl() }] };
  const incoming = {
    chores: [{ id: "one", title: "Clean", archived: true, aiImageUrl: imageUrl() }],
    completions: [{ choreId: "one" }],
  };
  const result = prepareArchivedChoreImages(current, incoming, "family", "bucket", []);
  assert.deepEqual(result.state.chores, [{ id: "one", title: "Clean", archived: true }]);
  assert.deepEqual(result.state.completions, incoming.completions);
  assert.deepEqual(result.pending, [imagePath]);
});

test("queues old and newly generated images, but retains images used by active tasks", () => {
  const newPath = "chore-images/family/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg";
  const current = { chores: [{ id: "one", aiImageUrl: imageUrl() }] };
  const incoming = { chores: [
    { id: "one", archived: true, aiImageUrl: imageUrl(newPath) },
    { id: "two", aiImageUrl: `${imageUrl()}&extra=1` },
  ] };
  const result = prepareArchivedChoreImages(current, incoming, "family", "bucket", [imagePath, newPath]);
  assert.deepEqual(result.pending, [newPath]);
  assert.equal(result.state.chores[1].aiImageUrl, incoming.chores[1].aiImageUrl);
});

test("does not queue external, cross-family, cross-bucket or invalid image paths", () => {
  const urls = [
    "https://example.com/image.png",
    imageUrl("chore-images/other/01234567-89ab-cdef-0123-456789abcdef.png"),
    imageUrl(imagePath, "other-bucket"),
    imageUrl("chore-images/family/not-a-uuid.png"),
    "not a url",
  ];
  const state = { chores: urls.map((url, id) => ({ id, archived: true, aiImageUrl: url })) };
  assert.deepEqual(prepareArchivedChoreImages(undefined, state, "family", "bucket", []).pending, []);
});

test("only acknowledges queued deletions after every deletion succeeds", async () => {
  const deleted = [];
  const acknowledged = [];
  await assert.rejects(deleteQueuedChoreImages([imagePath], async () => {
    throw new Error("storage unavailable");
  }, async (paths) => acknowledged.push(paths)), /storage unavailable/);
  assert.deepEqual(acknowledged, []);
  await deleteQueuedChoreImages([imagePath], async (path) => deleted.push(path), async (paths) => acknowledged.push(paths));
  assert.deepEqual(deleted, [imagePath]);
  assert.deepEqual(acknowledged, [[imagePath]]);
});
