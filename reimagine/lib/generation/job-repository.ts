import "server-only";

import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { z } from "zod";
import { isSessionId } from "@/lib/media-session";
import type { GenerationJob } from "@/types/generation";

const providerNames = ["xai", "openai", "gateway", "demo"] as const;
const attemptSchema = z.object({
  id: z.string().uuid(),
  provider: z.enum(providerNames),
  modelId: z.string().min(1).max(160),
  status: z.enum(["running", "succeeded", "failed"]),
  startedAt: z.string().datetime(),
  completedAt: z.string().datetime().optional(),
  latencyMs: z.number().int().min(0).optional(),
  estimatedCostMicros: z.number().int().min(0),
  errorCode: z.string().min(1).max(100).optional(),
});
const outputSchema = z.object({
  id: z.string().uuid(),
  index: z.number().int().min(0).max(5),
  style: z.string().min(1).max(100),
  name: z.string().min(1).max(160),
  description: z.string().min(1).max(500),
  status: z.enum(["pending", "running", "succeeded", "failed"]),
  attemptCount: z.number().int().min(0).max(30),
  provider: z.enum(providerNames).optional(),
  modelId: z.string().min(1).max(160).optional(),
  assetId: z.string().uuid().optional(),
  latencyMs: z.number().int().min(0).optional(),
  errorCode: z.string().min(1).max(100).optional(),
  estimatedCostMicros: z.number().int().min(0).default(0),
  attempts: z.array(attemptSchema).max(30).default([]),
});

const generationJobSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  sourceAssetId: z.string().uuid(),
  status: z.enum(["queued", "running", "succeeded", "partial", "failed", "cancelled"]),
  requestedCount: z.number().int().min(1).max(6),
  completedCount: z.number().int().min(0).max(6),
  failedCount: z.number().int().min(0).max(6),
  direction: z.string().min(1).max(1_500),
  requestFingerprint: z.string().length(64),
  idempotencyKeyHash: z.string().length(64).optional(),
  requestedProvider: z.enum(providerNames),
  fallbackProvider: z.enum(providerNames).optional(),
  activeProvider: z.enum(providerNames).optional(),
  activeModelId: z.string().min(1).max(160).optional(),
  outputs: z.array(outputSchema).min(1).max(6),
  errorCode: z.string().min(1).max(100).optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  startedAt: z.string().datetime().optional(),
  completedAt: z.string().datetime().optional(),
  leaseId: z.string().uuid().optional(),
  leaseExpiresAt: z.string().datetime().optional(),
  heartbeatAt: z.string().datetime().optional(),
  activeQuotaReservationId: z.string().min(1).max(160).optional(),
  quotaCostBaselineMicros: z.number().int().min(0).optional(),
  estimatedCostMicros: z.number().int().min(0).default(0),
});

type StoredJob = { job: GenerationJob; etag: string };

function jobPath(sessionId: string, jobId: string) {
  if (!isSessionId(sessionId) || !z.string().uuid().safeParse(jobId).success) {
    throw new GenerationJobRepositoryError("Invalid generation job identifiers.", "INVALID_JOB_ID");
  }
  return `sessions/${sessionId}/generation-jobs/${jobId}.json`;
}

async function readJob(sessionId: string, jobId: string): Promise<StoredJob | null> {
  const result = await get(jobPath(sessionId, jobId), { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const text = await new Response(result.stream).text();
  if (text.length > 64_000) throw new GenerationJobRepositoryError("Generation job is too large.", "INVALID_JOB_MANIFEST");
  return { job: generationJobSchema.parse(JSON.parse(text)), etag: result.blob.etag };
}

async function writeJob(job: GenerationJob, etag?: string) {
  const validated = generationJobSchema.parse(job);
  await put(jobPath(validated.sessionId, validated.id), JSON.stringify(validated), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: Boolean(etag),
    contentType: "application/json",
    cacheControlMaxAge: 60,
    ...(etag ? { ifMatch: etag } : {}),
  });
  return validated;
}

export const generationJobRepository = {
  async createOrGet(job: GenerationJob) {
    try {
      return { job: await writeJob(job), created: true };
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError) && !(error instanceof Error && /already exists/i.test(error.message))) throw error;
      const existing = await readJob(job.sessionId, job.id);
      if (!existing) throw error;
      return { job: existing.job, created: false };
    }
  },

  async get(sessionId: string, jobId: string) {
    return (await readJob(sessionId, jobId))?.job ?? null;
  },

  async update(sessionId: string, jobId: string, mutate: (job: GenerationJob) => GenerationJob) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await readJob(sessionId, jobId);
      if (!current) throw new GenerationJobRepositoryError("Generation job was not found.", "JOB_NOT_FOUND");
      const next = generationJobSchema.parse(mutate(structuredClone(current.job)));
      if (next.id !== current.job.id || next.sessionId !== current.job.sessionId) {
        throw new GenerationJobRepositoryError("Generation job ownership cannot change.", "JOB_OWNERSHIP_IMMUTABLE");
      }
      try {
        return await writeJob({ ...next, updatedAt: new Date().toISOString() }, current.etag);
      } catch (error) {
        if (!(error instanceof BlobPreconditionFailedError) || attempt === 2) throw error;
      }
    }
    throw new GenerationJobRepositoryError("Generation job update conflicted.", "JOB_UPDATE_CONFLICT");
  },

  async claim(sessionId: string, jobId: string, leaseId: string, leaseSeconds: number) {
    let claimed = false;
    const job = await this.update(sessionId, jobId, (current) => {
      claimed = false;
      const leaseExpired = !current.leaseExpiresAt || Date.parse(current.leaseExpiresAt) <= Date.now();
      if (current.status !== "queued" && !(current.status === "running" && leaseExpired)) return current;
      claimed = true;
      const now = new Date();
      return {
        ...current,
        status: "running",
        startedAt: current.startedAt || now.toISOString(),
        leaseId,
        leaseExpiresAt: new Date(now.getTime() + leaseSeconds * 1000).toISOString(),
        heartbeatAt: now.toISOString(),
        outputs: current.outputs.map((output) => output.status === "running" ? {
          ...output,
          status: "pending",
          errorCode: "STALE_ATTEMPT_RECOVERED",
          attempts: output.attempts.map((attempt) => attempt.status === "running" ? {
            ...attempt,
            status: "failed" as const,
            completedAt: now.toISOString(),
            latencyMs: Math.max(0, now.getTime() - Date.parse(attempt.startedAt)),
            errorCode: "STALE_ATTEMPT_RECOVERED",
          } : attempt),
        } : output),
      };
    });
    return { job, claimed };
  },

  async heartbeat(sessionId: string, jobId: string, leaseId: string, leaseSeconds: number) {
    return this.update(sessionId, jobId, (current) => {
      if (current.leaseId !== leaseId || current.status !== "running") return current;
      const now = new Date();
      return { ...current, heartbeatAt: now.toISOString(), leaseExpiresAt: new Date(now.getTime() + leaseSeconds * 1000).toISOString() };
    });
  },
};

export class GenerationJobRepositoryError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "GenerationJobRepositoryError";
  }
}
