import { blobAssetRepository, toClientAsset } from "@/lib/asset-repository";
import { mediaExpiresAt } from "@/lib/media-config";
import { buildMediaPath } from "@/lib/media-paths";
import { getOrCreateMediaSession } from "@/lib/media-session";
import { checkRateLimit, clientIdentifier, securityHeaders } from "@/lib/security";
import { sanitizeDisplayFilename, uploadIntentSchema } from "@/lib/upload";

export async function POST(request: Request) {
  const rate = checkRateLimit(`upload-intent:${clientIdentifier(request)}`, 10, 60 * 60_000);
  if (!rate.allowed) {
    return Response.json({ error: "Too many uploads. Please try again later.", code: "UPLOAD_RATE_LIMITED" }, { status: 429, headers: securityHeaders(0) });
  }

  try {
    const input = uploadIntentSchema.parse(await request.json());
    const session = await getOrCreateMediaSession();
    const assetId = crypto.randomUUID();
    const pathname = buildMediaPath({
      sessionId: session.id,
      assetId,
      kind: "source",
      contentType: input.contentType,
      variant: "original",
    });
    const now = new Date();
    const asset = {
      id: assetId,
      sessionId: session.id,
      kind: "source" as const,
      status: "pending-upload" as const,
      pathname,
      contentType: input.contentType,
      size: 0,
      originalFilename: sanitizeDisplayFilename(input.filename),
      createdAt: now.toISOString(),
      expiresAt: mediaExpiresAt(now).toISOString(),
    };
    await blobAssetRepository.create(asset);
    return Response.json({ asset: toClientAsset(asset), pathname }, { status: 201, headers: securityHeaders(rate.remaining) });
  } catch (error) {
    console.error("[upload-intent] failed", { error: error instanceof Error ? error.name : "unknown" });
    return Response.json({ error: "The upload could not be prepared.", code: "UPLOAD_INTENT_FAILED" }, { status: 400, headers: securityHeaders(rate.remaining) });
  }
}
