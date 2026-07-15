import "server-only";

import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import type { AnonymousSessionClaim, VerifiedIdentity } from "@/types/projects";

const identitySchema = z.object({
  provider: z.string().trim().min(1).max(80).regex(/^[a-z0-9._-]+$/i),
  subject: z.string().trim().min(1).max(255),
});

const claimRowSchema = z.object({
  userId: z.string().uuid(),
  claimedAt: z.coerce.date(),
  transferredProjectCount: z.coerce.number().int().min(0),
  alreadyClaimed: z.boolean(),
});

export async function ensureAnonymousSession(input: { sessionId: string; expiresAt: Date }) {
  const sessionId = z.string().uuid().parse(input.sessionId);
  const expiresAt = z.date().parse(input.expiresAt);
  const db = getDatabase();
  await db.execute(sql`
    insert into anonymous_sessions (id, expires_at)
    values (${sessionId}::uuid, ${expiresAt.toISOString()}::timestamptz)
    on conflict (id) do update
      set last_seen_at = now(),
          expires_at = greatest(anonymous_sessions.expires_at, excluded.expires_at)
  `);
}

export async function resolveIdentityUser(input: VerifiedIdentity) {
  const identity = identitySchema.parse(input);
  const result = await getDatabase().execute(sql`
    insert into users (auth_provider, auth_subject)
    values (${identity.provider}, ${identity.subject})
    on conflict (auth_provider, auth_subject) do update set updated_at = now()
    returning id
  `);
  const parsed = z.object({ id: z.string().uuid() }).safeParse(result.rows[0]);
  if (!parsed.success) throw new ProjectOwnershipError("The account identity could not be resolved.", "IDENTITY_RESOLUTION_FAILED");
  return parsed.data.id;
}

// Call only after an authentication provider has verified the identity server-side.
export async function claimAnonymousSession(input: {
  sessionId: string;
  identity: VerifiedIdentity;
}): Promise<AnonymousSessionClaim> {
  const sessionId = z.string().uuid().parse(input.sessionId);
  const identity = identitySchema.parse(input.identity);
  const db = getDatabase();
  const result = await db.execute(sql`
    with identity_user as (
      insert into users (auth_provider, auth_subject)
      values (${identity.provider}, ${identity.subject})
      on conflict (auth_provider, auth_subject) do update set updated_at = now()
      returning id
    ),
    prior_session as (
      select claimed_by_user_id
      from anonymous_sessions
      where id = ${sessionId}::uuid
    ),
    claimed_session as (
      update anonymous_sessions
      set claimed_by_user_id = (select id from identity_user),
          claimed_at = coalesce(claimed_at, now()),
          last_seen_at = now()
      where id = ${sessionId}::uuid
        and (claimed_by_user_id is null or claimed_by_user_id = (select id from identity_user))
      returning claimed_at
    ),
    transferred as (
      update projects
      set owner_user_id = (select id from identity_user), updated_at = now()
      where created_by_session_id = ${sessionId}::uuid
        and owner_user_id is null
        and exists (select 1 from claimed_session)
      returning id
    ),
    recorded_claim as (
      insert into session_claims (session_id, user_id, transferred_project_count, claimed_at)
      select ${sessionId}::uuid, identity_user.id, (select count(*) from transferred), claimed_session.claimed_at
      from identity_user, claimed_session
      on conflict (session_id) do update set user_id = session_claims.user_id
      returning user_id, claimed_at, transferred_project_count
    )
    select
      recorded_claim.user_id as "userId",
      recorded_claim.claimed_at as "claimedAt",
      recorded_claim.transferred_project_count as "transferredProjectCount",
      coalesce((select claimed_by_user_id is not null from prior_session), false) as "alreadyClaimed"
    from recorded_claim
  `);

  const row = claimRowSchema.safeParse(result.rows[0]);
  if (!row.success) throw new ProjectOwnershipError("The anonymous session belongs to another account or does not exist.", "SESSION_CLAIM_CONFLICT");
  return {
    sessionId,
    userId: row.data.userId,
    claimedAt: row.data.claimedAt.toISOString(),
    transferredProjectCount: row.data.transferredProjectCount,
    alreadyClaimed: row.data.alreadyClaimed,
  };
}

export class ProjectOwnershipError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "ProjectOwnershipError";
  }
}
