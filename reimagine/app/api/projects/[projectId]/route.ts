import { resolveProjectAccess } from "@/lib/auth/identity";
import { assertSameOrigin, parseProjectId, ProjectApiError, projectErrorResponse, updateProjectSchema } from "@/lib/project-api";
import { presentProject } from "@/lib/project-presenter";
import { projectRepository } from "@/lib/project-repository";
import { securityHeaders } from "@/lib/security";

type ProjectRouteContext = { params: Promise<{ projectId: string }> };

export async function GET(_request: Request, { params }: ProjectRouteContext) {
  try {
    const access = await resolveProjectAccess();
    if (!access) throw new ProjectApiError("Sign in or start a private project session.", "PROJECT_ACCESS_REQUIRED", 401);
    const projectId = parseProjectId((await params).projectId);
    const project = await projectRepository.get(access, projectId);
    if (!project) throw new ProjectApiError("Project not found.", "PROJECT_NOT_FOUND", 404);
    return Response.json({ project: await presentProject(project, true) }, { headers: securityHeaders() });
  } catch (error) {
    return projectErrorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: ProjectRouteContext) {
  try {
    assertSameOrigin(request);
    const access = await resolveProjectAccess();
    if (!access) throw new ProjectApiError("Sign in or start a private project session.", "PROJECT_ACCESS_REQUIRED", 401);
    const projectId = parseProjectId((await params).projectId);
    const input = updateProjectSchema.parse(await request.json());
    const project = await projectRepository.update(access, projectId, input);
    if (!project) throw new ProjectApiError("Project not found.", "PROJECT_NOT_FOUND", 404);
    return Response.json({ project: await presentProject(project, true) }, { headers: securityHeaders() });
  } catch (error) {
    return projectErrorResponse(error);
  }
}

export async function DELETE(request: Request, { params }: ProjectRouteContext) {
  try {
    assertSameOrigin(request);
    const access = await resolveProjectAccess();
    if (!access) throw new ProjectApiError("Sign in or start a private project session.", "PROJECT_ACCESS_REQUIRED", 401);
    const projectId = parseProjectId((await params).projectId);
    const project = await projectRepository.archive(access, projectId);
    if (!project) throw new ProjectApiError("Project not found.", "PROJECT_NOT_FOUND", 404);
    return Response.json({ project }, { headers: securityHeaders() });
  } catch (error) {
    return projectErrorResponse(error);
  }
}
