import "server-only";

import { z } from "zod";
import { DatabaseConfigurationError } from "@/lib/db/client";
import { MediaSessionError } from "@/lib/media-session";
import { ProjectRepositoryError } from "@/lib/project-repository";
import { securityHeaders } from "@/lib/security";
import { PROJECT_ASSET_ROLES, PROJECT_STATUSES, PROPERTY_TYPES } from "@/types/projects";

const briefSchema = z.object({
  styles: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
  budgetRange: z.string().trim().min(1).max(100).optional(),
  hurricanePreparedness: z.boolean().optional(),
  requestedFeatures: z.array(z.string().trim().min(1).max(160)).max(24).optional(),
}).strict();

export const createProjectSchema = z.object({
  title: z.string().trim().min(1).max(160),
  propertyType: z.enum(PROPERTY_TYPES).default("other"),
  brief: briefSchema.default({}),
  selectedConceptAssetId: z.string().uuid().optional(),
  assets: z.array(z.object({
    assetId: z.string().uuid(),
    role: z.enum(PROJECT_ASSET_ROLES),
    sortOrder: z.number().int().min(0).max(100).default(0),
  }).strict()).max(24).default([]),
}).strict().superRefine((input, context) => {
  const seen = new Set<string>();
  input.assets.forEach((asset, index) => {
    if (seen.has(asset.assetId)) context.addIssue({ code: "custom", path: ["assets", index, "assetId"], message: "Each asset can be attached only once per project." });
    seen.add(asset.assetId);
  });
  if (input.selectedConceptAssetId && !input.assets.some((asset) => asset.assetId === input.selectedConceptAssetId && asset.role === "concept")) {
    context.addIssue({ code: "custom", path: ["selectedConceptAssetId"], message: "Selected concept must be attached as a concept asset." });
  }
});

export const updateProjectSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  propertyType: z.enum(PROPERTY_TYPES).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  brief: briefSchema.optional(),
  selectedConceptAssetId: z.string().uuid().nullable().optional(),
}).strict().refine((input) => Object.keys(input).length > 0, "At least one project field is required.");

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) throw new ProjectApiError("Cross-site project changes are not allowed.", "INVALID_ORIGIN", 403);
}

export function parseProjectId(value: string) {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) throw new ProjectApiError("Project not found.", "PROJECT_NOT_FOUND", 404);
  return parsed.data;
}

export class ProjectApiError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) {
    super(message);
    this.name = "ProjectApiError";
  }
}

export function projectErrorResponse(error: unknown, remaining?: number) {
  const invalid = error instanceof z.ZodError;
  const sessionError = error instanceof MediaSessionError ? error : undefined;
  const configurationError = error instanceof DatabaseConfigurationError ? error : undefined;
  const apiError = error instanceof ProjectApiError ? error : undefined;
  const repositoryError = error instanceof ProjectRepositoryError ? error : undefined;
  const repositoryStatus = repositoryError?.code === "PROJECT_ASSET_CONFLICT" ? 409 : repositoryError?.code === "PROJECT_CONCEPT_NOT_LINKED" ? 400 : 502;
  const status = apiError?.status || (invalid ? 400 : sessionError ? 401 : configurationError ? 503 : repositoryStatus);
  const code = apiError?.code || (invalid ? "INVALID_PROJECT" : sessionError ? sessionError.code : configurationError ? configurationError.code : repositoryError?.code || "PROJECT_REQUEST_FAILED");
  const message = apiError?.message || (invalid ? "The project details are invalid." : sessionError ? "Your private project session has expired." : configurationError ? "Project persistence is not configured." : repositoryError?.message || "The project request could not be completed.");
  if (status >= 500 && !configurationError) console.error("[projects-api] failed", { error: error instanceof Error ? error.name : "unknown" });
  return Response.json({ error: message, code }, { status, headers: securityHeaders(remaining) });
}
