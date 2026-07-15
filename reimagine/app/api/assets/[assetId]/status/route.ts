import { blobAssetRepository, toClientAsset } from "@/lib/asset-repository";
import { requireMediaSession } from "@/lib/media-session";
import { securityHeaders } from "@/lib/security";
import { z } from "zod";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ assetId: string }> },
) {
  try {
    const session = await requireMediaSession();
    const parsed = z.string().uuid().safeParse((await params).assetId);
    if (!parsed.success) {
      return Response.json({ error: "Asset not found.", code: "ASSET_NOT_FOUND" }, { status: 404, headers: securityHeaders() });
    }
    const assetId = parsed.data;
    const asset = await blobAssetRepository.get(session.id, assetId);
    if (!asset) {
      return Response.json({ error: "Asset not found.", code: "ASSET_NOT_FOUND" }, { status: 404, headers: securityHeaders() });
    }
    return Response.json({ asset: toClientAsset(asset) }, { headers: securityHeaders() });
  } catch {
    return Response.json({ error: "A valid media session is required.", code: "MEDIA_SESSION_REQUIRED" }, { status: 401, headers: securityHeaders() });
  }
}
