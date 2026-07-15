import { createOpenAI } from "@ai-sdk/openai";
import { createXai } from "@ai-sdk/xai";
import type { ImageModel } from "ai";

export type ImageProviderName = "xai" | "openai" | "gateway" | "demo";

export type ResolvedImageProvider = {
  name: ImageProviderName;
  modelId: string;
  model?: ImageModel;
  supportsImageInput: boolean;
};

function hasGatewayCredentials() {
  return Boolean(process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN);
}

export function resolveImageProvider(requested = process.env.REIMAGINE_IMAGE_PROVIDER || "auto"): ResolvedImageProvider {
  if (requested === "xai" || (requested === "auto" && process.env.XAI_API_KEY)) {
    if (!process.env.XAI_API_KEY) throw new Error("XAI_API_KEY is not configured.");
    const modelId = process.env.XAI_IMAGE_MODEL || "grok-imagine-image";
    return { name: "xai", modelId, model: createXai({ apiKey: process.env.XAI_API_KEY }).image(modelId), supportsImageInput: true };
  }

  if (requested === "openai" || (requested === "auto" && process.env.OPENAI_API_KEY)) {
    if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured.");
    const modelId = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2";
    return { name: "openai", modelId, model: createOpenAI({ apiKey: process.env.OPENAI_API_KEY }).image(modelId), supportsImageInput: !modelId.startsWith("dall-e") };
  }

  if (requested === "gateway" || (requested === "auto" && hasGatewayCredentials())) {
    if (!hasGatewayCredentials()) throw new Error("AI Gateway credentials are not configured.");
    const modelId = process.env.REIMAGINE_GATEWAY_IMAGE_MODEL || "xai/grok-imagine-image";
    return { name: "gateway", modelId, model: modelId, supportsImageInput: !modelId.includes("dall-e") };
  }

  if (requested === "demo" || requested === "auto") return { name: "demo", modelId: "local-demo", supportsImageInput: false };
  throw new Error(`Unsupported image provider: ${requested}`);
}

export function resolveFallbackProvider(primary: ImageProviderName) {
  const requested = process.env.REIMAGINE_FALLBACK_PROVIDER;
  if (!requested || requested === primary || requested === "none") return undefined;
  return resolveImageProvider(requested);
}
