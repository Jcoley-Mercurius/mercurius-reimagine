import "server-only";

import { auth } from "@clerk/nextjs/server";
import { getMediaSession, getOrCreateMediaSession } from "@/lib/media-session";
import { claimAnonymousSession, resolveIdentityUser } from "@/lib/project-ownership";
import type { ProjectAccess } from "@/lib/project-repository";
import type { VerifiedIdentity } from "@/types/projects";

export function isAuthenticationConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);
}

export async function resolveVerifiedIdentity(): Promise<VerifiedIdentity | null> {
  if (!isAuthenticationConfigured()) return null;
  const { userId } = await auth();
  return userId ? { provider: "clerk", subject: userId } : null;
}

export async function requireVerifiedIdentity() {
  const identity = await resolveVerifiedIdentity();
  if (!identity) throw new AuthenticationRequiredError();
  return identity;
}

export async function resolveProjectAccess(options: { ensureMediaSession?: boolean; claimMediaSession?: boolean } = {}): Promise<ProjectAccess | null> {
  const mediaSession = options.ensureMediaSession ? await getOrCreateMediaSession() : await getMediaSession();
  const identity = await resolveVerifiedIdentity();
  if (identity) {
    const userId = await resolveIdentityUser(identity);
    if (mediaSession && options.claimMediaSession) await claimAnonymousSession({ sessionId: mediaSession.id, identity });
    return { userId, sessionId: mediaSession?.id };
  }
  return mediaSession ? { sessionId: mediaSession.id } : null;
}

export class AuthenticationRequiredError extends Error {
  readonly code = "AUTHENTICATION_REQUIRED";

  constructor() {
    super("Sign in to access this account.");
    this.name = "AuthenticationRequiredError";
  }
}
