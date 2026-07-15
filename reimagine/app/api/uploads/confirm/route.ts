import { z } from "zod";
import { toClientAsset } from "@/lib/asset-repository";
import { requireMediaSession } from "@/lib/media-session";
import { normalizeSourceAsset } from "@/lib/media-validation";
import { securityHeaders } from "@/lib/security";
import { confirmUploadedAsset, UploadError } from "@/lib/upload";

const confirmSchema = z.object({
  assetId: z.string().uuid(),
  pathname: z.string().startsWith("sessions/").max(500),
});

export async function POST(request: Request) {
  try {
    const session = await requireMediaSession();
    const input = confirmSchema.parse(await request.json());
    await confirmUploadedAsset({ sessionId: session.id, ...input });
    const asset = await normalizeSourceAsset(session.id, input.assetId);
    return Response.json({ asset: toClientAsset(asset) }, { headers: securityHeaders() });
  } catch (error) {
    const status = error instanceof UploadError && error.code === "ASSET_NOT_FOUND" ? 404 : 400;
    return Response.json({ error: "The uploaded photo could not be confirmed.", code: error instanceof UploadError ? error.code : "UPLOAD_CONFIRMATION_FAILED" }, { status, headers: securityHeaders() });
  }
}
