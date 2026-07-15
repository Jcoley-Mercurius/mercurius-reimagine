import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { blobAssetRepository } from "@/lib/asset-repository";
import { getMediaSession } from "@/lib/media-session";
import { normalizeSourceAsset } from "@/lib/media-validation";
import { confirmUploadedAsset, uploadTokenPayloadSchema } from "@/lib/upload";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"];

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as HandleUploadBody;
    const browserSession = body.type === "blob.generate-client-token" ? await getMediaSession() : null;

    const response = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (!browserSession) throw new Error("A valid media session is required.");
        const payload = uploadTokenPayloadSchema.parse(JSON.parse(clientPayload || "{}"));
        if (payload.sessionId !== browserSession.id) throw new Error("Upload session mismatch.");
        const asset = await blobAssetRepository.get(browserSession.id, payload.assetId);
        if (!asset || asset.status !== "pending-upload" || asset.pathname !== pathname) {
          throw new Error("Upload reservation is invalid.");
        }
        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: MAX_IMAGE_BYTES,
          addRandomSuffix: false,
          allowOverwrite: false,
          cacheControlMaxAge: 60,
          validUntil: Date.now() + 10 * 60_000,
          tokenPayload: JSON.stringify(payload),
          ...(process.env.VERCEL_BLOB_CALLBACK_URL ? { callbackUrl: `${process.env.VERCEL_BLOB_CALLBACK_URL.replace(/\/$/, "")}/api/uploads` } : {}),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const payload = uploadTokenPayloadSchema.parse(JSON.parse(tokenPayload || "{}"));
        await confirmUploadedAsset({ ...payload, pathname: blob.pathname });
        await normalizeSourceAsset(payload.sessionId, payload.assetId);
      },
    });
    return Response.json(response);
  } catch (error) {
    console.error("[upload] handshake failed", { error: error instanceof Error ? error.name : "unknown" });
    return Response.json({ error: "The upload could not be authorized.", code: "UPLOAD_AUTHORIZATION_FAILED" }, { status: 400 });
  }
}
