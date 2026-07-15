import "server-only";

import { blobAssetRepository } from "@/lib/asset-repository";
import type { AssetKind, MediaAsset } from "@/types/assets";

export async function requireOwnedReadyAsset(
  sessionId: string,
  assetId: string,
  allowedKinds: readonly AssetKind[],
) {
  const asset = await blobAssetRepository.get(sessionId, assetId);
  if (!asset || asset.status !== "ready" || !allowedKinds.includes(asset.kind)) {
    throw new AssetAccessError("The requested media asset is unavailable.", "ASSET_NOT_READY");
  }
  return asset;
}

export async function resolveRenderableAsset(sessionId: string, assetId: string): Promise<MediaAsset> {
  const asset = await requireOwnedReadyAsset(sessionId, assetId, ["source", "source-normalized", "concept"]);
  if (asset.kind !== "source") return asset;
  if (!asset.normalizedAssetId) {
    throw new AssetAccessError("The source image has no prepared derivative.", "NORMALIZED_ASSET_MISSING");
  }
  return requireOwnedReadyAsset(sessionId, asset.normalizedAssetId, ["source-normalized"]);
}

export class AssetAccessError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "AssetAccessError";
  }
}
