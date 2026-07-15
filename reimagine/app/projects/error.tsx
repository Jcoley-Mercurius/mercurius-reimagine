"use client";

import Link from "next/link";

export default function ProjectsError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="grid min-h-screen place-items-center bg-[#FAFAF7] px-6 text-center"><div><p className="eyebrow">Project library</p><h1 className="mt-4 font-serif text-4xl font-bold">Projects are temporarily unavailable.</h1><p className="mt-3 text-sm text-[#67766F]">Your project data has not been changed. Retry the database connection or return to the visualization workspace.</p><div className="mt-6 flex justify-center gap-3"><button onClick={reset} className="h-11 rounded-xl bg-[#2D8B5F] px-5 text-sm font-bold text-white">Try again</button><Link href="/" className="flex h-11 items-center rounded-xl border border-[#BFCFC7] px-5 text-sm font-bold text-[#1F6B47]">Back to Reimagine</Link></div></div></main>;
}
