import "server-only";

import { z } from "zod";

const mediaConfigSchema = z.object({
  sessionSecret: z.string().min(32, "REIMAGINE_MEDIA_SESSION_SECRET must be at least 32 characters."),
  retentionHours: z.coerce.number().int().min(1).max(24 * 30).default(24),
  maxImageDimension: z.coerce.number().int().min(512).max(12_000).default(4096),
});

export type MediaConfig = z.infer<typeof mediaConfigSchema>;

export function getMediaConfig(): MediaConfig {
  return mediaConfigSchema.parse({
    sessionSecret: process.env.REIMAGINE_MEDIA_SESSION_SECRET,
    retentionHours: process.env.REIMAGINE_MEDIA_RETENTION_HOURS,
    maxImageDimension: process.env.REIMAGINE_MAX_IMAGE_DIMENSION,
  });
}

export function mediaExpiresAt(from = new Date()) {
  const expiresAt = new Date(from);
  expiresAt.setHours(expiresAt.getHours() + getMediaConfig().retentionHours);
  return expiresAt;
}
