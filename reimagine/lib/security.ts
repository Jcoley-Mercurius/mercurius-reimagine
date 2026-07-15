const buckets = new Map<string, { count: number; resetAt: number }>();

export function clientIdentifier(request: Request) {
  return (
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local"
  );
}

export function checkRateLimit(key: string, limit: number, windowMs = 60_000) {
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1 };
  }
  if (current.count >= limit) return { allowed: false, remaining: 0 };
  current.count += 1;
  return { allowed: true, remaining: limit - current.count };
}

const blockedPatterns = [
  /\b(?:nude|nudity|porn|sexual content)\b/i,
  /\b(?:weapon|blood|gore|dead body)\b/i,
  /\b(?:child|minor)\b.{0,24}\b(?:nude|sexual)\b/i,
];

export function moderateText(value: string) {
  const clean = value.replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 1_500);
  return {
    clean,
    safe: clean.length > 0 && !blockedPatterns.some((pattern) => pattern.test(clean)),
  };
}

export function securityHeaders(remaining?: number) {
  return {
    "Cache-Control": "no-store, max-age=0",
    "Content-Type": "application/json",
    ...(remaining === undefined ? {} : { "X-RateLimit-Remaining": String(remaining) }),
  };
}
