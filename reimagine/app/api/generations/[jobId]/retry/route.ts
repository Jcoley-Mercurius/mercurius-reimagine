import { after } from "next/server";
import { z } from "zod";
import { generationJobResponse } from "@/lib/generation/concepts";
import { estimateJobReservationMicros } from "@/lib/generation/cost";
import { executeGenerationJob, settleGenerationJobQuota } from "@/lib/generation/executor";
import { generationMaxAttempts } from "@/lib/generation/job";
import { generationJobRepository } from "@/lib/generation/job-repository";
import { generationEvent } from "@/lib/generation/observability";
import { GenerationQuotaError, generationQuotaRepository } from "@/lib/generation/quota-repository";
import { resolveImageProvider } from "@/lib/image-provider";
import { requireMediaSession } from "@/lib/media-session";
import { securityHeaders } from "@/lib/security";

export const maxDuration = 300;

const retrySchema = z.object({ outputIds: z.array(z.string().uuid()).max(6).optional() });

export async function POST(request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  try {
    const session = await requireMediaSession();
    const jobId = z.string().uuid().parse((await params).jobId);
    const input = retrySchema.parse(await request.json().catch(() => ({})));
    let existing = await generationJobRepository.get(session.id, jobId);
    if (!existing) return Response.json({ error: "Generation job not found.", code: "JOB_NOT_FOUND" }, { status: 404, headers: securityHeaders() });
    if (existing.status === "queued" || existing.status === "running") {
      return Response.json({ error: "This generation job is already running.", code: "JOB_ALREADY_RUNNING" }, { status: 409, headers: securityHeaders() });
    }
    if (existing.activeQuotaReservationId) {
      await settleGenerationJobQuota(existing);
      existing = await generationJobRepository.get(session.id, jobId);
      if (!existing || existing.activeQuotaReservationId) throw new QuotaSettlementPendingError();
    }
    const failedIds = new Set(existing.outputs.filter((output) => output.status === "failed" && (!input.outputIds?.length || input.outputIds.includes(output.id))).map((output) => output.id));
    if (!failedIds.size) return Response.json({ error: "There are no matching failed variations to retry.", code: "NO_FAILED_OUTPUTS" }, { status: 400, headers: securityHeaders() });

    const primary = resolveImageProvider(existing.requestedProvider);
    const fallback = existing.fallbackProvider ? resolveImageProvider(existing.fallbackProvider) : undefined;
    const reservationId = `${jobId}:${crypto.randomUUID()}`;
    const reservedCostMicros = estimateJobReservationMicros({ count: failedIds.size, maxAttempts: generationMaxAttempts(), primary, fallback });
    const quota = await generationQuotaRepository.reserve(session.id, { id: reservationId, concepts: failedIds.size, costMicros: reservedCostMicros });
    let job;
    try {
      job = await generationJobRepository.update(session.id, jobId, (current) => {
        if (current.status === "queued" || current.status === "running") throw new RetryConflictError();
        const outputs = current.outputs.map((output) => failedIds.has(output.id) ? { ...output, status: "pending" as const, errorCode: undefined, latencyMs: undefined } : output);
        return {
          ...current,
          outputs,
          status: "queued",
          failedCount: outputs.filter((output) => output.status === "failed").length,
          errorCode: undefined,
          completedAt: undefined,
          leaseId: undefined,
          leaseExpiresAt: undefined,
          activeQuotaReservationId: reservationId,
          quotaCostBaselineMicros: current.estimatedCostMicros,
        };
      });
    } catch (error) {
      await generationQuotaRepository.release(session.id, reservationId).catch(() => undefined);
      throw error;
    }
    generationEvent({ event: "job.retry_queued", jobId, requestedCount: failedIds.size });
    after(() => executeGenerationJob(session.id, job.id));
    return Response.json({ ...await generationJobResponse(session.id, job), quota: quota.quota }, { status: 202, headers: securityHeaders() });
  } catch (error) {
    const invalid = error instanceof z.ZodError;
    const quota = error instanceof GenerationQuotaError;
    const conflict = error instanceof RetryConflictError;
    const settlement = error instanceof QuotaSettlementPendingError;
    return Response.json({ error: invalid ? "The retry request is invalid." : quota ? error.message : conflict ? "This generation job is already running." : settlement ? "Usage accounting is still settling. Please retry shortly." : "The failed variations could not be retried.", code: invalid ? "INVALID_RETRY_REQUEST" : quota ? error.code : conflict ? "JOB_ALREADY_RUNNING" : settlement ? "QUOTA_SETTLEMENT_PENDING" : "JOB_RETRY_FAILED" }, { status: invalid ? 400 : quota ? 429 : conflict ? 409 : settlement ? 503 : 502, headers: securityHeaders() });
  }
}

class RetryConflictError extends Error {}
class QuotaSettlementPendingError extends Error {}
