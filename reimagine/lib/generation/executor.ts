import "server-only";

import { resolveRenderableAsset } from "@/lib/asset-access";
import { estimatedAttemptCostMicros } from "@/lib/generation/cost";
import { generationConcurrency, generationLeaseSeconds, generationMaxAttempts } from "@/lib/generation/job";
import { generationJobRepository } from "@/lib/generation/job-repository";
import { generationEvent } from "@/lib/generation/observability";
import { generationQuotaRepository } from "@/lib/generation/quota-repository";
import { normalizeProviderOutput, storeGeneratedConcept } from "@/lib/generation/concepts";
import { createGenerationProvider, GenerationProviderError } from "@/lib/generation/provider";
import { resolveImageProvider } from "@/lib/image-provider";
import { vercelBlobStorage } from "@/lib/storage/vercel-blob";
import type { GenerationJob, GenerationJobOutput } from "@/types/generation";

export async function executeGenerationJob(sessionId: string, jobId: string) {
  const leaseId = crypto.randomUUID();
  const leaseSeconds = generationLeaseSeconds();
  const claim = await generationJobRepository.claim(sessionId, jobId, leaseId, leaseSeconds);
  if (!claim.claimed) return claim.job;
  generationEvent({ event: "job.started", jobId, requestedCount: claim.job.requestedCount });

  try {
    const source = await resolveRenderableAsset(sessionId, claim.job.sourceAssetId);
    const primary = createGenerationProvider(resolveImageProvider(claim.job.requestedProvider));
    const fallback = claim.job.fallbackProvider ? createGenerationProvider(resolveImageProvider(claim.job.fallbackProvider)) : undefined;
    const sourceBytes = await vercelBlobStorage.read(source.pathname, { maxBytes: 12 * 1024 * 1024, useCache: false });
    const pending = claim.job.outputs.filter((output) => output.status === "pending");
    await runWithConcurrency(pending, generationConcurrency(), (output) => executeOutput({ sessionId, jobId, leaseId, leaseSeconds, direction: claim.job.direction, source, sourceBytes, output, primary, fallback }));
    const completed = await generationJobRepository.update(sessionId, jobId, (current) => {
      if (current.leaseId !== leaseId) return current;
      const counts = outputCounts(current.outputs);
      return {
        ...current,
        ...counts,
        status: counts.completedCount === current.requestedCount ? "succeeded" : counts.completedCount > 0 ? "partial" : "failed",
        errorCode: counts.completedCount === 0 ? current.outputs.find((output) => output.errorCode)?.errorCode || "GENERATION_FAILED" : undefined,
        completedAt: new Date().toISOString(),
        leaseId: undefined,
        leaseExpiresAt: undefined,
        heartbeatAt: new Date().toISOString(),
      };
    });
    await settleGenerationJobQuota(completed);
    generationEvent({ event: "job.completed", jobId, estimatedCostMicros: completed.estimatedCostMicros });
    return completed;
  } catch (error) {
    if (error instanceof GenerationLeaseLostError) {
      generationEvent({ event: "job.lease_lost", jobId }, "warn");
      return (await generationJobRepository.get(sessionId, jobId)) || claim.job;
    }
    generationEvent({ event: "job.failed", jobId, errorCode: safeWorkerError(error) }, "error");
    const failed = await generationJobRepository.update(sessionId, jobId, (current) => {
      if (current.leaseId !== leaseId) return current;
      const outputs = current.outputs.map((output) => output.status === "running" || output.status === "pending" ? { ...output, status: "failed" as const, errorCode: safeWorkerError(error) } : output);
      const counts = outputCounts(outputs);
      return { ...current, ...counts, outputs, status: counts.completedCount > 0 ? "partial" : "failed", errorCode: safeWorkerError(error), completedAt: new Date().toISOString(), leaseId: undefined, leaseExpiresAt: undefined };
    });
    await settleGenerationJobQuota(failed);
    return failed;
  }
}

async function executeOutput(input: {
  sessionId: string;
  jobId: string;
  leaseId: string;
  leaseSeconds: number;
  direction: string;
  source: Awaited<ReturnType<typeof resolveRenderableAsset>>;
  sourceBytes: Uint8Array;
  output: GenerationJobOutput;
  primary: ReturnType<typeof createGenerationProvider>;
  fallback?: ReturnType<typeof createGenerationProvider>;
}) {
  const startedAt = Date.now();
  let lastError: GenerationProviderError | undefined;
  const maxAttempts = generationMaxAttempts();
  for (let runAttempt = 1; runAttempt <= maxAttempts; runAttempt += 1) {
    const provider = runAttempt > 1 && input.fallback ? input.fallback : input.primary;
    const attemptId = crypto.randomUUID();
    const attemptStartedAt = new Date().toISOString();
    const attemptCostMicros = estimatedAttemptCostMicros(provider);
    assertLease(await generationJobRepository.heartbeat(input.sessionId, input.jobId, input.leaseId, input.leaseSeconds), input.leaseId);
    assertLease(await generationJobRepository.update(input.sessionId, input.jobId, (current) => current.leaseId !== input.leaseId ? current : ({
      ...current,
      activeProvider: provider.name,
      activeModelId: provider.modelId,
      estimatedCostMicros: current.estimatedCostMicros + attemptCostMicros,
      outputs: current.outputs.map((output) => output.id === input.output.id ? {
        ...output,
        status: "running",
        attemptCount: output.attemptCount + 1,
        provider: provider.name,
        modelId: provider.modelId,
        errorCode: undefined,
        estimatedCostMicros: output.estimatedCostMicros + attemptCostMicros,
        attempts: [...output.attempts, { id: attemptId, provider: provider.name, modelId: provider.modelId, status: "running" as const, startedAt: attemptStartedAt, estimatedCostMicros: attemptCostMicros }],
      } : output),
    })), input.leaseId);
    generationEvent({ event: "provider.attempt_started", jobId: input.jobId, outputId: input.output.id, attemptId, provider: provider.name, modelId: provider.modelId, estimatedCostMicros: attemptCostMicros });
    try {
      const raw = await provider.generate({ source: input.sourceBytes, prompt: buildPrompt(input.direction, input.output.style), abortSignal: AbortSignal.timeout(105_000) });
      const generated = await normalizeProviderOutput(raw);
      const asset = await storeGeneratedConcept({ sessionId: input.sessionId, source: input.source, ...generated });
      assertLease(await generationJobRepository.update(input.sessionId, input.jobId, (current) => {
        if (current.leaseId !== input.leaseId) return current;
        const completedAt = new Date().toISOString();
        const outputs = current.outputs.map((output) => output.id === input.output.id ? {
          ...output,
          status: "succeeded" as const,
          assetId: asset.id,
          latencyMs: Date.now() - startedAt,
          provider: generated.provider,
          modelId: generated.modelId,
          errorCode: undefined,
          attempts: output.attempts.map((attempt) => attempt.id === attemptId ? { ...attempt, status: "succeeded" as const, completedAt, latencyMs: Date.now() - Date.parse(attempt.startedAt) } : attempt),
        } : output);
        return { ...current, ...outputCounts(outputs), outputs };
      }), input.leaseId);
      generationEvent({ event: "provider.attempt_succeeded", jobId: input.jobId, outputId: input.output.id, attemptId, provider: provider.name, modelId: provider.modelId, latencyMs: Date.now() - Date.parse(attemptStartedAt), estimatedCostMicros: attemptCostMicros });
      return;
    } catch (error) {
      lastError = error instanceof GenerationProviderError ? error : new GenerationProviderError("Concept processing failed.", "CONCEPT_PROCESSING_FAILED", false);
      assertLease(await generationJobRepository.update(input.sessionId, input.jobId, (current) => current.leaseId !== input.leaseId ? current : ({
        ...current,
        outputs: current.outputs.map((output) => output.id === input.output.id ? {
          ...output,
          attempts: output.attempts.map((attempt) => attempt.id === attemptId ? { ...attempt, status: "failed" as const, completedAt: new Date().toISOString(), latencyMs: Date.now() - Date.parse(attempt.startedAt), errorCode: lastError?.code || "PROVIDER_UNAVAILABLE" } : attempt),
        } : output),
      })), input.leaseId);
      generationEvent({ event: "provider.attempt_failed", jobId: input.jobId, outputId: input.output.id, attemptId, provider: provider.name, modelId: provider.modelId, latencyMs: Date.now() - Date.parse(attemptStartedAt), estimatedCostMicros: attemptCostMicros, errorCode: lastError.code }, lastError.retryable ? "warn" : "error");
      if (!lastError.retryable) break;
    }
  }
  assertLease(await generationJobRepository.update(input.sessionId, input.jobId, (current) => {
    if (current.leaseId !== input.leaseId) return current;
    const outputs = current.outputs.map((output) => output.id === input.output.id ? { ...output, status: "failed" as const, latencyMs: Date.now() - startedAt, errorCode: lastError?.code || "PROVIDER_UNAVAILABLE" } : output);
    return { ...current, ...outputCounts(outputs), outputs };
  }), input.leaseId);
}

export async function settleGenerationJobQuota(job: GenerationJob) {
  if (!job.activeQuotaReservationId) return;
  try {
    const incurredCost = Math.max(0, job.estimatedCostMicros - (job.quotaCostBaselineMicros || 0));
    await generationQuotaRepository.settle(job.sessionId, job.activeQuotaReservationId, incurredCost);
    await generationJobRepository.update(job.sessionId, job.id, (current) => current.activeQuotaReservationId === job.activeQuotaReservationId ? { ...current, activeQuotaReservationId: undefined, quotaCostBaselineMicros: undefined } : current);
  } catch (error) {
    generationEvent({ event: "quota.settlement_failed", jobId: job.id, errorCode: error instanceof Error ? error.name : "UNKNOWN" }, "error");
  }
}

function outputCounts(outputs: GenerationJob["outputs"]) {
  return { completedCount: outputs.filter((output) => output.status === "succeeded").length, failedCount: outputs.filter((output) => output.status === "failed").length };
}

function buildPrompt(direction: string, style: string) {
  return `Photorealistically redesign this exact property space in a ${style} direction. Preserve the architecture, camera angle, geometry, and recognizable layout. Apply this client brief: ${direction}. Make the result realistic and buildable in Southwest Florida. No people, text, logos, addresses, or identifying information.`;
}

function safeWorkerError(error: unknown) {
  return error instanceof GenerationProviderError ? error.code : "GENERATION_WORKER_FAILED";
}

function assertLease(job: GenerationJob, leaseId: string) {
  if (job.leaseId !== leaseId) throw new GenerationLeaseLostError();
  return job;
}

class GenerationLeaseLostError extends Error {
  constructor() {
    super("Generation job lease was reclaimed.");
    this.name = "GenerationLeaseLostError";
  }
}

async function runWithConcurrency<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const item = items[nextIndex];
      nextIndex += 1;
      await worker(item);
    }
  }));
}
