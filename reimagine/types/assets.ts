export const ASSET_KINDS = [
  "source",
  "source-normalized",
  "thumbnail",
  "concept",
  "depth",
  "download",
] as const;

export type AssetKind = (typeof ASSET_KINDS)[number];

export type AssetStatus =
  | "pending-upload"
  | "uploaded"
  | "validating"
  | "ready"
  | "rejected"
  | "failed"
  | "deleted";

export type MediaAsset = {
  id: string;
  sessionId: string;
  kind: AssetKind;
  status: AssetStatus;
  pathname: string;
  contentType: string;
  size: number;
  width?: number;
  height?: number;
  originalFilename?: string;
  checksum?: string;
  parentAssetId?: string;
  normalizedAssetId?: string;
  thumbnailAssetId?: string;
  createdAt: string;
  expiresAt: string;
  failureCode?: string;
};

export type ClientAsset = Pick<
  MediaAsset,
  | "id"
  | "kind"
  | "status"
  | "contentType"
  | "width"
  | "height"
  | "normalizedAssetId"
  | "thumbnailAssetId"
> & {
  previewUrl?: string;
};
