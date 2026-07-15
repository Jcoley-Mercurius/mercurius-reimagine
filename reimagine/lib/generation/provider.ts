import "server-only";

import { generateImage, type ImageModel } from "ai";
import type { ResolvedImageProvider } from "@/lib/image-provider";

export type GenerationProviderInput = {
  source: Uint8Array;
  prompt: string;
  abortSignal?: AbortSignal;
};

export type GenerationProviderOutput = {
  bytes: Buffer;
  mediaType: string;
  provider: ResolvedImageProvider["name"];
  modelId: string;
};

export interface GenerationProvider {
  readonly name: ResolvedImageProvider["name"];
  readonly modelId: string;
  generate(input: GenerationProviderInput): Promise<GenerationProviderOutput>;
}

export function createGenerationProvider(config: ResolvedImageProvider): GenerationProvider {
  if (config.name === "demo" || !config.model) {
    throw new GenerationProviderError("No real image provider is configured.", "PROVIDER_NOT_CONFIGURED", false);
  }
  if (!config.supportsImageInput) {
    throw new GenerationProviderError("The configured model does not support source-image editing.", "SOURCE_EDIT_UNSUPPORTED", false);
  }

  return {
    name: config.name,
    modelId: config.modelId,
    async generate(input) {
      try {
        const result = await generateImage({
          model: config.model as ImageModel,
          prompt: { images: [input.source], text: input.prompt },
          aspectRatio: "4:3",
          maxRetries: 0,
          abortSignal: input.abortSignal,
        });
        if (!result.image?.base64 || !result.image.mediaType) {
          throw new GenerationProviderError("The provider returned no image data.", "EMPTY_PROVIDER_OUTPUT", true);
        }
        return {
          bytes: Buffer.from(result.image.base64, "base64"),
          mediaType: result.image.mediaType,
          provider: config.name,
          modelId: config.modelId,
        };
      } catch (error) {
        if (error instanceof GenerationProviderError) throw error;
        throw normalizeProviderError(error);
      }
    },
  };
}

function normalizeProviderError(error: unknown) {
  const name = error instanceof Error ? error.name.toLowerCase() : "";
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  const signal = `${name} ${message}`;
  if (/abort/.test(signal)) return new GenerationProviderError("Generation was cancelled.", "PROVIDER_CANCELLED", false);
  if (/timeout|timed out/.test(signal)) return new GenerationProviderError("The image provider timed out.", "PROVIDER_TIMEOUT", true);
  if (/429|rate.?limit|too many requests/.test(signal)) return new GenerationProviderError("The image provider is busy.", "PROVIDER_RATE_LIMITED", true);
  if (/credit|quota|billing|insufficient/.test(signal)) return new GenerationProviderError("The image provider account cannot accept this request.", "PROVIDER_QUOTA_EXCEEDED", false);
  if (/safety|moderation|content policy|rejected/.test(signal)) return new GenerationProviderError("The image provider rejected this request.", "CONTENT_REJECTED", false);
  return new GenerationProviderError("The image provider is temporarily unavailable.", "PROVIDER_UNAVAILABLE", true);
}

export class GenerationProviderError extends Error {
  constructor(message: string, readonly code: string, readonly retryable: boolean) {
    super(message);
    this.name = "GenerationProviderError";
  }
}
