import "server-only";

import type { ResolvedImageProvider } from "@/lib/image-provider";

const DEFAULT_COST_MICROS = 50_000;

export function estimatedAttemptCostMicros(provider: Pick<ResolvedImageProvider, "name" | "modelId">) {
  const providerOverride = readMicros(`REIMAGINE_COST_MICROS_${provider.name.toUpperCase()}`);
  if (providerOverride !== undefined) return providerOverride;

  // xAI currently lists Grok Imagine image input + output at $0.022 total.
  if (provider.name === "xai" && provider.modelId === "grok-imagine-image") return 22_000;
  if (provider.name === "gateway" && provider.modelId.includes("grok-imagine-image")) return 22_000;
  return readMicros("REIMAGINE_COST_MICROS_DEFAULT") ?? DEFAULT_COST_MICROS;
}

export function estimateJobReservationMicros(input: {
  count: number;
  maxAttempts: number;
  primary: Pick<ResolvedImageProvider, "name" | "modelId">;
  fallback?: Pick<ResolvedImageProvider, "name" | "modelId">;
}) {
  const maximumAttemptCost = Math.max(
    estimatedAttemptCostMicros(input.primary),
    input.fallback ? estimatedAttemptCostMicros(input.fallback) : 0,
  );
  return input.count * input.maxAttempts * maximumAttemptCost;
}

function readMicros(name: string) {
  const raw = process.env[name];
  if (!raw) return undefined;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
