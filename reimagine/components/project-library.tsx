"use client";

import { Archive, ArrowRight, FolderOpen, LoaderCircle, Plus, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import type { ClientProject, PropertyType } from "@/types/projects";

export function ProjectLibrary({ initialProjects, configured, initialError = "" }: { initialProjects: ClientProject[]; configured: boolean; initialError?: string }) {
  const [projects, setProjects] = useState(initialProjects);
  const [error, setError] = useState(initialError);
  const [pending, setPending] = useState(false);
  const router = useRouter();

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setPending(true);
    setError("");
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: form.get("title"), propertyType: form.get("propertyType"), brief: {}, assets: [] }),
      });
      const data = await response.json() as { project?: ClientProject; error?: string };
      if (!response.ok || !data.project) throw new Error(data.error || "The project could not be created.");
      setProjects((current) => [data.project!, ...current]);
      formElement.reset();
      router.push(`/projects/${data.project.id}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The project could not be created.");
    } finally {
      setPending(false);
    }
  }

  async function archiveProject(projectId: string) {
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}`, { method: "DELETE" });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "The project could not be archived.");
      setProjects((current) => current.filter((project) => project.id !== projectId));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The project could not be archived.");
    }
  }

  return <>
    <form onSubmit={createProject} className="grid gap-3 rounded-[1.5rem] border border-[#D9E3DD] bg-white p-4 shadow-[0_18px_50px_rgba(25,62,52,.08)] sm:grid-cols-[1fr_180px_auto]">
      <label className="text-xs font-bold text-[#40524B]">Project name<input name="title" required maxLength={160} placeholder="Lanai refresh" className="mt-1.5 h-12 w-full rounded-xl border border-[#CCD7D1] px-4 text-sm font-normal outline-none focus:border-[#2D8B5F]" /></label>
      <label className="text-xs font-bold text-[#40524B]">Space<select name="propertyType" defaultValue="other" className="mt-1.5 h-12 w-full rounded-xl border border-[#CCD7D1] bg-white px-3 text-sm font-normal outline-none focus:border-[#2D8B5F]">{PROJECT_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <button disabled={!configured || pending} className="mt-auto flex h-12 items-center justify-center gap-2 rounded-xl bg-[#D4603C] px-5 text-sm font-bold text-white disabled:opacity-45">{pending ? <LoaderCircle className="animate-spin" size={17} /> : <Plus size={17} />} New project</button>
    </form>
    {!configured && <p role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Project persistence needs `DATABASE_URL` and the committed migration before this library can save projects.</p>}
    {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>}
    {projects.length ? <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{projects.map((project) => <article key={project.id} className="group overflow-hidden rounded-[1.5rem] border border-[#E0E6E1] bg-white shadow-[0_16px_45px_rgba(25,62,52,.07)]">
      <Link href={`/projects/${project.id}`} className="block">
        <div className="relative aspect-[16/10] bg-[#E6EEE9]">{project.coverImageUrl ? <Image unoptimized fill src={project.coverImageUrl} alt="" className="object-cover transition duration-500 group-hover:scale-[1.025]" /> : <div className="grid h-full place-items-center text-[#6C8F81]"><FolderOpen size={38} /></div>}<span className="absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1 text-[9px] font-bold uppercase tracking-widest text-[#1F6B47]">{project.propertyType}</span></div>
        <div className="p-5"><div className="flex items-start justify-between gap-3"><div><h2 className="font-serif text-2xl font-bold">{project.title}</h2><p className="mt-1 text-xs text-[#71807A]">Updated {formatDate(project.updatedAt)} · {project.assets.length} {project.assets.length === 1 ? "asset" : "assets"}</p></div><ArrowRight className="mt-1 text-[#D4603C]" size={18} /></div></div>
      </Link>
      <div className="flex items-center justify-between border-t border-[#EDF0ED] px-5 py-3"><span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#2D8B5F]"><Sparkles size={12} /> {project.status}</span><button onClick={() => void archiveProject(project.id)} className="flex items-center gap-1.5 text-xs font-semibold text-[#7B8682] hover:text-[#B95031]"><Archive size={14} /> Archive</button></div>
    </article>)}</div> : <div className="mt-8 rounded-[1.7rem] border border-dashed border-[#BFCFC7] bg-[#F0F5F0] px-6 py-16 text-center"><FolderOpen className="mx-auto text-[#2D8B5F]" size={42} /><h2 className="mt-4 font-serif text-3xl font-bold">Your project library starts here.</h2><p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[#62736C]">Create a blank project above, or return to Reimagine and save a generated concept with its private source photo and design brief.</p><Link href="/" className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#2D8B5F] px-5 text-sm font-bold text-white">Visualize a space <ArrowRight size={16} /></Link></div>}
  </>;
}

export const PROJECT_TYPE_OPTIONS: Array<[PropertyType, string]> = [["room", "Room"], ["pool", "Pool"], ["backyard", "Backyard"], ["exterior", "Exterior"], ["other", "Other"]];

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}
