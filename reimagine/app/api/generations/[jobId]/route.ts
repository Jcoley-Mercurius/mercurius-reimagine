import { after } from "next/server";
import { z } from "zod";
import { generationJobResponse } from "@/lib/generation/concepts";
import { executeGenerationJob, settleGenerationJobQuota } from "@/lib/generation/executor";
import { isGenerationStale, isGenerationTerminal } from "@/lib/generation/job";
import { generationJobRepository } from "@/lib/generation/job-repository";
import { requireMediaSession } from "@/lib/media-session";
import { securityHeaders } from "@/lib/security";

export const maxDuration = 300;

export async function GET(_request: Request, { params }: { params: Promise<{ jobId: string }> }) {
  try {
    const session = await requireMediaSession();
    const parsed = z.string().uuid().safeParse((await params).jobId);
    if (!parsed.success) return Response.json({ error: "Generation job not found.", code: "JOB_NOT_FOUND" }, { status: 404, headers: securityHeaders() });
    const job = await generationJobRepository.get(session.id, parsed.data);
    if (!job) return Response.json({ error: "Generation job not found.", code: "JOB_NOT_FOUND" }, { status: 404, headers: securityHeaders() });
    if (job.status === "queued" || isGenerationStale(job)) after(() => executeGenerationJob(session.id, job.id));
    else if (isGenerationTerminal(job.status) && job.activeQuotaReservationId) after(() => settleGenerationJobQuota(job));
    return Response.json(await generationJobResponse(session.id, job), { headers: securityHeaders() });
  } catch (error) {
    console.error("[generation-status] failed", { error: error instanceof Error ? error.name : "unknown" });
    return Response.json({ error: "The generation status is temporarily unavailable.", code: "JOB_STATUS_FAILED" }, { status: 502, headers: securityHeaders() });
  }
}
