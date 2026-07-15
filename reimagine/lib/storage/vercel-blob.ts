import "server-only";

import {
  del,
  get,
  head,
  issueSignedToken,
  presignUrl,
  put,
} from "@vercel/blob";
import type {
  MediaStorage,
  PutObjectOptions,
  ReadObjectOptions,
  StorageBody,
  StoredObject,
} from "@/lib/storage";

const DEFAULT_READ_URL_TTL_SECONDS = 5 * 60;
const MAX_READ_URL_TTL_SECONDS = 60 * 60;

function assertPathname(pathname: string) {
  if (!pathname.startsWith("sessions/") || pathname.includes("..") || pathname.includes("\\")) {
    throw new StorageError("Invalid private media pathname.", "INVALID_STORAGE_PATH");
  }
}

function storageCredentialsAvailable() {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN ||
      (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID),
  );
}

function assertStorageConfigured() {
  if (!storageCredentialsAvailable()) {
    throw new StorageError(
      "Private media storage is not configured.",
      "STORAGE_NOT_CONFIGURED",
    );
  }
}

async function readWithLimit(stream: ReadableStream<Uint8Array>, maxBytes: number) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("Private media exceeded the read limit.");
        throw new StorageError("Private media exceeded the read limit.", "STORAGE_READ_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function mapStoredObject(blob: {
  pathname: string;
  url: string;
  downloadUrl: string;
  contentType: string;
  size: number;
  etag: string;
  uploadedAt: Date;
}): StoredObject {
  return {
    pathname: blob.pathname,
    url: blob.url,
    downloadUrl: blob.downloadUrl,
    contentType: blob.contentType,
    size: blob.size,
    etag: blob.etag,
    uploadedAt: blob.uploadedAt,
  };
}

export const vercelBlobStorage: MediaStorage = {
  async put(pathname: string, body: StorageBody, options: PutObjectOptions) {
    assertPathname(pathname);
    assertStorageConfigured();
    const blob = await put(pathname, body, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: options.contentType,
      cacheControlMaxAge: options.cacheControlMaxAge ?? 60,
      abortSignal: options.abortSignal,
    });
    return mapStoredObject(await head(blob.pathname));
  },

  async read(pathname: string, options: ReadObjectOptions) {
    assertPathname(pathname);
    assertStorageConfigured();
    if (!Number.isSafeInteger(options.maxBytes) || options.maxBytes < 1) {
      throw new StorageError("A positive private media read limit is required.", "INVALID_READ_LIMIT");
    }

    const result = await get(pathname, {
      access: "private",
      useCache: options.useCache ?? true,
      abortSignal: options.abortSignal,
    });
    if (!result || result.statusCode !== 200 || !result.stream) {
      throw new StorageError("Private media was not found.", "STORAGE_OBJECT_NOT_FOUND");
    }
    if (result.blob.size > options.maxBytes) {
      await result.stream.cancel("Private media exceeded the read limit.");
      throw new StorageError("Private media exceeded the read limit.", "STORAGE_READ_TOO_LARGE");
    }
    return readWithLimit(result.stream, options.maxBytes);
  },

  async head(pathname: string) {
    assertPathname(pathname);
    assertStorageConfigured();
    return mapStoredObject(await head(pathname));
  },

  async createReadUrl(pathname: string, expiresInSeconds = DEFAULT_READ_URL_TTL_SECONDS) {
    assertPathname(pathname);
    assertStorageConfigured();
    const ttl = Math.min(Math.max(Math.trunc(expiresInSeconds), 30), MAX_READ_URL_TTL_SECONDS);
    const validUntil = Date.now() + ttl * 1000;
    const signedToken = await issueSignedToken({
      pathname,
      operations: ["get"],
      validUntil,
    });
    const result = await presignUrl(signedToken, {
      access: "private",
      operation: "get",
      pathname,
      validUntil,
    });
    return result.presignedUrl;
  },

  async delete(pathname: string) {
    assertPathname(pathname);
    assertStorageConfigured();
    await del(pathname);
  },
};

export class StorageError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "StorageError";
  }
}

export { storageCredentialsAvailable };
