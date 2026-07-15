import "server-only";

import { z } from "zod";
import { blobAssetRepository } from "@/lib/asset-repository";
import { vercelBlobStorage } from "@/lib/storage/vercel-blob";

export const uploadIntentSchema = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  size: z.number().int().positive().max(10 * 1024 * 1024),
});

export const uploadTokenPayloadSchema = z.object({
  assetId: z.string().uuid(),
  sessionId: z.string().uuid(),
});

export function sanitizeDisplayFilename(filename: string) {
  return filename
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f/\\<>:"|?*]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180) || "upload";
}

export async function confirmUploadedAsset(input: {
  sessionId: string;
  assetId: string;
  pathname?: string;
}) {
  const asset = await blobAssetRepository.get(input.sessionId, input.assetId);
  if (!asset) throw new UploadError("Upload record was not found.", "ASSET_NOT_FOUND");
  if (input.pathname && input.pathname !== asset.pathname) {
    throw new UploadError("Uploaded media did not match its reserved path.", "UPLOAD_PATH_MISMATCH");
  }
  if (!["pending-upload", "uploaded", "validating", "ready"].includes(asset.status)) {
    throw new UploadError("Upload cannot be confirmed in its current state.", "INVALID_UPLOAD_STATE");
  }
  if (asset.status !== "pending-upload") return asset;

  const stored = await vercelBlobStorage.head(asset.pathname);
  if (stored.contentType !== asset.contentType || stored.size < 1 || stored.size > 10 * 1024 * 1024) {
    await blobAssetRepository.update(input.sessionId, input.assetId, {
      status: "rejected",
      failureCode: "INVALID_UPLOADED_OBJECT",
      size: stored.size,
    });
    throw new UploadError("Uploaded media failed validation.", "INVALID_UPLOADED_OBJECT");
  }

  const transitioned = await blobAssetRepository.transition(input.sessionId, input.assetId, ["pending-upload"], {
    status: "uploaded",
    size: stored.size,
  });
  return transitioned.asset;
}

export class UploadError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "UploadError";
  }
}
