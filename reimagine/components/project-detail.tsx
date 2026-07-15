"use client";

import { Archive, Check, Download, FileJson, Link2, LoaderCircle, Save, Share2, ShieldCheck, Unlink } from "lucide-react";
import Image from "next/image";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { PROJECT_TYPE_OPTIONS } from "@/components/project-library";
import type { ClientProject, ProjectShare } from "@/types/projects";

export function ProjectDetail({ initialProject }: { initialProject: ClientProject }) {
  const [project, setProject] = useState(initialProject);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [share, setShare] = useState<ProjectShare | null>(null);
  const [sharePending, setSharePending] = useState(false);
  const router = useRouter();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true); setError(""); setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.get("title"),
          propertyType: form.get("propertyType"),
          brief: {
            ...project.brief,
            budgetRange: String(form.get("budgetRange") || "").trim() || undefined,
            hurricanePreparedness: form.get("hurricanePreparedness") === "on",
          },
        }),
      });
      const data = await response.json() as { project?: ClientProject; error?: string };
      if (!response.ok || !data.project) throw new Error(data.error || "Changes could not be saved.");
      setProject(data.project); setMessage("Project updated"); router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Changes could not be saved.");
    } finally { setPending(false); }
  }

  async function archive() {
    setPending(true); setError("");
    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
      if (response.ok) return router.push("/projects");
      const data = await response.json() as { error?: string };
      throw new Error(data.error || "The project could not be archived.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The project could not be archived.");
      setPending(false);
    }
  }

  async function createShare() {
    setSharePending(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/projects/${project.id}/share`, { method: "POST" });
      const data = await response.json() as { share?: ProjectShare; error?: string };
      if (!response.ok || !data.share) throw new Error(data.error || "A share link could not be created.");
      const publicShare = { ...data.share, url: new URL(data.share.url, window.location.origin).toString() };
      setShare(publicShare);
      await navigator.clipboard.writeText(publicShare.url).catch(() => undefined);
      setMessage("Public link created and copied");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "A share link could not be created.");
    } finally { setSharePending(false); }
  }

  async function copyShare() {
    if (!share) return;
    await navigator.clipboard.writeText(share.url);
    setMessage("Public link copied");
  }

  async function revokeShare() {
    setSharePending(true); setError("");
    try {
      const response = await fetch(`/api/projects/${project.id}/share`, { method: "DELETE" });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Sharing could not be stopped.");
      setShare(null); setMessage("Public link revoked");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Sharing could not be stopped.");
    } finally { setSharePending(false); }
  }

  return <div className="grid gap-8 lg:grid-cols-[1.2fr_.8fr]">
    <section><div className="grid gap-4 sm:grid-cols-2">{project.assetPreviews?.length ? project.assetPreviews.map((asset) => <figure key={asset.assetId} className="overflow-hidden rounded-[1.4rem] border border-[#DDE5E0] bg-[#E6EEE9]"><div className="relative aspect-[4/3]">{asset.imageUrl ? <Image unoptimized fill src={asset.imageUrl} alt={`${asset.role} project asset`} className="object-cover" /> : <div className="grid h-full place-items-center text-sm text-[#73827C]">Preview unavailable</div>}</div><figcaption className="px-4 py-3 text-[10px] font-bold uppercase tracking-widest text-[#2D8B5F]">{asset.role}</figcaption></figure>) : <div className="col-span-full grid min-h-72 place-items-center rounded-[1.5rem] border border-dashed border-[#BACBC2] bg-[#F0F5F0] text-center"><div><p className="font-serif text-2xl font-bold">No visual assets yet</p><p className="mt-2 text-sm text-[#66766F]">Generate a concept and save it into this project in a future linking step.</p></div></div>}</div></section>
    <aside><form onSubmit={save} className="rounded-[1.5rem] border border-[#DDE5E0] bg-white p-6 shadow-[0_18px_50px_rgba(25,62,52,.07)]"><p className="eyebrow">Project details</p><label className="mt-5 block text-xs font-bold text-[#40524B]">Name<input name="title" required maxLength={160} defaultValue={project.title} className="mt-1.5 h-12 w-full rounded-xl border border-[#CCD7D1] px-4 text-sm font-normal outline-none focus:border-[#2D8B5F]" /></label><label className="mt-4 block text-xs font-bold text-[#40524B]">Space<select name="propertyType" defaultValue={project.propertyType} className="mt-1.5 h-12 w-full rounded-xl border border-[#CCD7D1] bg-white px-3 text-sm font-normal outline-none focus:border-[#2D8B5F]">{PROJECT_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="mt-4 block text-xs font-bold text-[#40524B]">Budget range<input name="budgetRange" maxLength={100} defaultValue={project.brief.budgetRange || ""} placeholder="Exploring / $25k–$50k" className="mt-1.5 h-12 w-full rounded-xl border border-[#CCD7D1] px-4 text-sm font-normal outline-none focus:border-[#2D8B5F]" /></label><label className="mt-4 flex items-start gap-3 rounded-xl bg-[#F0F5F0] p-4 text-sm text-[#40524B]"><input name="hurricanePreparedness" type="checkbox" defaultChecked={project.brief.hurricanePreparedness} className="mt-1 size-4 accent-[#2D8B5F]" /><span><strong className="block">Hurricane-preparedness priority</strong><span className="mt-1 block text-xs leading-5 text-[#6B7A74]">Keep resilience and SWFL conditions in the project brief.</span></span></label>{message && <p role="status" className="mt-4 flex items-center gap-2 text-sm font-semibold text-[#1B7340]"><Check size={15} /> {message}</p>}{error && <p role="alert" className="mt-4 text-sm font-semibold text-red-700">{error}</p>}<button disabled={pending} className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2D8B5F] text-sm font-bold text-white disabled:opacity-50">{pending ? <LoaderCircle className="animate-spin" size={17} /> : <Save size={17} />} Save changes</button></form>
      <section className="mt-4 rounded-[1.5rem] border border-[#DDE5E0] bg-white p-5"><div className="flex items-center gap-2 text-[#1F6B47]"><Share2 size={17} /><h2 className="text-sm font-bold">Share and export</h2></div><p className="mt-2 text-xs leading-5 text-[#63736D]">Public links show concepts and planning details only. Source photos and ownership data stay private.</p>{share ? <div className="mt-4"><input readOnly aria-label="Public project link" value={share.url} className="h-11 w-full rounded-xl border border-[#CCD7D1] bg-[#FAFAF7] px-3 text-xs text-[#40524B]" /><p className="mt-2 text-[10px] text-[#78857F]">Expires {new Date(share.expiresAt).toLocaleDateString()}</p><div className="mt-3 grid grid-cols-2 gap-2"><button type="button" onClick={() => void copyShare()} className="flex h-10 items-center justify-center gap-2 rounded-xl bg-[#E6F4EA] text-xs font-bold text-[#1F6B47]"><Link2 size={14} /> Copy link</button><button type="button" disabled={sharePending} onClick={() => void revokeShare()} className="flex h-10 items-center justify-center gap-2 rounded-xl border border-[#E0C9C1] text-xs font-bold text-[#A64D34]"><Unlink size={14} /> Stop sharing</button></div></div> : <button type="button" disabled={sharePending} onClick={() => void createShare()} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#D4603C] text-xs font-bold text-white disabled:opacity-50">{sharePending ? <LoaderCircle className="animate-spin" size={15} /> : <Share2 size={15} />} Create public link</button>}<div className="mt-3 grid grid-cols-2 gap-2"><a href={`/api/projects/${project.id}/export?format=pdf`} className="flex h-10 items-center justify-center gap-2 rounded-xl border border-[#BDD0C6] text-xs font-bold text-[#1F6B47]"><Download size={14} /> PDF brief</a><a href={`/api/projects/${project.id}/export?format=json`} className="flex h-10 items-center justify-center gap-2 rounded-xl border border-[#BDD0C6] text-xs font-bold text-[#1F6B47]"><FileJson size={14} /> JSON</a></div></section>
      <div className="mt-4 flex items-start gap-3 rounded-xl border border-[#DDE5E0] bg-[#FAFAF7] p-4 text-xs leading-5 text-[#63736D]"><ShieldCheck className="mt-0.5 shrink-0 text-[#2D8B5F]" size={17} /> Private project assets use short-lived signed links. Public links are revocable and expire automatically.</div><button disabled={pending} onClick={() => void archive()} className="mt-4 flex items-center gap-2 text-xs font-bold text-[#A64D34]"><Archive size={15} /> Archive project</button></aside>
  </div>;
}
