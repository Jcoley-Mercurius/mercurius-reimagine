import Link from "next/link";
import { AccountControls } from "@/components/account-controls";
import { isAuthenticationConfigured } from "@/lib/auth/identity";

export function ProjectHeader() {
  return <header className="border-b border-[#E5E9E5] bg-white/75 backdrop-blur"><div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-5 lg:px-10"><Link href="/" className="flex items-center gap-3"><span aria-hidden="true" className="brand-mark"><span>M</span><i /></span><span><span className="block font-serif text-xl font-bold leading-5">Reimagine<span className="text-[#D4603C]">™</span></span><span className="text-[9px] font-bold uppercase tracking-[.24em] text-[#2D8B5F]">By Mercurius</span></span></Link><div className="flex items-center gap-4"><Link href="/projects" className="hidden text-xs font-bold uppercase tracking-widest text-[#1F6B47] sm:block">My Projects</Link><AccountControls enabled={isAuthenticationConfigured()} /></div></div></header>;
}
