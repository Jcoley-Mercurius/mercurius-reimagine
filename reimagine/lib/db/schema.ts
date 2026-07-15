import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { PROJECT_ASSET_ROLES, PROJECT_STATUSES, PROPERTY_TYPES, type ProjectBrief } from "@/types/projects";

export const projectStatusEnum = pgEnum("project_status", PROJECT_STATUSES);
export const propertyTypeEnum = pgEnum("property_type", PROPERTY_TYPES);
export const projectAssetRoleEnum = pgEnum("project_asset_role", PROJECT_ASSET_ROLES);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authProvider: text("auth_provider").notNull(),
    authSubject: text("auth_subject").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_auth_identity_unique").on(table.authProvider, table.authSubject),
    check("users_auth_provider_length", sql`char_length(${table.authProvider}) between 1 and 80`),
    check("users_auth_subject_length", sql`char_length(${table.authSubject}) between 1 and 255`),
  ],
);

export const anonymousSessions = pgTable(
  "anonymous_sessions",
  {
    id: uuid("id").primaryKey(),
    claimedByUserId: uuid("claimed_by_user_id").references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
  },
  (table) => [
    index("anonymous_sessions_claimed_by_idx").on(table.claimedByUserId),
    index("anonymous_sessions_expires_at_idx").on(table.expiresAt),
    check("anonymous_sessions_claim_consistent", sql`(${table.claimedByUserId} is null and ${table.claimedAt} is null) or (${table.claimedByUserId} is not null and ${table.claimedAt} is not null)`),
  ],
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdBySessionId: uuid("created_by_session_id").notNull().references(() => anonymousSessions.id, { onDelete: "restrict" }),
    ownerUserId: uuid("owner_user_id").references(() => users.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    propertyType: propertyTypeEnum("property_type").notNull().default("other"),
    status: projectStatusEnum("status").notNull().default("draft"),
    brief: jsonb("brief").$type<ProjectBrief>().notNull().default({}),
    selectedConceptAssetId: uuid("selected_concept_asset_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("projects_anonymous_owner_idx").on(table.createdBySessionId).where(sql`${table.ownerUserId} is null`),
    index("projects_user_owner_idx").on(table.ownerUserId, table.updatedAt),
    check("projects_title_length", sql`char_length(${table.title}) between 1 and 160`),
  ],
);

// Asset metadata remains in private Blob manifests during the migration. This
// bridge table gives projects durable ownership without duplicating that data.
export const projectAssets = pgTable(
  "project_assets",
  {
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    assetId: uuid("asset_id").notNull(),
    role: projectAssetRoleEnum("role").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "project_assets_pk", columns: [table.projectId, table.assetId] }),
    index("project_assets_order_idx").on(table.projectId, table.role, table.sortOrder),
    check("project_assets_sort_order_nonnegative", sql`${table.sortOrder} >= 0`),
  ],
);

export const sessionClaims = pgTable(
  "session_claims",
  {
    sessionId: uuid("session_id").primaryKey().references(() => anonymousSessions.id, { onDelete: "restrict" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    transferredProjectCount: integer("transferred_project_count").notNull().default(0),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("session_claims_user_idx").on(table.userId, table.claimedAt),
    check("session_claims_project_count_nonnegative", sql`${table.transferredProjectCount} >= 0`),
  ],
);

export const projectShares = pgTable(
  "project_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("project_shares_token_hash_unique").on(table.tokenHash),
    uniqueIndex("project_shares_one_active_per_project").on(table.projectId).where(sql`${table.revokedAt} is null`),
    index("project_shares_project_active_idx").on(table.projectId, table.revokedAt, table.expiresAt),
    check("project_shares_token_hash_length", sql`char_length(${table.tokenHash}) = 64`),
    check("project_shares_expiry_after_creation", sql`${table.expiresAt} > ${table.createdAt}`),
  ],
);

export type DbUser = typeof users.$inferSelect;
export type DbAnonymousSession = typeof anonymousSessions.$inferSelect;
export type DbProject = typeof projects.$inferSelect;
export type NewDbProject = typeof projects.$inferInsert;
export type DbProjectShare = typeof projectShares.$inferSelect;
