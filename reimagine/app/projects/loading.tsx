export default function ProjectsLoading() {
  return <main className="min-h-screen animate-pulse bg-[#FAFAF7] px-5 py-28"><div className="mx-auto max-w-7xl"><div className="h-12 w-64 rounded-xl bg-[#E3EAE5]" /><div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[1, 2, 3].map((item) => <div key={item} className="h-72 rounded-[1.5rem] bg-[#E8EEE9]" />)}</div></div></main>;
}
