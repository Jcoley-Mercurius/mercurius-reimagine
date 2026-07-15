"use client";

import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export function AccountSessionBridge() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const attemptedFor = useRef<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !userId || attemptedFor.current === userId) return;
    attemptedFor.current = userId;
    let active = true;
    async function claim() {
      try {
        const response = await fetch("/api/auth/claim", { method: "POST", headers: { "Content-Type": "application/json" } });
        const data = await response.json() as { claimed?: boolean; transferredProjectCount?: number };
        if (active && response.ok && data.claimed) router.refresh();
      } catch {
        // Project UI exposes retryable database errors; authentication remains usable.
      }
    }
    void claim();
    return () => { active = false; };
  }, [isLoaded, isSignedIn, router, userId]);

  return null;
}
