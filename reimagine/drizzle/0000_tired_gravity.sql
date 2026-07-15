CREATE TYPE "public"."project_asset_role" AS ENUM('source', 'thumbnail', 'concept', 'depth', 'export');--> statement-breakpoint
CREATE TYPE "public"."project_status" AS ENUM('draft', 'concepting', 'ready', 'archived');--> statement-breakpoint
CREATE TYPE "public"."property_type" AS ENUM('room', 'pool', 'backyard', 'exterior', 'other');--> statement-breakpoint
CREATE TABLE "anonymous_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"claimed_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"claimed_at" timestamp with time zone,
	CONSTRAINT "anonymous_sessions_claim_consistent" CHECK (("anonymous_sessions"."claimed_by_user_id" is null and "anonymous_sessions"."claimed_at" is null) or ("anonymous_sessions"."claimed_by_user_id" is not null and "anonymous_sessions"."claimed_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "project_assets" (
	"project_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"role" "project_asset_role" NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_assets_pk" PRIMARY KEY("project_id","asset_id"),
	CONSTRAINT "project_assets_sort_order_nonnegative" CHECK ("project_assets"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by_session_id" uuid NOT NULL,
	"owner_user_id" uuid,
	"title" text NOT NULL,
	"property_type" "property_type" DEFAULT 'other' NOT NULL,
	"status" "project_status" DEFAULT 'draft' NOT NULL,
	"brief" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"selected_concept_asset_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "projects_title_length" CHECK (char_length("projects"."title") between 1 and 160)
);
--> statement-breakpoint
CREATE TABLE "session_claims" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"transferred_project_count" integer DEFAULT 0 NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_claims_project_count_nonnegative" CHECK ("session_claims"."transferred_project_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"auth_provider" text NOT NULL,
	"auth_subject" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_auth_provider_length" CHECK (char_length("users"."auth_provider") between 1 and 80),
	CONSTRAINT "users_auth_subject_length" CHECK (char_length("users"."auth_subject") between 1 and 255)
);
--> statement-breakpoint
ALTER TABLE "anonymous_sessions" ADD CONSTRAINT "anonymous_sessions_claimed_by_user_id_users_id_fk" FOREIGN KEY ("claimed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_assets" ADD CONSTRAINT "project_assets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_created_by_session_id_anonymous_sessions_id_fk" FOREIGN KEY ("created_by_session_id") REFERENCES "public"."anonymous_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_claims" ADD CONSTRAINT "session_claims_session_id_anonymous_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."anonymous_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_claims" ADD CONSTRAINT "session_claims_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "anonymous_sessions_claimed_by_idx" ON "anonymous_sessions" USING btree ("claimed_by_user_id");--> statement-breakpoint
CREATE INDEX "anonymous_sessions_expires_at_idx" ON "anonymous_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_assets_asset_unique" ON "project_assets" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "project_assets_order_idx" ON "project_assets" USING btree ("project_id","role","sort_order");--> statement-breakpoint
CREATE INDEX "projects_anonymous_owner_idx" ON "projects" USING btree ("created_by_session_id") WHERE "projects"."owner_user_id" is null;--> statement-breakpoint
CREATE INDEX "projects_user_owner_idx" ON "projects" USING btree ("owner_user_id","updated_at");--> statement-breakpoint
CREATE INDEX "session_claims_user_idx" ON "session_claims" USING btree ("user_id","claimed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_auth_identity_unique" ON "users" USING btree ("auth_provider","auth_subject");