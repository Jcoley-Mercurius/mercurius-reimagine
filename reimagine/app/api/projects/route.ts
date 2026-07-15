import { blobAssetRepository } from "@/lib/asset-repository";
import { resolveProjectAccess } from "@/lib/auth/identity";
import { assertSameOrigin, createProjectSchema, ProjectApiError, projectErrorResponse } from "@/lib/project-api";
import { presentProject, presentProjects } from "@/lib/project-presenter";
import { projectRepository } from "@/lib/project-repository";
import { checkRateLimit, clientIdentifier, securityHeaders } from "@/lib/security";

export async function GET() {
  try {
    const access = await resolveProjectAccess();
    if (!access) throw new ProjectApiError("Sign in or start a private project session.", "PROJECT_ACCESS_REQUIRED", 401);
    return Response.json({ projects: await presentProjects(await projectRepository.list(access)) }, { headers: securityHeaders() });
  } catch (error) {
    return projectErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const rate = checkRateLimit(`projects:create:${clientIdentifier(request)}`, 20, 60 * 60_000);
  if (!rate.allowed) return Response.json({ error: "Too many projects were created. Please try again later.", code: "RATE_LIMITED" }, { status: 429, headers: securityHeaders(0) });
  try {
    assertSameOrigin(request);
    const access = await resolveProjectAccess({ ensureMediaSession: true, claimMediaSession: true });
    if (!access?.sessionId) throw new ProjectApiError("A private project session could not be created.", "PROJECT_SESSION_REQUIRED", 401);
    const input = createProjectSchema.parse(await request.json());
    for (const reference of input.assets) {
      const asset = await blobAssetRepository.get(access.sessionId, reference.assetId);
      if (!asset || asset.status !== "ready") throw new ProjectApiError("One or more project assets are unavailable.", "PROJECT_ASSET_UNAVAILABLE", 400);
      if (!(ROLE_KINDS[reference.role] as readonly string[]).includes(asset.kind)) throw new ProjectApiError("A project asset has the wrong role.", "PROJECT_ASSET_ROLE_INVALID", 400);
    }
    const project = await projectRepository.create(access, input);
    return Response.json({ project: await presentProject(project, true) }, { status: 201, headers: securityHeaders(rate.remaining) });
  } catch (error) {
    return projectErrorResponse(error, rate.remaining);
  }
}

const ROLE_KINDS = {
  source: ["source", "source-normalized"],
  thumbnail: ["thumbnail"],
  concept: ["concept"],
  depth: ["depth"],
  export: ["download"],
} as const;
