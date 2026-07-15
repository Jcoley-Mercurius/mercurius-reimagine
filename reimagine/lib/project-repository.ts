import "server-only";

import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { getDatabase } from "@/lib/db/client";
import { projectAssets, projects, type DbProject } from "@/lib/db/schema";
import type { Project, ProjectAssetReference, ProjectBrief, PropertyType } from "@/types/projects";

export type ProjectAccess =
  | { sessionId: string; userId?: undefined }
  | { userId: string; sessionId?: string };

export type CreateProjectInput = {
  title: string;
  propertyType: PropertyType;
  brief?: ProjectBrief;
  selectedConceptAssetId?: string;
  assets?: ProjectAssetReference[];
};

export type UpdateProjectInput = Partial<Pick<Project, "title" | "propertyType" | "status" | "brief">> & {
  selectedConceptAssetId?: string | null;
};

export const projectRepository = {
  async list(access: ProjectAccess, options: { includeArchived?: boolean } = {}) {
    const db = getDatabase();
    const ownership = ownershipPredicate(access);
    const rows = await db.select().from(projects)
      .where(options.includeArchived ? ownership : and(ownership, ne(projects.status, "archived")))
      .orderBy(desc(projects.updatedAt))
      .limit(50);
    return hydrateProjectRows(rows);
  },

  async get(access: ProjectAccess, projectId: string) {
    const db = getDatabase();
    const [row] = await db.select().from(projects)
      .where(and(eq(projects.id, projectId), ownershipPredicate(access)))
      .limit(1);
    if (!row) return null;
    return (await hydrateProjectRows([row]))[0] || null;
  },

  async create(access: ProjectAccess, input: CreateProjectInput) {
    const db = getDatabase();
    if (!access.sessionId) throw new ProjectRepositoryError("A media session is required to create a project.", "PROJECT_SESSION_REQUIRED");
    const id = crypto.randomUUID();
    const assets = dedupeAssets(input.assets || []);
    if (input.selectedConceptAssetId && !assets.some((asset) => asset.assetId === input.selectedConceptAssetId && asset.role === "concept")) {
      throw new ProjectRepositoryError("The selected concept is not attached to this project.", "PROJECT_CONCEPT_NOT_LINKED");
    }
    const ownerUserId = access.userId;
    const insertProject = db.insert(projects).values({
      id,
      createdBySessionId: access.sessionId,
      ownerUserId,
      title: input.title,
      propertyType: input.propertyType,
      brief: input.brief || {},
      selectedConceptAssetId: input.selectedConceptAssetId,
    });
    try {
      if (assets.length) {
        await db.batch([
          insertProject,
          db.insert(projectAssets).values(assets.map((asset) => ({ projectId: id, ...asset }))),
        ]);
      } else {
        await insertProject;
      }
    } catch (error) {
      if (isUniqueViolation(error)) throw new ProjectRepositoryError("An asset already belongs to another project.", "PROJECT_ASSET_CONFLICT");
      throw error;
    }
    const created = await this.get(access, id);
    if (!created) throw new ProjectRepositoryError("The project could not be read after creation.", "PROJECT_CREATE_FAILED");
    return created;
  },

  async update(access: ProjectAccess, projectId: string, input: UpdateProjectInput) {
    const db = getDatabase();
    if (input.selectedConceptAssetId) {
      const owned = await this.get(access, projectId);
      if (!owned) return null;
      const [linked] = await db.select({ assetId: projectAssets.assetId }).from(projectAssets)
        .where(and(eq(projectAssets.projectId, projectId), eq(projectAssets.assetId, input.selectedConceptAssetId), eq(projectAssets.role, "concept")))
        .limit(1);
      if (!linked) throw new ProjectRepositoryError("The selected concept is not attached to this project.", "PROJECT_CONCEPT_NOT_LINKED");
    }
    const archived = input.status === "archived";
    const [updated] = await db.update(projects).set({
      ...input,
      selectedConceptAssetId: input.selectedConceptAssetId === null ? null : input.selectedConceptAssetId,
      archivedAt: archived ? new Date() : input.status ? null : undefined,
      updatedAt: new Date(),
    }).where(and(eq(projects.id, projectId), ownershipPredicate(access))).returning({ id: projects.id });
    if (!updated) return null;
    return this.get(access, projectId);
  },

  async archive(access: ProjectAccess, projectId: string) {
    return this.update(access, projectId, { status: "archived" });
  },
};

function ownershipPredicate(access: ProjectAccess) {
  if (access.userId) return eq(projects.ownerUserId, access.userId);
  if (access.sessionId) return and(eq(projects.createdBySessionId, access.sessionId), isNull(projects.ownerUserId));
  throw new ProjectRepositoryError("Project access has no owner scope.", "PROJECT_ACCESS_REQUIRED");
}

export async function hydrateProjectRows(rows: DbProject[]): Promise<Project[]> {
  if (!rows.length) return [];
  const db = getDatabase();
  const links = await db.select().from(projectAssets).where(inArray(projectAssets.projectId, rows.map((row) => row.id)));
  const byProject = new Map<string, ProjectAssetReference[]>();
  for (const link of links) {
    const current = byProject.get(link.projectId) || [];
    current.push({ assetId: link.assetId, role: link.role, sortOrder: link.sortOrder });
    byProject.set(link.projectId, current);
  }
  return rows.map((row) => ({
    id: row.id,
    owner: row.ownerUserId
      ? { kind: "user" as const, userId: row.ownerUserId, createdBySessionId: row.createdBySessionId }
      : { kind: "anonymous" as const, sessionId: row.createdBySessionId },
    title: row.title,
    propertyType: row.propertyType,
    status: row.status,
    brief: row.brief,
    selectedConceptAssetId: row.selectedConceptAssetId || undefined,
    assets: (byProject.get(row.id) || []).sort((a, b) => a.sortOrder - b.sortOrder),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

function dedupeAssets(assets: ProjectAssetReference[]) {
  return Array.from(new Map(assets.map((asset) => [asset.assetId, asset])).values());
}

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

export class ProjectRepositoryError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "ProjectRepositoryError";
  }
}
