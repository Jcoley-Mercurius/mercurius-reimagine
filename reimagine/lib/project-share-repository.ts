import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, ne } from "drizzle-orm";
import { getDatabase } from "@/lib/db/client";
import { projectShares, projects } from "@/lib/db/schema";
import { hydrateProjectRows, projectRepository, type ProjectAccess } from "@/lib/project-repository";
import type { Project } from "@/types/projects";

const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1_000;

export const projectShareRepository = {
  async create(access: ProjectAccess, projectId: string) {
    const project = await projectRepository.get(access, projectId);
    if (!project || project.status === "archived") return null;

    const token = randomBytes(32).toString("base64url");
    const tokenHash = hashShareToken(token);
    const expiresAt = new Date(Date.now() + SHARE_TTL_MS);
    const now = new Date();
    const db = getDatabase();

    await db.batch([
      db.update(projectShares)
        .set({ revokedAt: now })
        .where(and(eq(projectShares.projectId, projectId), isNull(projectShares.revokedAt))),
      db.insert(projectShares).values({ projectId, tokenHash, expiresAt }),
    ]);

    return { token, expiresAt: expiresAt.toISOString() };
  },

  async revoke(access: ProjectAccess, projectId: string) {
    const project = await projectRepository.get(access, projectId);
    if (!project) return null;
    const result = await getDatabase().update(projectShares)
      .set({ revokedAt: new Date() })
      .where(and(eq(projectShares.projectId, projectId), isNull(projectShares.revokedAt)))
      .returning({ id: projectShares.id });
    return { revoked: result.length > 0 };
  },

  async getByToken(token: string): Promise<Project | null> {
    if (!SHARE_TOKEN_PATTERN.test(token)) return null;
    const [row] = await getDatabase().select({ project: projects })
      .from(projectShares)
      .innerJoin(projects, eq(projectShares.projectId, projects.id))
      .where(and(
        eq(projectShares.tokenHash, hashShareToken(token)),
        isNull(projectShares.revokedAt),
        gt(projectShares.expiresAt, new Date()),
        ne(projects.status, "archived"),
      ))
      .limit(1);
    if (!row) return null;
    return (await hydrateProjectRows([row.project]))[0] || null;
  },
};

function hashShareToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
