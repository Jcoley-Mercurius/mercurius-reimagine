import Link from "next/link";

export default function ProjectNotFound() {
  return <main className="grid min-h-screen place-items-center bg-[#FAFAF7] px-6 text-center"><div><p className="eyebrow">Private project</p><h1 className="mt-4 font-serif text-4xl font-bold">This project isn’t available.</h1><p className="mt-3 text-sm text-[#67766F]">It may belong to another session, have been archived, or no longer exist.</p><Link href="/projects" className="mt-6 inline-flex h-11 items-center rounded-xl bg-[#2D8B5F] px-5 text-sm font-bold text-white">Return to My Projects</Link></div></main>;
}
