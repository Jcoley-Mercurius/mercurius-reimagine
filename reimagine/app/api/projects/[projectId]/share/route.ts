import { resolveProjectAccess } from "@/lib/auth/identity";
import { assertSameOrigin, parseProjectId, ProjectApiError, projectErrorResponse } from "@/lib/project-api";
import { projectShareRepository } from "@/lib/project-share-repository";
import { checkRateLimit, clientIdentifier, securityHeaders } from "@/lib/security";

type ShareRouteContext = { params: Promise<{ projectId: string }> };

export async function POST(request: Request, { params }: ShareRouteContext) {
  const rate = checkRateLimit(`projects:share:${clientIdentifier(request)}`, 20, 60 * 60_000);
  if (!rate.allowed) return Response.json({ error: "Too many share links were created. Please try again later.", code: "RATE_LIMITED" }, { status: 429, headers: securityHeaders(0) });
  try {
    assertSameOrigin(request);
    const access = await resolveProjectAccess();
    if (!access) throw new ProjectApiError("Sign in or open your private project session.", "PROJECT_ACCESS_REQUIRED", 401);
    const projectId = parseProjectId((await params).projectId);
    const share = await projectShareRepository.create(access, projectId);
    if (!share) throw new ProjectApiError("Project not found.", "PROJECT_NOT_FOUND", 404);
    const url = `/share/${share.token}`;
    return Response.json({ share: { url, expiresAt: share.expiresAt } }, { status: 201, headers: securityHeaders(rate.remaining) });
  } catch (error) {
    return projectErrorResponse(error, rate.remaining);
  }
}

export async function DELETE(request: Request, { params }: ShareRouteContext) {
  try {
    assertSameOrigin(request);
    const access = await resolveProjectAccess();
    if (!access) throw new ProjectApiError("Sign in or open your private project session.", "PROJECT_ACCESS_REQUIRED", 401);
    const projectId = parseProjectId((await params).projectId);
    const result = await projectShareRepository.revoke(access, projectId);
    if (!result) throw new ProjectApiError("Project not found.", "PROJECT_NOT_FOUND", 404);
    return Response.json(result, { headers: securityHeaders() });
  } catch (error) {
    return projectErrorResponse(error);
  }
}
