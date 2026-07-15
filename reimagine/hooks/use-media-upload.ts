"use client";

import { upload } from "@vercel/blob/client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientAsset } from "@/types/assets";

export type MediaUploadState =
  | { status: "idle" }
  | { status: "preparing" }
  | { status: "uploading"; progress: number }
  | { status: "processing"; assetId: string }
  | { status: "ready"; asset: ClientAsset }
  | { status: "error"; message: string; retryable: boolean };

type IntentResponse = {
  asset?: ClientAsset;
  pathname?: string;
  error?: string;
};

export function useMediaUpload() {
  const [state, setState] = useState<MediaUploadState>({ status: "idle" });
  const controllerRef = useRef<AbortController | null>(null);
  const lastFileRef = useRef<File | null>(null);

  const cancelUpload = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setState({ status: "idle" });
  }, []);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const uploadSource = useCallback(async (file: File): Promise<ClientAsset> => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    lastFileRef.current = file;
    setState({ status: "preparing" });

    try {
      const intentResponse = await fetch("/api/uploads/intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size }),
        signal: controller.signal,
      });
      const intent = (await intentResponse.json()) as IntentResponse;
      if (!intentResponse.ok || !intent.asset || !intent.pathname) {
        throw new Error(intent.error || "The upload could not be prepared.");
      }

      const assetId = intent.asset.id;
      const blob = await upload(intent.pathname, file, {
        access: "private",
        handleUploadUrl: "/api/uploads",
        clientPayload: JSON.stringify({ assetId, sessionId: extractSessionId(intent.pathname) }),
        contentType: file.type,
        multipart: file.size >= 5 * 1024 * 1024,
        abortSignal: controller.signal,
        onUploadProgress: ({ percentage }) => setState({ status: "uploading", progress: Math.round(percentage) }),
      });

      setState({ status: "processing", assetId });
      const confirmationResponse = await fetch("/api/uploads/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assetId, pathname: blob.pathname }),
        signal: controller.signal,
      });
      const confirmation = (await confirmationResponse.json()) as { asset?: ClientAsset; error?: string };
      if (!confirmationResponse.ok || !confirmation.asset) {
        throw new Error(confirmation.error || "The uploaded photo could not be confirmed.");
      }

      const asset = await waitForReadyAsset(confirmation.asset, controller.signal);
      setState({ status: "ready", asset });
      return asset;
    } catch (error) {
      if (controller.signal.aborted) throw error;
      const message = error instanceof Error ? error.message : "The photo could not be uploaded.";
      setState({ status: "error", message, retryable: true });
      throw error;
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, []);

  const retryUpload = useCallback(async () => {
    if (!lastFileRef.current) throw new Error("There is no upload to retry.");
    return uploadSource(lastFileRef.current);
  }, [uploadSource]);

  const resetUpload = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    lastFileRef.current = null;
    setState({ status: "idle" });
  }, []);

  return { state, uploadSource, retryUpload, cancelUpload, resetUpload };
}

async function waitForReadyAsset(initial: ClientAsset, signal: AbortSignal) {
  let asset = initial;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (asset.status === "ready") return asset;
    if (asset.status === "rejected" || asset.status === "failed") {
      throw new Error("The photo could not be safely prepared. Try another JPG, PNG, or WebP image.");
    }
    await abortableDelay(750, signal);
    const response = await fetch(`/api/assets/${asset.id}/status`, { signal, cache: "no-store" });
    const data = (await response.json()) as { asset?: ClientAsset; error?: string };
    if (!response.ok || !data.asset) throw new Error(data.error || "The photo status could not be checked.");
    asset = data.asset;
  }
  throw new Error("The photo is taking longer than expected to prepare. Please retry.");
}

function abortableDelay(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Upload cancelled.", "AbortError"));
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function extractSessionId(pathname: string) {
  const match = /^sessions\/([0-9a-f-]{36})\//i.exec(pathname);
  if (!match) throw new Error("The upload reservation is invalid.");
  return match[1];
}
