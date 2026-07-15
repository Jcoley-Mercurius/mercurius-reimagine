import "server-only";

import { createHash } from "node:crypto";
import sharp from "sharp";
import { blobAssetRepository } from "@/lib/asset-repository";
import { getMediaConfig } from "@/lib/media-config";
import { buildMediaPath } from "@/lib/media-paths";
import { vercelBlobStorage } from "@/lib/storage/vercel-blob";
import type { MediaAsset } from "@/types/assets";

const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const MAX_SOURCE_DIMENSION = 12_000;
const MAX_SOURCE_PIXELS = 40_000_000;
const THUMBNAIL_DIMENSION = 1_200;

type SupportedImageType = "image/jpeg" | "image/png" | "image/webp";

export async function normalizeSourceAsset(sessionId: string, assetId: string): Promise<MediaAsset> {
  const claimed = await blobAssetRepository.transition(sessionId, assetId, ["uploaded"], {
    status: "validating",
    failureCode: undefined,
  });
  if (!claimed.transitioned) return claimed.asset;

  const source = claimed.asset;
  try {
    if (source.kind !== "source") throw new MediaValidationError("Only source images can be normalized.", "INVALID_ASSET_KIND");
    const bytes = await vercelBlobStorage.read(source.pathname, { maxBytes: MAX_SOURCE_BYTES, useCache: false });
    const detectedType = detectImageType(bytes);
    if (!detectedType || detectedType !== source.contentType) {
      throw new MediaValidationError("The image contents do not match the declared format.", "IMAGE_TYPE_MISMATCH");
    }

    const input = sharp(bytes, { failOn: "warning", limitInputPixels: MAX_SOURCE_PIXELS });
    const metadata = await input.metadata();
    validateMetadata(metadata.width, metadata.height, metadata.pages);

    const normalizedBytes = await input
      .rotate()
      .resize({
        width: getMediaConfig().maxImageDimension,
        height: getMediaConfig().maxImageDimension,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 90, effort: 4 })
      .toBuffer();
    const normalizedMetadata = await sharp(normalizedBytes).metadata();
    if (!normalizedMetadata.width || !normalizedMetadata.height) {
      throw new MediaValidationError("The normalized image has invalid dimensions.", "NORMALIZED_IMAGE_INVALID");
    }

    const thumbnailBytes = await sharp(normalizedBytes)
      .resize({ width: THUMBNAIL_DIMENSION, height: THUMBNAIL_DIMENSION, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();
    const thumbnailMetadata = await sharp(thumbnailBytes).metadata();

    const normalizedId = crypto.randomUUID();
    const thumbnailId = crypto.randomUUID();
    const normalizedPath = buildMediaPath({ sessionId, assetId: normalizedId, kind: "source-normalized", contentType: "image/webp", variant: "normalized" });
    const thumbnailPath = buildMediaPath({ sessionId, assetId: thumbnailId, kind: "thumbnail", contentType: "image/webp", variant: "thumbnail" });
    const [normalizedStored, thumbnailStored] = await Promise.all([
      vercelBlobStorage.put(normalizedPath, normalizedBytes, { contentType: "image/webp", cacheControlMaxAge: 60 }),
      vercelBlobStorage.put(thumbnailPath, thumbnailBytes, { contentType: "image/webp", cacheControlMaxAge: 60 }),
    ]);

    const normalizedAsset: MediaAsset = {
      id: normalizedId,
      sessionId,
      kind: "source-normalized",
      status: "ready",
      pathname: normalizedStored.pathname,
      contentType: "image/webp",
      size: normalizedStored.size,
      width: normalizedMetadata.width,
      height: normalizedMetadata.height,
      checksum: createHash("sha256").update(normalizedBytes).digest("hex"),
      parentAssetId: source.id,
      createdAt: new Date().toISOString(),
      expiresAt: source.expiresAt,
    };
    const thumbnailAsset: MediaAsset = {
      id: thumbnailId,
      sessionId,
      kind: "thumbnail",
      status: "ready",
      pathname: thumbnailStored.pathname,
      contentType: "image/webp",
      size: thumbnailStored.size,
      width: thumbnailMetadata.width,
      height: thumbnailMetadata.height,
      parentAssetId: source.id,
      createdAt: new Date().toISOString(),
      expiresAt: source.expiresAt,
    };
    await Promise.all([
      blobAssetRepository.create(normalizedAsset),
      blobAssetRepository.create(thumbnailAsset),
    ]);

    const completed = await blobAssetRepository.transition(sessionId, assetId, ["validating"], {
      status: "ready",
      width: normalizedMetadata.width,
      height: normalizedMetadata.height,
      normalizedAssetId: normalizedId,
      thumbnailAssetId: thumbnailId,
      failureCode: undefined,
    });
    if (!completed.transitioned && completed.asset.status !== "ready") {
      throw new MediaValidationError("The source image state changed during normalization.", "NORMALIZATION_STATE_CONFLICT");
    }
    await deleteOriginalSafely(source.pathname, source.id);
    return completed.asset;
  } catch (error) {
    const known = error instanceof MediaValidationError;
    const status = known ? "rejected" : "failed";
    const failureCode = known ? error.code : "NORMALIZATION_FAILED";
    const failed = await blobAssetRepository.transition(sessionId, assetId, ["validating"], { status, failureCode });
    await deleteOriginalSafely(source.pathname, source.id);
    if (!known) console.error("[media-normalization] failed", { assetId: source.id, error: error instanceof Error ? error.name : "unknown" });
    return failed.asset;
  }
}

export function detectImageType(bytes: Uint8Array): SupportedImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => bytes[index] === value)) return "image/png";
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "image/webp";
  return null;
}

function validateMetadata(width?: number, height?: number, pages?: number) {
  if (!width || !height) throw new MediaValidationError("The image has no valid dimensions.", "IMAGE_DIMENSIONS_INVALID");
  if (width > MAX_SOURCE_DIMENSION || height > MAX_SOURCE_DIMENSION || width * height > MAX_SOURCE_PIXELS) {
    throw new MediaValidationError("The decoded image dimensions are too large.", "IMAGE_DIMENSIONS_EXCEEDED");
  }
  if (pages && pages > 1) throw new MediaValidationError("Animated or multi-page images are not supported.", "MULTI_PAGE_IMAGE_UNSUPPORTED");
}

function ascii(bytes: Uint8Array, start: number, end: number) {
  return String.fromCharCode(...bytes.subarray(start, end));
}

async function deleteOriginalSafely(pathname: string, assetId: string) {
  try {
    await vercelBlobStorage.delete(pathname);
  } catch (error) {
    console.warn("[media-normalization] original cleanup failed", { assetId, error: error instanceof Error ? error.name : "unknown" });
  }
}

export class MediaValidationError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "MediaValidationError";
  }
}
