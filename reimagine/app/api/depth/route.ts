import { createFalClient } from "@fal-ai/client";
import sharp from "sharp";
import { z } from "zod";
import { AssetAccessError, resolveRenderableAsset } from "@/lib/asset-access";
import { blobAssetRepository } from "@/lib/asset-repository";
import { buildMediaPath } from "@/lib/media-paths";
import { MediaSessionError, requireMediaSession } from "@/lib/media-session";
import { checkRateLimit, clientIdentifier, securityHeaders } from "@/lib/security";
import { vercelBlobStorage } from "@/lib/storage/vercel-blob";
import type { MediaAsset } from "@/types/assets";

export const maxDuration = 90;

const DEPTH_ENDPOINT = "fal-ai/image-preprocessors/depth-anything/v2" as const;
const MAX_DEPTH_BYTES = 6 * 1024 * 1024;
const depthRequestSchema = z.object({ assetId: z.string().uuid() });

function safeErrorDetails(error: unknown) {
  if (!(error instanceof Error)) return { name: "UnknownError", message: "unknown" };
  return { name: error.name.slice(0, 80), message: error.message.replace(/https?:\/\/\S+/gi, "[redacted-url]").slice(0, 300) };
}

export async function POST(request: Request) {
  const traceId = crypto.randomUUID();
  const rate = checkRateLimit(`depth:${clientIdentifier(request)}`, 8, 60 * 60_000);
  if (!rate.allowed) return Response.json({ error: "You’ve reached the hourly depth-preview limit.", code: "RATE_LIMITED" }, { status: 429, headers: securityHeaders(0) });
  if (!process.env.FAL_KEY) {
    console.warn("[depth] configuration missing", { traceId, provider: "fal", endpoint: DEPTH_ENDPOINT });
    return Response.json({ error: "Hosted depth estimation is not configured. Add FAL_KEY to .env.local and restart the server.", code: "DEPTH_NOT_CONFIGURED", traceId }, { status: 503, headers: securityHeaders(rate.remaining) });
  }

  try {
    const session = await requireMediaSession();
    const input = depthRequestSchema.parse(await request.json());
    const source = await resolveRenderableAsset(session.id, input.assetId);
    const inputUrl = await vercelBlobStorage.createReadUrl(source.pathname, 15 * 60);
    console.info("[depth] inference started", { traceId, provider: "fal", endpoint: DEPTH_ENDPOINT, assetId: source.id, bytes: source.size });
    const fal = createFalClient({ credentials: process.env.FAL_KEY });
    const result = await fal.subscribe(DEPTH_ENDPOINT, {
      input: { image_url: inputUrl },
      abortSignal: request.signal,
      startTimeout: 45,
      storageSettings: { expiresIn: 900 },
    });
    const depthFile = result.data.image;
    if (!depthFile?.url) throw new Error("Depth provider returned no image URL.");

    const depthResponse = await fetch(depthFile.url, { signal: request.signal, cache: "no-store" });
    if (!depthResponse.ok) throw new Error(`Depth download failed with ${depthResponse.status}.`);
    const providerBytes = new Uint8Array(await depthResponse.arrayBuffer());
    if (providerBytes.byteLength === 0 || providerBytes.byteLength > MAX_DEPTH_BYTES) throw new Error("Depth map size is invalid.");
    const depthBytes = await sharp(providerBytes, { limitInputPixels: 40_000_000 }).png({ compressionLevel: 8 }).toBuffer();
    const metadata = await sharp(depthBytes).metadata();
    if (!metadata.width || !metadata.height) throw new Error("Depth map dimensions are invalid.");

    const assetId = crypto.randomUUID();
    const pathname = buildMediaPath({ sessionId: session.id, assetId, kind: "depth", contentType: "image/png", variant: "map" });
    const stored = await vercelBlobStorage.put(pathname, depthBytes, { contentType: "image/png", cacheControlMaxAge: 60, abortSignal: request.signal });
    const asset: MediaAsset = {
      id: assetId,
      sessionId: session.id,
      kind: "depth",
      status: "ready",
      pathname: stored.pathname,
      contentType: "image/png",
      size: stored.size,
      width: metadata.width,
      height: metadata.height,
      parentAssetId: input.assetId,
      createdAt: new Date().toISOString(),
      expiresAt: source.expiresAt,
    };
    await blobAssetRepository.create(asset);
    const mapUrl = await vercelBlobStorage.createReadUrl(stored.pathname, 60 * 60);

    console.info("[depth] inference completed", { traceId, providerRequestId: result.requestId, assetId, width: metadata.width, height: metadata.height, bytes: stored.size });
    return Response.json({ assetId, mapUrl, provider: "depth-anything-v2-small", kind: "relative", width: metadata.width, height: metadata.height, requestId: result.requestId, traceId }, { headers: securityHeaders(rate.remaining) });
  } catch (error) {
    const aborted = request.signal.aborted;
    const invalidRequest = error instanceof z.ZodError;
    const unauthorized = error instanceof MediaSessionError;
    const missingAsset = error instanceof AssetAccessError;
    const details = safeErrorDetails(error);
    console.error("[depth] inference failed", { traceId, provider: "fal", endpoint: DEPTH_ENDPOINT, aborted, ...details });
    const status = aborted ? 499 : invalidRequest ? 400 : unauthorized ? 401 : missingAsset ? 404 : 502;
    const code = aborted ? "DEPTH_CANCELLED" : invalidRequest ? "INVALID_REQUEST" : unauthorized ? "MEDIA_SESSION_REQUIRED" : missingAsset ? error.code : "DEPTH_PROVIDER_FAILED";
    const message = aborted ? "Depth estimation was cancelled." : invalidRequest ? "The depth request is invalid." : unauthorized ? "Your private media session has expired." : missingAsset ? "The selected concept is unavailable." : "Depth estimation is temporarily unavailable.";
    return Response.json({ error: message, code, traceId }, { status, headers: securityHeaders(rate.remaining) });
  }
}
