export interface ImageGenerationResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
}

export function choreImageRequest(projectId: string, prompt: string) {
  return {
    url: `https://aiplatform.googleapis.com/v1/projects/${projectId}/locations/global/publishers/google/models/gemini-3.1-flash-lite-image:generateContent`,
    method: "POST" as const,
    data: {
      systemInstruction: { parts: [{ text: "Do not depict people in the generated image." }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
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
