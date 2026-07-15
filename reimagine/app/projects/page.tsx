import { FolderOpen, Sparkles } from "lucide-react";
import Link from "next/link";
import { ProjectHeader } from "@/components/project-header";
import { ProjectLibrary } from "@/components/project-library";
import { resolveProjectAccess } from "@/lib/auth/identity";
import { isDatabaseConfigured } from "@/lib/db/client";
import { presentProjects } from "@/lib/project-presenter";
import { projectRepository } from "@/lib/project-repository";

export const metadata = { title: "My Projects | Reimagine™ by Mercurius" };

export default async function ProjectsPage() {
  const configured = isDatabaseConfigured();
  let projects = [] as Awaited<ReturnType<typeof presentProjects>>;
  let loadError = "";
  if (configured) {
    try {
      const access = await resolveProjectAccess();
      if (access) projects = await presentProjects(await projectRepository.list(access));
    }
    catch { loadError = "Your project library is temporarily unavailable. Confirm the database migration has been applied."; }
  }
  return <main className="min-h-screen bg-[#FAFAF7] text-[#1A1A1A]"><ProjectHeader /><section className="mx-auto max-w-7xl px-5 py-12 lg:px-10 lg:py-16"><div className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><span className="eyebrow"><FolderOpen size={15} /> Persistent project workspace</span><h1 className="mt-4 font-serif text-5xl tracking-tight sm:text-6xl">My Projects</h1><p className="mt-3 max-w-2xl text-[#62736C]">Keep visual directions, source photos, and planning details together as you move from inspiration toward local quotes.</p></div><Link href="/" className="flex h-11 items-center gap-2 rounded-xl bg-[#2D8B5F] px-5 text-sm font-bold text-white"><Sparkles size={16} /> Reimagine a space</Link></div><ProjectLibrary initialProjects={projects} configured={configured} initialError={loadError} /></section></main>;
}
