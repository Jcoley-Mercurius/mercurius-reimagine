import { after } from "next/server";
import { z } from "zod";
import { AssetAccessError, resolveRenderableAsset } from "@/lib/asset-access";
import { generationJobResponse } from "@/lib/generation/concepts";
import { estimateJobReservationMicros } from "@/lib/generation/cost";
import { executeGenerationJob } from "@/lib/generation/executor";
import { createGenerationJob, generationJobId, generationMaxAttempts, generationRequestFingerprint, isGenerationStale } from "@/lib/generation/job";
import { generationJobRepository } from "@/lib/generation/job-repository";
import { generationEvent } from "@/lib/generation/observability";
import { GenerationQuotaError, generationQuotaRepository } from "@/lib/generation/quota-repository";
import { resolveFallbackProvider, resolveImageProvider } from "@/lib/image-provider";
import { MediaSessionError, requireMediaSession } from "@/lib/media-session";
import { checkRateLimit, clientIdentifier, moderateText, securityHeaders } from "@/lib/security";
import { StorageError } from "@/lib/storage/vercel-blob";

export const maxDuration = 300;

const generationRequestSchema = z.object({
  sourceAssetId: z.string().uuid(),
  direction: z.string().min(1).max(1_500),
  count: z.number().int().min(1).max(6).default(3),
  styles: z.array(z.string().min(1).max(80)).max(6).default([]),
});

const DEFAULT_STYLES = ["elegant coastal", "refined modern tropical", "storm-smart low-maintenance", "quiet luxury", "fresh contemporary", "timeless Florida"];

export async function POST(request: Request) {
  let rateRemaining: number | undefined;
  try {
    const session = await requireMediaSession();
    const input = generationRequestSchema.parse(await request.json());
    const idempotencyKey = validIdempotencyKey(request.headers.get("idempotency-key"));
    const direction = moderateText(input.direction);
    const requestedStyles = input.styles.map((style) => moderateText(style)).filter((style) => style.safe).map((style) => style.clean);
    if (!direction.safe) return Response.json({ error: "That design direction didn’t pass the safety check.", code: "UNSAFE_PROMPT" }, { status: 400, headers: securityHeaders() });

    await resolveRenderableAsset(session.id, input.sourceAssetId);
    const styles = Array.from({ length: input.count }, (_, index) => requestedStyles[index % Math.max(requestedStyles.length, 1)] || DEFAULT_STYLES[index]);
    if (idempotencyKey) {
      const existing = await generationJobRepository.get(session.id, generationJobId(session.id, idempotencyKey));
      if (existing) {
        const fingerprint = generationRequestFingerprint(input.sourceAssetId, direction.clean, styles);
        if (existing.requestFingerprint !== fingerprint) throw new GenerationRouteError("That idempotency key was already used for a different request.", "IDEMPOTENCY_CONFLICT", 409);
        if (existing.status === "queued" || isGenerationStale(existing)) after(() => executeGenerationJob(session.id, existing.id));
        const terminal = ["succeeded", "partial", "failed", "cancelled"].includes(existing.status);
        return Response.json(await generationJobResponse(session.id, existing), { status: terminal ? 200 : 202, headers: securityHeaders() });
      }
    }

    const primary = resolveImageProvider();
    if (primary.name === "demo") {
      return Response.json({ concepts: [], demo: true, provider: "demo", warning: "No image provider credentials are configured; showing local concept previews." }, { headers: securityHeaders() });
    }
    const fallback = resolveFallbackProvider(primary.name);
    const candidate = createGenerationJob({ sessionId: session.id, sourceAssetId: input.sourceAssetId, direction: direction.clean, styles, provider: primary, fallback, idempotencyKey });

    const rate = checkRateLimit(`generate:${clientIdentifier(request)}`, 4, 60 * 60_000);
    rateRemaining = rate.remaining;
    if (!rate.allowed) return Response.json({ error: "You’ve reached the hourly request limit. Please try again later.", code: "RATE_LIMITED" }, { status: 429, headers: securityHeaders(0) });

    const reservedCostMicros = estimateJobReservationMicros({ count: input.count, maxAttempts: generationMaxAttempts(), primary, fallback });
    const quota = await generationQuotaRepository.reserve(session.id, { id: candidate.id, concepts: input.count, costMicros: reservedCostMicros });
    candidate.activeQuotaReservationId = candidate.id;
    candidate.quotaCostBaselineMicros = 0;
    let reservation: Awaited<ReturnType<typeof generationJobRepository.createOrGet>>;
    try {
      reservation = await generationJobRepository.createOrGet(candidate);
    } catch (error) {
      await generationQuotaRepository.release(session.id, candidate.id).catch(() => undefined);
      throw error;
    }
    if (!reservation.created && reservation.job.requestFingerprint !== candidate.requestFingerprint) {
      throw new GenerationRouteError("That idempotency key was already used for a different request.", "IDEMPOTENCY_CONFLICT", 409);
    }

    const shouldDispatch = reservation.created || reservation.job.status === "queued" || isGenerationStale(reservation.job);
    if (shouldDispatch) after(() => executeGenerationJob(session.id, reservation.job.id));
    generationEvent({ event: reservation.created ? "job.queued" : "job.replayed", jobId: reservation.job.id, requestedCount: reservation.job.requestedCount });
    const response = { ...await generationJobResponse(session.id, reservation.job), quota: quota.quota };
    const terminal = ["succeeded", "partial", "failed", "cancelled"].includes(reservation.job.status);
    return Response.json(response, { status: terminal ? 200 : 202, headers: securityHeaders(rateRemaining) });
  } catch (error) {
    return generationErrorResponse(error, rateRemaining);
  }
}

function validIdempotencyKey(value: string | null) {
  if (!value) return undefined;
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(value)) throw new GenerationRouteError("The idempotency key is invalid.", "INVALID_IDEMPOTENCY_KEY", 400);
  return value;
}

function generationErrorResponse(error: unknown, remaining?: number) {
  const invalidRequest = error instanceof z.ZodError;
  const unauthorized = error instanceof MediaSessionError;
  const missingAsset = error instanceof AssetAccessError;
  const routeError = error instanceof GenerationRouteError ? error : undefined;
  const quotaError = error instanceof GenerationQuotaError;
  const storageUnavailable = error instanceof StorageError && error.code === "STORAGE_NOT_CONFIGURED";
  const configuration = error instanceof Error && /configured|Unsupported image provider|source-image editing/.test(error.message);
  if (quotaError) generationEvent({ event: "quota.denied", errorCode: error.code }, "warn");
  else if (!routeError) console.error("Reimagine generation request failed", { error: error instanceof Error ? error.name : "unknown" });
  const status = routeError ? routeError.status : quotaError ? 429 : invalidRequest ? 400 : unauthorized ? 401 : missingAsset ? 404 : configuration || storageUnavailable ? 503 : 502;
  const code = routeError ? routeError.code : quotaError ? error.code : invalidRequest ? "INVALID_REQUEST" : unauthorized ? "MEDIA_SESSION_REQUIRED" : missingAsset ? error.code : configuration ? "CONFIGURATION_ERROR" : storageUnavailable ? error.code : "GENERATION_FAILED";
  const message = routeError ? routeError.message : quotaError ? error.message : invalidRequest ? "The generation request is invalid." : unauthorized ? "Your private media session has expired. Upload the photo again." : missingAsset ? "The prepared source image is unavailable." : configuration || storageUnavailable ? "Image generation is not configured correctly." : "Concept generation could not be queued safely. Please try again.";
  return Response.json({ error: message, code }, { status, headers: securityHeaders(remaining) });
}

class GenerationRouteError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
    this.name = "GenerationRouteError";
  }
}
