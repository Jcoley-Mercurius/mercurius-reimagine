import { AuthenticationRequiredError, requireVerifiedIdentity } from "@/lib/auth/identity";
import { DatabaseConfigurationError } from "@/lib/db/client";
import { getMediaSession } from "@/lib/media-session";
import { assertSameOrigin } from "@/lib/project-api";
import { claimAnonymousSession, ProjectOwnershipError, resolveIdentityUser } from "@/lib/project-ownership";
import { securityHeaders } from "@/lib/security";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const identity = await requireVerifiedIdentity();
    const session = await getMediaSession();
    if (!session) {
      const userId = await resolveIdentityUser(identity);
      return Response.json({ claimed: false, userId, transferredProjectCount: 0 }, { headers: securityHeaders() });
    }
    const claim = await claimAnonymousSession({ sessionId: session.id, identity });
    return Response.json({ claimed: true, ...claim }, { headers: securityHeaders() });
  } catch (error) {
    const authentication = error instanceof AuthenticationRequiredError;
    const conflict = error instanceof ProjectOwnershipError && error.code === "SESSION_CLAIM_CONFLICT";
    const configuration = error instanceof DatabaseConfigurationError;
    const status = authentication ? 401 : conflict ? 409 : configuration ? 503 : 502;
    const code = authentication ? error.code : conflict ? error.code : configuration ? error.code : "SESSION_CLAIM_FAILED";
    const message = authentication ? error.message : conflict ? "This private session is already attached to another account." : configuration ? "Project persistence is not configured." : "Your private projects could not be attached to the account.";
    if (status >= 500 && !configuration) console.error("[identity-claim] failed", { error: error instanceof Error ? error.name : "unknown" });
    return Response.json({ error: message, code }, { status, headers: securityHeaders() });
  }
}
