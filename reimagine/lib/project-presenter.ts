import "server-only";

import { blobAssetRepository } from "@/lib/asset-repository";
import { vercelBlobStorage } from "@/lib/storage/vercel-blob";
import type { ClientProject, Project, PublicProject } from "@/types/projects";

export async function presentProject(project: Project, includeAllPreviews = false): Promise<ClientProject> {
  const sourceSessionId = project.owner.kind === "anonymous" ? project.owner.sessionId : project.owner.createdBySessionId;
  const ordered = [...project.assets].sort((a, b) => selectedRank(project, a.assetId) - selectedRank(project, b.assetId) || roleRank(a.role) - roleRank(b.role) || a.sortOrder - b.sortOrder);
  const targets = includeAllPreviews ? ordered : ordered.slice(0, 1);
  const previews = await Promise.all(targets.map(async (reference) => {
    const asset = await blobAssetRepository.get(sourceSessionId, reference.assetId).catch(() => null);
    if (!asset || asset.status !== "ready" || !asset.contentType.startsWith("image/")) return reference;
    const imageUrl = await vercelBlobStorage.createReadUrl(asset.pathname, 15 * 60).catch(() => undefined);
    return { ...reference, imageUrl };
  }));
  return {
    ...project,
    coverImageUrl: previews.find((preview) => "imageUrl" in preview)?.imageUrl,
    assetPreviews: includeAllPreviews ? previews : undefined,
  };
}

export function presentProjects(projects: Project[]) {
  return Promise.all(projects.map((project) => presentProject(project)));
}

export async function presentPublicProject(project: Project): Promise<PublicProject> {
  const sourceSessionId = project.owner.kind === "anonymous" ? project.owner.sessionId : project.owner.createdBySessionId;
  const concepts = project.assets
    .filter((asset) => asset.role === "concept")
    .sort((a, b) => selectedRank(project, a.assetId) - selectedRank(project, b.assetId) || a.sortOrder - b.sortOrder);
  const assets = (await Promise.all(concepts.map(async (reference) => {
    const asset = await blobAssetRepository.get(sourceSessionId, reference.assetId).catch(() => null);
    if (!asset || asset.status !== "ready" || !asset.contentType.startsWith("image/")) return null;
    const imageUrl = await vercelBlobStorage.createReadUrl(asset.pathname, 15 * 60).catch(() => null);
    return imageUrl ? { role: "concept" as const, imageUrl } : null;
  }))).filter((asset): asset is NonNullable<typeof asset> => Boolean(asset));

  return {
    title: project.title,
    propertyType: project.propertyType,
    status: project.status === "archived" ? "draft" : project.status,
    brief: project.brief,
    assets,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

function roleRank(role: Project["assets"][number]["role"]) {
  return role === "concept" ? 0 : role === "source" ? 1 : role === "thumbnail" ? 2 : 3;
}

function selectedRank(project: Project, assetId: string) {
  return assetId === project.selectedConceptAssetId ? 0 : 1;
}
