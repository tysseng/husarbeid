import assert from "node:assert/strict";
import test from "node:test";
import { choreImageRequest, generatedChoreImage } from "../lib/choreImages.js";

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
