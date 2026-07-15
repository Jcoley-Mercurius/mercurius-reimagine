import { resolveProjectAccess } from "@/lib/auth/identity";
import { createProjectJsonExport, createProjectPdf, projectExportFilename } from "@/lib/project-export";
import { parseProjectId, ProjectApiError, projectErrorResponse } from "@/lib/project-api";
import { projectRepository } from "@/lib/project-repository";

type ExportRouteContext = { params: Promise<{ projectId: string }> };

export async function GET(request: Request, { params }: ExportRouteContext) {
  try {
    const access = await resolveProjectAccess();
    if (!access) throw new ProjectApiError("Sign in or open your private project session.", "PROJECT_ACCESS_REQUIRED", 401);
    const projectId = parseProjectId((await params).projectId);
    const project = await projectRepository.get(access, projectId);
    if (!project) throw new ProjectApiError("Project not found.", "PROJECT_NOT_FOUND", 404);
    const format = new URL(request.url).searchParams.get("format") || "pdf";

    if (format === "json") {
      return new Response(JSON.stringify(createProjectJsonExport(project), null, 2), {
        headers: exportHeaders("application/json; charset=utf-8", projectExportFilename(project.title, "json")),
      });
    }
    if (format !== "pdf") throw new ProjectApiError("Unsupported project export format.", "INVALID_EXPORT_FORMAT", 400);

    const bytes = await createProjectPdf(project);
    return new Response(Buffer.from(bytes), {
      headers: exportHeaders("application/pdf", projectExportFilename(project.title, "pdf")),
    });
  } catch (error) {
    return projectErrorResponse(error);
  }
}

function exportHeaders(contentType: string, filename: string) {
  return {
    "Cache-Control": "private, no-store, max-age=0",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  };
}
