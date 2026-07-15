import "server-only";

type GenerationEvent = {
  event: string;
  jobId?: string;
  outputId?: string;
  attemptId?: string;
  provider?: string;
  modelId?: string;
  latencyMs?: number;
  estimatedCostMicros?: number;
  errorCode?: string;
  requestedCount?: number;
};

export function generationEvent(input: GenerationEvent, level: "info" | "warn" | "error" = "info") {
  const record = { service: "reimagine-generation", at: new Date().toISOString(), ...input };
  if (level === "error") console.error(record);
  else if (level === "warn") console.warn(record);
  else console.info(record);
}
