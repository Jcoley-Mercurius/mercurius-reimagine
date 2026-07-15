import "server-only";

export type StorageBody = string | Buffer | Blob | ArrayBuffer | ReadableStream<Uint8Array>;

export type StoredObject = {
  pathname: string;
  url: string;
  downloadUrl: string;
  contentType: string;
  size: number;
  etag: string;
  uploadedAt: Date;
};

export type PutObjectOptions = {
  contentType: string;
  cacheControlMaxAge?: number;
  abortSignal?: AbortSignal;
};

export type ReadObjectOptions = {
  maxBytes: number;
  useCache?: boolean;
  abortSignal?: AbortSignal;
};

export interface MediaStorage {
  put(pathname: string, body: StorageBody, options: PutObjectOptions): Promise<StoredObject>;
  read(pathname: string, options: ReadObjectOptions): Promise<Uint8Array>;
  head(pathname: string): Promise<StoredObject>;
  createReadUrl(pathname: string, expiresInSeconds?: number): Promise<string>;
  delete(pathname: string): Promise<void>;
}
