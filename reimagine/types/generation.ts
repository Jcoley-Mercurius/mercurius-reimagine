import type { ImageProviderName } from "@/lib/image-provider";

export type GenerationJobStatus = "queued" | "running" | "succeeded" | "partial" | "failed" | "cancelled";
export type GenerationOutputStatus = "pending" | "running" | "succeeded" | "failed";

export type GenerationAttempt = {
  id: string;
  provider: ImageProviderName;
  modelId: string;
  status: "running" | "succeeded" | "failed";
  startedAt: string;
  completedAt?: string;
  latencyMs?: number;
  estimatedCostMicros: number;
  errorCode?: string;
};

export type GenerationJobOutput = {
  id: string;
  index: number;
  style: string;
  name: string;
  description: string;
  status: GenerationOutputStatus;
  attemptCount: number;
  provider?: ImageProviderName;
  modelId?: string;
  assetId?: string;
  latencyMs?: number;
  errorCode?: string;
  estimatedCostMicros: number;
  attempts: GenerationAttempt[];
};

export type GenerationJob = {
  id: string;
  sessionId: string;
  sourceAssetId: string;
  status: GenerationJobStatus;
  requestedCount: number;
  completedCount: number;
  failedCount: number;
  direction: string;
  requestFingerprint: string;
  idempotencyKeyHash?: string;
  requestedProvider: ImageProviderName;
  fallbackProvider?: ImageProviderName;
  activeProvider?: ImageProviderName;
  activeModelId?: string;
  outputs: GenerationJobOutput[];
  errorCode?: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  leaseId?: string;
  leaseExpiresAt?: string;
  heartbeatAt?: string;
  activeQuotaReservationId?: string;
  quotaCostBaselineMicros?: number;
  estimatedCostMicros: number;
};

export type ClientGenerationJob = Pick<
  GenerationJob,
  | "id"
  | "status"
  | "requestedCount"
  | "completedCount"
  | "failedCount"
  | "createdAt"
  | "updatedAt"
  | "completedAt"
> & {
  provider?: ImageProviderName;
  model?: string;
  estimatedCostMicros: number;
  outputs: Array<Pick<GenerationJobOutput, "id" | "index" | "status" | "attemptCount" | "provider" | "modelId" | "assetId" | "errorCode">>;
};
