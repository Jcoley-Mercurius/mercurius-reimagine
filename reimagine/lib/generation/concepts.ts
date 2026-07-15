import "server-only";

import { createHash } from "node:crypto";
import sharp from "sharp";
import { requireOwnedReadyAsset } from "@/lib/asset-access";
import { blobAssetRepository } from "@/lib/asset-repository";
import { GenerationProviderError, type GenerationProviderOutput } from "@/lib/generation/provider";
import { buildMediaPath } from "@/lib/media-paths";
import { vercelBlobStorage } from "@/lib/storage/vercel-blob";
import type { ClientGenerationJob, GenerationJob } from "@/types/generation";
import type { MediaAsset } from "@/types/assets";

export async function normalizeProviderOutput(output: GenerationProviderOutput) {
  const bytes = await sharp(output.bytes, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: 4096, height: 4096, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 91, effort: 4 })
    .toBuffer();
  const metadata = await sharp(bytes).metadata();
  if (!metadata.width || !metadata.height) throw new GenerationProviderError("The provider returned invalid image dimensions.", "INVALID_PROVIDER_OUTPUT", false);
  return { bytes, width: metadata.width, height: metadata.height, provider: output.provider, modelId: output.modelId };
}

export async function storeGeneratedConcept(input: {
  sessionId: string;
  source: MediaAsset;
  bytes: Buffer;
  width: number;
  height: number;
}) {
  const id = crypto.randomUUID();
  const pathname = buildMediaPath({ sessionId: input.sessionId, assetId: id, kind: "concept", contentType: "image/webp", variant: "concept" });
  const stored = await vercelBlobStorage.put(pathname, input.bytes, { contentType: "image/webp", cacheControlMaxAge: 60 });
  const asset: MediaAsset = {
    id,
    sessionId: input.sessionId,
    kind: "concept",
    status: "ready",
    pathname: stored.pathname,
    contentType: "image/webp",
    size: stored.size,
    width: input.width,
    height: input.height,
    checksum: createHash("sha256").update(input.bytes).digest("hex"),
    parentAssetId: input.source.id,
    createdAt: new Date().toISOString(),
    expiresAt: input.source.expiresAt,
  };
  await blobAssetRepository.create(asset);
  return asset;
}

export async function conceptsForJob(sessionId: string, job: GenerationJob) {
  const concepts = [];
  for (const output of job.outputs) {
    if (output.status !== "succeeded" || !output.assetId) continue;
    const asset = await requireOwnedReadyAsset(sessionId, output.assetId, ["concept"]);
    concepts.push({ id: asset.id, assetId: asset.id, name: output.name, description: output.description, imageUrl: await vercelBlobStorage.createReadUrl(asset.pathname, 60 * 60) });
  }
  return concepts;
}

export function clientGenerationJob(job: GenerationJob): ClientGenerationJob {
  return {
    id: job.id,
    status: job.status,
    requestedCount: job.requestedCount,
    completedCount: job.completedCount,
    failedCount: job.failedCount,
    provider: job.activeProvider || job.requestedProvider,
    model: job.activeModelId,
    estimatedCostMicros: job.estimatedCostMicros,
    outputs: job.outputs.map(({ id, index, status, attemptCount, provider, modelId, assetId, errorCode }) => ({ id, index, status, attemptCount, provider, modelId, assetId, errorCode })),
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    completedAt: job.completedAt,
  };
}

export async function generationJobResponse(sessionId: string, job: GenerationJob, warning?: string) {
  return { job: clientGenerationJob(job), concepts: await conceptsForJob(sessionId, job), count: job.completedCount, provider: job.activeProvider || job.requestedProvider, model: job.activeModelId, warning };
}
