import "server-only";

import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { z } from "zod";
import { isSessionId } from "@/lib/media-session";

const reservationSchema = z.object({
  id: z.string().min(1).max(160),
  concepts: z.number().int().min(1).max(6),
  costMicros: z.number().int().min(0),
  createdAt: z.string().datetime(),
});

const quotaSchema = z.object({
  sessionId: z.string().uuid(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  usedConcepts: z.number().int().min(0),
  estimatedCostMicros: z.number().int().min(0),
  reservations: z.array(reservationSchema).max(100),
  updatedAt: z.string().datetime(),
});

type Quota = z.infer<typeof quotaSchema>;
type StoredQuota = { quota: Quota; etag?: string };

export type QuotaSummary = {
  conceptLimit: number;
  conceptsRemaining: number;
  costLimitMicros: number;
  costRemainingMicros: number;
  resetAt: string;
};

export const generationQuotaRepository = {
  async reserve(sessionId: string, input: { id: string; concepts: number; costMicros: number }) {
    return updateQuota(sessionId, (quota) => {
      const existing = quota.reservations.find((item) => item.id === input.id);
      if (existing) return quota;
      const reservedConcepts = sum(quota.reservations, "concepts");
      const reservedCost = sum(quota.reservations, "costMicros");
      const limits = quotaLimits();
      if (limits.concepts > 0 && quota.usedConcepts + reservedConcepts + input.concepts > limits.concepts) {
        throw new GenerationQuotaError("Your daily concept allowance has been reached.", "CONCEPT_QUOTA_EXCEEDED");
      }
      if (limits.costMicros > 0 && quota.estimatedCostMicros + reservedCost + input.costMicros > limits.costMicros) {
        throw new GenerationQuotaError("Your daily generation budget has been reached.", "COST_QUOTA_EXCEEDED");
      }
      quota.reservations.push({ ...input, createdAt: new Date().toISOString() });
      return quota;
    });
  },

  async settle(sessionId: string, reservationId: string, actualCostMicros: number) {
    return updateQuota(sessionId, (quota) => {
      const reservation = quota.reservations.find((item) => item.id === reservationId);
      if (!reservation) return quota;
      quota.reservations = quota.reservations.filter((item) => item.id !== reservationId);
      quota.usedConcepts += reservation.concepts;
      quota.estimatedCostMicros += Math.max(0, Math.trunc(actualCostMicros));
      return quota;
    });
  },

  async release(sessionId: string, reservationId: string) {
    return updateQuota(sessionId, (quota) => {
      quota.reservations = quota.reservations.filter((item) => item.id !== reservationId);
      return quota;
    });
  },
};

async function updateQuota(sessionId: string, mutate: (quota: Quota) => Quota) {
  if (!isSessionId(sessionId)) throw new GenerationQuotaError("Invalid quota owner.", "INVALID_QUOTA_OWNER");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await readQuota(sessionId);
    const next = quotaSchema.parse(mutate(structuredClone(current.quota)));
    next.updatedAt = new Date().toISOString();
    try {
      const saved = await writeQuota(next, current.etag);
      return { quota: summary(saved), raw: saved };
    } catch (error) {
      const conflict = error instanceof BlobPreconditionFailedError || (error instanceof Error && /already exists/i.test(error.message));
      if (!conflict || attempt === 3) throw error;
    }
  }
  throw new GenerationQuotaError("Quota update conflicted.", "QUOTA_UPDATE_CONFLICT");
}

async function readQuota(sessionId: string): Promise<StoredQuota> {
  const day = utcDay();
  const result = await get(quotaPath(sessionId, day), { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return { quota: emptyQuota(sessionId, day) };
  const text = await new Response(result.stream).text();
  return { quota: quotaSchema.parse(JSON.parse(text)), etag: result.blob.etag };
}

async function writeQuota(quota: Quota, etag?: string) {
  await put(quotaPath(quota.sessionId, quota.day), JSON.stringify(quota), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: Boolean(etag),
    contentType: "application/json",
    cacheControlMaxAge: 60,
    ...(etag ? { ifMatch: etag } : {}),
  });
  return quota;
}

function emptyQuota(sessionId: string, day: string): Quota {
  return { sessionId, day, usedConcepts: 0, estimatedCostMicros: 0, reservations: [], updatedAt: new Date().toISOString() };
}

function summary(quota: Quota): QuotaSummary {
  const limits = quotaLimits();
  const concepts = quota.usedConcepts + sum(quota.reservations, "concepts");
  const cost = quota.estimatedCostMicros + sum(quota.reservations, "costMicros");
  const reset = new Date(`${quota.day}T00:00:00.000Z`);
  reset.setUTCDate(reset.getUTCDate() + 1);
  return {
    conceptLimit: limits.concepts,
    conceptsRemaining: limits.concepts > 0 ? Math.max(0, limits.concepts - concepts) : -1,
    costLimitMicros: limits.costMicros,
    costRemainingMicros: limits.costMicros > 0 ? Math.max(0, limits.costMicros - cost) : -1,
    resetAt: reset.toISOString(),
  };
}

function quotaLimits() {
  return {
    concepts: boundedEnv("REIMAGINE_DAILY_CONCEPT_LIMIT", 12, 1_000),
    costMicros: boundedEnv("REIMAGINE_DAILY_COST_LIMIT_MICROS", 1_000_000, 1_000_000_000),
  };
}

function boundedEnv(name: string, fallback: number, max: number) {
  const value = Number(process.env[name] ?? fallback);
  return Number.isSafeInteger(value) && value >= 0 ? Math.min(value, max) : fallback;
}

function quotaPath(sessionId: string, day: string) {
  return `sessions/${sessionId}/generation-quotas/${day}.json`;
}

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

function sum(quota: Quota["reservations"], key: "concepts" | "costMicros") {
  return quota.reduce((total, item) => total + item[key], 0);
}

export class GenerationQuotaError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "GenerationQuotaError";
  }
}
