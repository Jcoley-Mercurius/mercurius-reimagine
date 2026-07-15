import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectDetail } from "@/components/project-detail";
import { ProjectHeader } from "@/components/project-header";
import { resolveProjectAccess } from "@/lib/auth/identity";
import { isDatabaseConfigured } from "@/lib/db/client";
import { presentProject } from "@/lib/project-presenter";
import { projectRepository } from "@/lib/project-repository";

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!isDatabaseConfigured()) notFound();
  const access = await resolveProjectAccess();
  if (!access) notFound();
  const project = await projectRepository.get(access, projectId);
  if (!project) notFound();
  const presented = await presentProject(project, true);
  return <main className="min-h-screen bg-[#FAFAF7] text-[#1A1A1A]"><ProjectHeader /><section className="mx-auto max-w-7xl px-5 py-10 lg:px-10 lg:py-14"><Link href="/projects" className="inline-flex items-center gap-2 text-xs font-bold text-[#1F6B47]"><ArrowLeft size={15} /> Back to projects</Link><div className="mb-8 mt-5"><span className="eyebrow">{presented.propertyType} · {presented.status}</span><h1 className="mt-3 font-serif text-5xl tracking-tight">{presented.title}</h1><p className="mt-2 text-sm text-[#71807A]">Private project · {presented.assets.length} linked {presented.assets.length === 1 ? "asset" : "assets"}</p></div><ProjectDetail initialProject={presented} /></section></main>;
}
