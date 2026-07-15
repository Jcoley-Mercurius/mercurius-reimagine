export const PROJECT_STATUSES = ["draft", "concepting", "ready", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROPERTY_TYPES = ["room", "pool", "backyard", "exterior", "other"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const PROJECT_ASSET_ROLES = ["source", "thumbnail", "concept", "depth", "export"] as const;
export type ProjectAssetRole = (typeof PROJECT_ASSET_ROLES)[number];

export type ProjectBrief = {
  styles?: string[];
  budgetRange?: string;
  hurricanePreparedness?: boolean;
  requestedFeatures?: string[];
};

export type ProjectOwner =
  | { kind: "anonymous"; sessionId: string }
  | { kind: "user"; userId: string; createdBySessionId: string };

export type Project = {
  id: string;
  owner: ProjectOwner;
  title: string;
  propertyType: PropertyType;
  status: ProjectStatus;
  brief: ProjectBrief;
  selectedConceptAssetId?: string;
  assets: ProjectAssetReference[];
  createdAt: string;
  updatedAt: string;
};

export type ProjectAssetReference = {
  assetId: string;
  role: ProjectAssetRole;
  sortOrder: number;
};

export type ClientProject = Project & {
  coverImageUrl?: string;
  assetPreviews?: Array<ProjectAssetReference & { imageUrl?: string }>;
};

export type PublicProjectAsset = {
  role: "concept";
  imageUrl: string;
};

export type PublicProject = {
  title: string;
  propertyType: PropertyType;
  status: Exclude<ProjectStatus, "archived">;
  brief: ProjectBrief;
  assets: PublicProjectAsset[];
  createdAt: string;
  updatedAt: string;
};

export type ProjectShare = {
  url: string;
  expiresAt: string;
};

export type VerifiedIdentity = {
  provider: string;
  subject: string;
};

export type AnonymousSessionClaim = {
  sessionId: string;
  userId: string;
  claimedAt: string;
  transferredProjectCount: number;
  alreadyClaimed: boolean;
};
