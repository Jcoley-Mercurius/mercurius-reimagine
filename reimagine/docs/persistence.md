# Reimagine persistence

Reimagine uses Postgres for durable identity and project ownership. Private media
continues to live in Vercel Blob; `project_assets.asset_id` bridges projects to
the existing private asset manifests during the incremental migration.

## Local and preview setup

1. Create a separate Neon/Vercel Postgres database or branch for each environment.
2. Set the server-only `DATABASE_URL` value in `.env.local` and in Vercel.
3. Generate a migration after editing `lib/db/schema.ts`:

   ```sh
   npm run db:generate
   ```

4. Review the generated SQL under `drizzle/`, then apply it:

   ```sh
   npm run db:migrate
   ```

Use `npm run db:check` in CI to validate migration history. Do not use
`drizzle-kit push` in production; committed, reviewed migrations are the source
of truth.

## Authentication setup

Reimagine uses Clerk for verified account identity while preserving the existing
anonymous project flow. Add both values to `.env.local` and the matching Vercel
environment:

```sh
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_...
CLERK_SECRET_KEY=sk_...
```

Authentication is intentionally disabled unless both keys are present. The app
continues to work with private session-owned projects when Clerk is not
configured. Use separate Clerk development and production instances, just as
you use separate database branches.

After Clerk reports a signed-in user, `AccountSessionBridge` calls
`POST /api/auth/claim`. The route obtains the Clerk subject from `auth()` on the
server, resolves it to the internal `users.id`, and atomically claims the current
anonymous session. It never accepts an auth provider or subject in the request
body.

## Ownership rules

- Every project retains its originating anonymous session for provenance.
- An unclaimed project has no `owner_user_id` and is accessible only through its
  signed media-session cookie.
- After authentication, `POST /api/auth/claim` receives a server-verified Clerk
  identity and atomically transfers every unclaimed project.
- A claim is idempotent for the same identity and rejected for a different one.
- Authentication subjects are stored without email, name, or other profile PII.
- Signed-in project reads and writes filter by `owner_user_id`; signed-out reads
  and writes filter by the unclaimed anonymous session. Knowing a project UUID is
  never sufficient for access.

The authentication callback/route must never accept `provider` or `subject`
directly from an unverified browser request.

## Public project sharing and exports

- `POST /api/projects/:projectId/share` verifies project ownership, revokes the
  prior active link, and creates a 30-day share token.
- Only the SHA-256 token hash is stored in `project_shares`; the plaintext token
  exists only in the returned URL.
- `DELETE /api/projects/:projectId/share` revokes the active link immediately.
- `/share/:token` is read-only, excluded from indexing, and exposes concept
  imagery and sanitized planning details only. Source photos, ownership fields,
  session IDs, and asset IDs remain private.
- `GET /api/projects/:projectId/export?format=pdf|json` remains owner-scoped and
  returns a branded PDF brief or sanitized machine-readable project brief.

Apply `drizzle/0002_rainy_mentallo.sql` before enabling share links in an
environment.
