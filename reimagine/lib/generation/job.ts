import "server-only";

import { createHash } from "node:crypto";
import type { ResolvedImageProvider } from "@/lib/image-provider";
import type { GenerationJob, GenerationJobOutput } from "@/types/generation";

export function createGenerationJob(input: {
  sessionId: string;
  sourceAssetId: string;
  direction: string;
  styles: string[];
  provider: ResolvedImageProvider;
  fallback?: ResolvedImageProvider;
  idempotencyKey?: string;
}) {
  const requestFingerprint = generationRequestFingerprint(input.sourceAssetId, input.direction, input.styles);
  const id = input.idempotencyKey ? generationJobId(input.sessionId, input.idempotencyKey) : crypto.randomUUID();
  const now = new Date().toISOString();
  const outputs: GenerationJobOutput[] = input.styles.map((style, index) => ({
    id: crypto.randomUUID(),
    index,
    style,
    name: titleForStyle(style, index),
    description: `A photorealistic ${style.toLowerCase()} direction shaped for your SWFL project.`,
    status: "pending",
    attemptCount: 0,
    estimatedCostMicros: 0,
    attempts: [],
  }));
  const job: GenerationJob = {
    id,
    sessionId: input.sessionId,
    sourceAssetId: input.sourceAssetId,
    status: "queued",
    requestedCount: outputs.length,
    completedCount: 0,
    failedCount: 0,
    direction: input.direction,
    requestFingerprint,
    idempotencyKeyHash: input.idempotencyKey ? hash(input.idempotencyKey) : undefined,
    requestedProvider: input.provider.name,
    fallbackProvider: input.fallback?.name,
    outputs,
    estimatedCostMicros: 0,
    createdAt: now,
    updatedAt: now,
  };
  return job;
}

export function generationMaxAttempts() {
  const parsed = Number(process.env.REIMAGINE_GENERATION_MAX_ATTEMPTS || 2);
  return Number.isInteger(parsed) ? Math.min(Math.max(parsed, 1), 3) : 2;
}

export function generationConcurrency() {
  const parsed = Number(process.env.REIMAGINE_GENERATION_CONCURRENCY || 3);
  return Number.isInteger(parsed) ? Math.min(Math.max(parsed, 1), 3) : 3;
}

export function generationLeaseSeconds() {
  const parsed = Number(process.env.REIMAGINE_GENERATION_LEASE_SECONDS || 240);
  return Number.isInteger(parsed) ? Math.min(Math.max(parsed, 120), 600) : 240;
}

export function isGenerationTerminal(status: GenerationJob["status"]) {
  return status === "succeeded" || status === "partial" || status === "failed" || status === "cancelled";
}

export function isGenerationStale(job: GenerationJob) {
  return job.status === "running" && (!job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) <= Date.now());
}

export function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function generationJobId(sessionId: string, idempotencyKey: string) {
  return deterministicUuid(`${sessionId}:${idempotencyKey}`);
}

export function generationRequestFingerprint(sourceAssetId: string, direction: string, styles: string[]) {
  return hash(JSON.stringify({ sourceAssetId, direction, styles }));
}

function deterministicUuid(value: string) {
  const bytes = createHash("sha256").update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function titleForStyle(style: string, index: number) {
  const title = style.split(/\s+/).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return `${title} Study ${index + 1}`;
}
