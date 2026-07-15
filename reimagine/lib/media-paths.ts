import "server-only";

import type { AssetKind } from "@/types/assets";
import { isSessionId } from "@/lib/media-session";

const EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

const KIND_DIRECTORIES: Record<AssetKind, string> = {
  source: "sources",
  "source-normalized": "sources",
  thumbnail: "thumbnails",
  concept: "concepts",
  depth: "depth",
  download: "downloads",
};

export function extensionForContentType(contentType: string) {
  const extension = EXTENSIONS[contentType as keyof typeof EXTENSIONS];
  if (!extension) throw new Error(`Unsupported media content type: ${contentType}`);
  return extension;
}

export function buildMediaPath(input: {
  sessionId: string;
  assetId: string;
  kind: AssetKind;
  contentType: string;
  variant?: string;
}) {
  if (!isSessionId(input.sessionId) || !isUuid(input.assetId)) {
    throw new Error("Cannot build a media path from invalid identifiers.");
  }

  const variant = input.variant ? sanitizeSegment(input.variant) : input.kind;
  const extension = extensionForContentType(input.contentType);
  return `sessions/${input.sessionId}/${KIND_DIRECTORIES[input.kind]}/${input.assetId}/${variant}.${extension}`;
}

function sanitizeSegment(value: string) {
  const clean = value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (!clean) throw new Error("Media path variant cannot be empty.");
  return clean.slice(0, 64);
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
