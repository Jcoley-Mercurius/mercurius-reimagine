import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { getMediaConfig } from "@/lib/media-config";
import { isDatabaseConfigured } from "@/lib/db/client";
import { claimAnonymousSession, ensureAnonymousSession } from "@/lib/project-ownership";
import type { VerifiedIdentity } from "@/types/projects";

export const MEDIA_SESSION_COOKIE = "reimagine_media_session";
const COOKIE_VERSION = "v1";
const SESSION_MAX_AGE_SECONDS = 24 * 60 * 60;

export type MediaSession = {
  id: string;
  isNew: boolean;
};

function signatureFor(sessionId: string) {
  return createHmac("sha256", getMediaConfig().sessionSecret)
    .update(`${COOKIE_VERSION}.${sessionId}`)
    .digest("base64url");
}

export function signMediaSession(sessionId: string) {
  if (!isSessionId(sessionId)) throw new Error("Cannot sign an invalid media session ID.");
  return `${COOKIE_VERSION}.${sessionId}.${signatureFor(sessionId)}`;
}

export function verifyMediaSession(value: string | undefined): string | null {
  if (!value) return null;
  const [version, sessionId, suppliedSignature, ...extra] = value.split(".");
  if (version !== COOKIE_VERSION || !isSessionId(sessionId) || !suppliedSignature || extra.length) return null;

  const expected = Buffer.from(signatureFor(sessionId), "utf8");
  const supplied = Buffer.from(suppliedSignature, "utf8");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  return sessionId;
}

export async function getMediaSession(): Promise<MediaSession | null> {
  const cookieStore = await cookies();
  const id = verifyMediaSession(cookieStore.get(MEDIA_SESSION_COOKIE)?.value);
  return id ? { id, isNew: false } : null;
}

export async function requireMediaSession(): Promise<MediaSession> {
  const session = await getMediaSession();
  if (!session) throw new MediaSessionError("A valid media session is required.");
  return session;
}

// Call only from a Route Handler or Server Function because it may set a cookie.
export async function getOrCreateMediaSession(): Promise<MediaSession> {
  const existing = await getMediaSession();
  if (existing) {
    if (isDatabaseConfigured()) await persistMediaSession(existing.id);
    return existing;
  }

  const session: MediaSession = { id: crypto.randomUUID(), isNew: true };
  const cookieStore = await cookies();
  cookieStore.set(MEDIA_SESSION_COOKIE, signMediaSession(session.id), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
    priority: "high",
  });
  if (isDatabaseConfigured()) {
    await persistMediaSession(session.id);
  }
  return session;
}

// The identity must come from a verified server-side authentication callback.
export async function claimCurrentMediaSession(identity: VerifiedIdentity) {
  const session = await requireMediaSession();
  await persistMediaSession(session.id);
  return claimAnonymousSession({ sessionId: session.id, identity });
}

function persistMediaSession(sessionId: string) {
  return ensureAnonymousSession({
    sessionId,
    expiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
  });
}

export function isSessionId(value: string): value is `${string}-${string}-${string}-${string}-${string}` {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export class MediaSessionError extends Error {
  readonly code = "MEDIA_SESSION_REQUIRED";

  constructor(message: string) {
    super(message);
    this.name = "MediaSessionError";
  }
}
