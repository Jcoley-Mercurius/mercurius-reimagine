export type DepthProvider = "depth-anything-v2-small" | "midas-small" | "marigold" | "local-preview";

export type DepthEstimate = {
  assetId?: string;
  mapUrl: string;
  provider: DepthProvider;
  kind: "relative" | "metric";
  width: number;
  height: number;
  confidenceUrl?: string;
};

export type DepthRequest = {
  assetId: string;
  projectId: string;
  quality: "preview" | "standard" | "high";
};

// Production implementations should satisfy this boundary whether inference is
// browser-side, a hosted GPU endpoint, or an asynchronous processing service.
export interface DepthEstimator {
  estimate(request: DepthRequest, signal?: AbortSignal): Promise<DepthEstimate>;
}
