"use client";

import { Show, SignInButton, SignUpButton, UserButton } from "@clerk/nextjs";

export function AccountControls({ enabled }: { enabled: boolean }) {
  if (!enabled) return null;
  return <div className="flex items-center gap-2"><Show when="signed-out"><SignInButton mode="modal"><button className="h-9 rounded-full border border-[#B8C9C1] px-4 text-xs font-bold text-[#1F6B47]">Sign in</button></SignInButton><SignUpButton mode="modal"><button className="hidden h-9 rounded-full bg-[#2D8B5F] px-4 text-xs font-bold text-white md:block">Create account</button></SignUpButton></Show><Show when="signed-in"><UserButton /></Show></div>;
}
