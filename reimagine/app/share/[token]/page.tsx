import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BadgeCheck, ShieldCheck, Sparkles } from "lucide-react";
import { notFound } from "next/navigation";
import { presentPublicProject } from "@/lib/project-presenter";
import { projectShareRepository } from "@/lib/project-share-repository";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Shared Reimagine™ Project | Mercurius",
  description: "A private project concept shared through Reimagine by Mercurius.",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function SharedProjectPage({ params }: { params: Promise<{ token: string }> }) {
  const project = await projectShareRepository.getByToken((await params).token);
  if (!project) notFound();
  const shared = await presentPublicProject(project);

  return <main className="min-h-screen bg-[#FAFAF7] text-[#1A1A1A]">
    <header className="border-b border-[#DCE5E0] bg-white/80 backdrop-blur"><div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-5 lg:px-10"><Link href="/" className="flex items-center gap-3"><span aria-hidden="true" className="brand-mark"><span>M</span><i /></span><span><span className="block font-serif text-xl font-bold leading-5">Reimagine<span className="text-[#D4603C]">™</span></span><span className="text-[9px] font-bold uppercase tracking-[.24em] text-[#2D8B5F]">By Mercurius</span></span></Link><span className="flex items-center gap-2 rounded-full bg-[#E6F4EA] px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[#1B7340]"><ShieldCheck size={13} /> Shared view</span></div></header>
    <section className="mx-auto max-w-6xl px-5 py-12 lg:px-10 lg:py-16">
      <div className="max-w-3xl"><span className="eyebrow"><Sparkles size={15} /> Reimagine project concept</span><h1 className="mt-5 font-serif text-5xl tracking-tight sm:text-6xl">{shared.title}</h1><p className="mt-4 max-w-2xl text-lg leading-8 text-[#60716A]">A visual direction prepared in Reimagine™ to make project conversations clearer and connect inspiration with qualified SWFL professionals.</p><div className="mt-5 flex flex-wrap gap-2"><Tag>{shared.propertyType}</Tag><Tag>{shared.status}</Tag>{shared.brief.styles?.map((style) => <Tag key={style}>{style}</Tag>)}</div></div>
      {shared.assets.length ? <div className="mt-10 grid gap-5 md:grid-cols-2">{shared.assets.map((asset, index) => <figure key={`${asset.role}-${index}`} className="overflow-hidden rounded-[1.7rem] border border-white bg-white shadow-[0_20px_60px_rgba(25,62,52,.1)]"><div className="relative aspect-[4/3] bg-[#E6EEE9]"><Image unoptimized fill priority={index === 0} referrerPolicy="no-referrer" src={asset.imageUrl} alt={`${shared.title} concept ${index + 1}`} className="object-cover" /><span className="absolute bottom-3 right-3 rounded-md bg-[#10251F]/75 px-3 py-1.5 text-[9px] font-bold tracking-widest text-white">REIMAGINE™ CONCEPT</span></div></figure>)}</div> : <div className="mt-10 rounded-[1.5rem] border border-dashed border-[#BFCFC7] bg-[#F0F5F0] p-12 text-center text-[#60716A]">The project concept image is temporarily unavailable.</div>}
      <div className="mt-10 grid gap-5 lg:grid-cols-[1.2fr_.8fr]"><section className="rounded-[1.5rem] border border-[#DCE5E0] bg-white p-6"><h2 className="font-serif text-3xl font-bold">Project direction</h2><dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2"><Detail label="Budget direction" value={shared.brief.budgetRange || "Not specified"} /><Detail label="Hurricane preparedness" value={shared.brief.hurricanePreparedness ? "Priority" : "Not specified"} /><Detail label="Requested features" value={shared.brief.requestedFeatures?.join(" · ") || "To be refined"} /></dl></section><aside className="rounded-[1.5rem] bg-[#10251F] p-6 text-white"><BadgeCheck className="text-[#79C69E]" size={27} /><h2 className="mt-4 font-serif text-3xl font-bold">Turn the vision into a real project.</h2><p className="mt-3 text-sm leading-6 text-white/70">Mercurius helps match clear project concepts with vetted local professionals across Cape Coral, Fort Myers, and SWFL.</p><Link href="/" className="mt-6 flex h-12 items-center justify-center gap-2 rounded-xl bg-[#D4603C] px-5 text-sm font-bold text-white">Start your own project <ArrowRight size={16} /></Link></aside></div>
      <p className="mt-8 text-center text-xs leading-5 text-[#78857F]">AI visualization for planning and inspiration. Source photos, account details, and private project identifiers are not included in this shared view.</p>
    </section>
  </main>;
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-[#E6F4EA] px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[#1B7340]">{children}</span>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-[10px] font-bold uppercase tracking-wider text-[#2D8B5F]">{label}</dt><dd className="mt-1 leading-6 text-[#4F6059]">{value}</dd></div>;
}
