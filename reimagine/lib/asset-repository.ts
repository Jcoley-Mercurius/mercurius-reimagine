import "server-only";

import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { z } from "zod";
import type { AssetKind, AssetStatus, MediaAsset } from "@/types/assets";
import { ASSET_KINDS } from "@/types/assets";
import { isSessionId } from "@/lib/media-session";

const assetStatuses = [
  "pending-upload",
  "uploaded",
  "validating",
  "ready",
  "rejected",
  "failed",
  "deleted",
] as const satisfies readonly AssetStatus[];

const mediaAssetSchema = z.object({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  kind: z.enum(ASSET_KINDS),
  status: z.enum(assetStatuses),
  pathname: z.string().startsWith("sessions/"),
  contentType: z.string().min(1).max(100),
  size: z.number().int().min(0),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  originalFilename: z.string().max(180).optional(),
  checksum: z.string().max(200).optional(),
  parentAssetId: z.string().uuid().optional(),
  normalizedAssetId: z.string().uuid().optional(),
  thumbnailAssetId: z.string().uuid().optional(),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  failureCode: z.string().max(100).optional(),
});

export interface AssetRepository {
  create(asset: MediaAsset): Promise<void>;
  get(sessionId: string, assetId: string): Promise<MediaAsset | null>;
  update(sessionId: string, assetId: string, patch: Partial<MediaAsset>): Promise<MediaAsset>;
  transition(
    sessionId: string,
    assetId: string,
    expected: readonly AssetStatus[],
    patch: Partial<MediaAsset>,
  ): Promise<{ asset: MediaAsset; transitioned: boolean }>;
}

function manifestPath(sessionId: string, assetId: string) {
  if (!isSessionId(sessionId) || !z.string().uuid().safeParse(assetId).success) {
    throw new AssetRepositoryError("Invalid asset manifest identifiers.", "INVALID_ASSET_ID");
  }
  return `sessions/${sessionId}/manifests/${assetId}.json`;
}

async function readJson(stream: ReadableStream<Uint8Array>) {
  const text = await new Response(stream).text();
  if (text.length > 16_384) throw new AssetRepositoryError("Asset manifest is too large.", "INVALID_ASSET_MANIFEST");
  return JSON.parse(text) as unknown;
}

async function getManifestWithEtag(sessionId: string, assetId: string) {
  const result = await get(manifestPath(sessionId, assetId), {
    access: "private",
    useCache: false,
  });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return {
    asset: mediaAssetSchema.parse(await readJson(result.stream)),
    etag: result.blob.etag,
  };
}

function assertOwnershipPatch(current: MediaAsset, patch: Partial<MediaAsset>) {
  if ((patch.id && patch.id !== current.id) || (patch.sessionId && patch.sessionId !== current.sessionId)) {
    throw new AssetRepositoryError("Asset ownership fields cannot be changed.", "ASSET_OWNERSHIP_IMMUTABLE");
  }
}

async function writeManifest(asset: MediaAsset, etag?: string) {
  await put(manifestPath(asset.sessionId, asset.id), JSON.stringify(asset), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: Boolean(etag),
    contentType: "application/json",
    cacheControlMaxAge: 60,
    ...(etag ? { ifMatch: etag } : {}),
  });
}

export const blobAssetRepository: AssetRepository = {
  async create(asset) {
    const validated = mediaAssetSchema.parse(asset);
    await put(manifestPath(validated.sessionId, validated.id), JSON.stringify(validated), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });
  },

  async get(sessionId, assetId) {
    return (await getManifestWithEtag(sessionId, assetId))?.asset ?? null;
  },

  async update(sessionId, assetId, patch) {
    const current = await getManifestWithEtag(sessionId, assetId);
    if (!current) throw new AssetRepositoryError("Asset manifest was not found.", "ASSET_NOT_FOUND");
    assertOwnershipPatch(current.asset, patch);
    const updated = mediaAssetSchema.parse({ ...current.asset, ...patch, id: current.asset.id, sessionId: current.asset.sessionId });
    await writeManifest(updated, current.etag);
    return updated;
  },

  async transition(sessionId, assetId, expected, patch) {
    const current = await getManifestWithEtag(sessionId, assetId);
    if (!current) throw new AssetRepositoryError("Asset manifest was not found.", "ASSET_NOT_FOUND");
    if (!expected.includes(current.asset.status)) return { asset: current.asset, transitioned: false };
    assertOwnershipPatch(current.asset, patch);
    const updated = mediaAssetSchema.parse({ ...current.asset, ...patch, id: current.asset.id, sessionId: current.asset.sessionId });
    try {
      await writeManifest(updated, current.etag);
      return { asset: updated, transitioned: true };
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError)) throw error;
      const latest = await getManifestWithEtag(sessionId, assetId);
      if (!latest) throw new AssetRepositoryError("Asset manifest was not found.", "ASSET_NOT_FOUND");
      return { asset: latest.asset, transitioned: false };
    }
  },
};

export function toClientAsset(asset: MediaAsset) {
  const { id, kind, status, contentType, width, height, normalizedAssetId, thumbnailAssetId } = asset;
  return { id, kind, status, contentType, width, height, normalizedAssetId, thumbnailAssetId };
}

export function isUploadTerminalStatus(status: AssetStatus) {
  return status === "uploaded" || status === "ready" || status === "rejected" || status === "failed";
}

export function isAssetKind(value: string): value is AssetKind {
  return ASSET_KINDS.includes(value as AssetKind);
}

export class AssetRepositoryError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "AssetRepositoryError";
  }
}
