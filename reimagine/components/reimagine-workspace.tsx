"use client";

import {
  ArrowRight,
  BadgeCheck,
  Box,
  BrainCircuit,
  Check,
  ChevronLeft,
  Clock3,
  Crown,
  Download,
  FileText,
  FolderOpen,
  ImagePlus,
  Images,
  LoaderCircle,
  Link2,
  MapPin,
  MessageCircleMore,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Upload,
  WandSparkles,
  X,
} from "lucide-react";
import NextImage from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ChangeEvent, DragEvent, FormEvent, useEffect, useRef, useState } from "react";
import { useMediaUpload, type MediaUploadState } from "@/hooks/use-media-upload";
import { AccountControls } from "@/components/account-controls";
import type { ClientAsset } from "@/types/assets";
import type { ClientGenerationJob } from "@/types/generation";
import type { ClientProject, PropertyType } from "@/types/projects";
import {
  buildMockVariations,
  ChatMessage,
  QUICK_REPLIES,
  STYLE_PRESETS,
  STARTER_MESSAGE,
  validateImage,
  Variation,
} from "@/lib/reimagine";

type Stage = "upload" | "design" | "gallery";
type GenerationResponse = {
  job?: ClientGenerationJob;
  concepts?: Variation[];
  error?: string;
  warning?: string;
  provider?: string;
  model?: string;
  demo?: boolean;
};

const Concept3DViewer = dynamic(() => import("@/components/concept-3d-viewer"), {
  ssr: false,
  loading: () => <div className="fixed inset-0 z-[80] grid place-items-center bg-[#10251F]/75"><div className="flex items-center gap-3 rounded-2xl bg-white px-5 py-4 text-sm font-bold text-[#1F6B47]"><LoaderCircle className="animate-spin" size={18} /> Loading 3D viewer…</div></div>,
});

function uploadStatusCopy(state: MediaUploadState, hasReadyAsset: boolean) {
  if (hasReadyAsset || state.status === "ready") return "Securely prepared and ready to design";
  if (state.status === "preparing") return "Preparing secure upload…";
  if (state.status === "uploading") return `Uploading securely · ${state.progress}%`;
  if (state.status === "processing") return "Checking and removing photo metadata…";
  if (state.status === "error") return "Upload needs attention";
  return "JPG, PNG, or WebP · up to 10 MB";
}

function isClientJobTerminal(job: ClientGenerationJob) {
  return job.status === "succeeded" || job.status === "partial" || job.status === "failed" || job.status === "cancelled";
}

export function ReimagineWorkspace({ authenticationEnabled }: { authenticationEnabled: boolean }) {
  const [stage, setStage] = useState<Stage>("upload");
  const [fileName, setFileName] = useState("");
  const [sourceAsset, setSourceAsset] = useState<ClientAsset | null>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([STARTER_MESSAGE]);
  const [input, setInput] = useState("");
  const [isReplying, setIsReplying] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [variations, setVariations] = useState<Variation[]>([]);
  const [variationCount, setVariationCount] = useState(3);
  const [selectedStyles, setSelectedStyles] = useState<string[]>([]);
  const [generationProvider, setGenerationProvider] = useState("");
  const [generationJob, setGenerationJob] = useState<ClientGenerationJob | null>(null);
  const [savingVariationIds, setSavingVariationIds] = useState<string[]>([]);
  const [matchConcept, setMatchConcept] = useState<Variation | null>(null);
  const [concept3D, setConcept3D] = useState<Variation | null>(null);
  const [toast, setToast] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const mediaUpload = useMediaUpload();

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isReplying]);
  useEffect(() => {
    const timer = toast ? window.setTimeout(() => setToast(""), 2800) : undefined;
    return () => { if (timer) window.clearTimeout(timer); };
  }, [toast]);

  async function acceptFile(nextFile?: File) {
    if (!nextFile) return;
    const validationError = validateImage(nextFile);
    if (validationError) return setError(validationError);
    if (preview) URL.revokeObjectURL(preview);
    setFileName(nextFile.name);
    setSourceAsset(null);
    setPreview(URL.createObjectURL(nextFile));
    setError("");
    try {
      const asset = await mediaUpload.uploadSource(nextFile);
      setSourceAsset(asset);
    } catch (uploadError) {
      if (!(uploadError instanceof Error) || uploadError.name !== "AbortError") {
        setError(uploadError instanceof Error ? uploadError.message : "The photo could not be uploaded.");
      }
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    void acceptFile(event.dataTransfer.files[0]);
  }

  async function sendMessage(text = input) {
    const clean = text.trim();
    if (!clean || isReplying) return;
    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", content: clean };
    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    setInput("");
    setIsReplying(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages.map(({ role, content }) => ({ role, content })) }),
      });
      const data = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "The design guide is unavailable.");
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", content: data.message || "Tell me a little more about what you envision." }]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "The design guide is unavailable.");
    } finally {
      setIsReplying(false);
    }
  }

  function chooseStyle(style: string) {
    if (isReplying) return;
    const isSelected = selectedStyles.includes(style);
    setSelectedStyles((current) => isSelected ? current.filter((item) => item !== style) : [...current, style]);
    void sendMessage(`${isSelected ? "Remove" : "Add"} ${style} ${isSelected ? "from" : "to"} my design direction.`);
  }

  async function generateConcepts() {
    if (!sourceAsset || sourceAsset.status !== "ready" || !preview || isGenerating) return;
    setIsGenerating(true);
    setError("");
    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          sourceAssetId: sourceAsset.id,
          direction: messages.filter((message) => message.role === "user").map((message) => message.content).join("; ") || "A polished SWFL-ready refresh",
          count: variationCount,
          styles: selectedStyles,
        }),
      });
      let data = (await response.json()) as GenerationResponse;
      if (!response.ok) throw new Error(data.error || "Generation failed.");
      if (data.demo) {
        setVariations(buildMockVariations(preview, variationCount, selectedStyles));
        setGenerationJob(data.job || null);
      } else {
        if (!data.job) throw new Error("The generation job could not be started.");
        setGenerationJob(data.job);
        if (!isClientJobTerminal(data.job)) data = await pollGenerationJob(data.job.id);
        if (!data.job || data.job.status === "failed" || data.job.status === "cancelled") throw new Error("The image providers could not complete this concept set.");
        setGenerationJob(data.job);
        setVariations(data.concepts || []);
      }
      setGenerationProvider(data.provider === "demo" ? "Local preview" : data.provider ? `${data.provider}${data.model ? ` · ${data.model}` : ""}` : "AI image model");
      if (data.warning) setToast(data.warning);
      setStage("gallery");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Generation failed.");
    } finally {
      setIsGenerating(false);
    }
  }

  async function pollGenerationJob(jobId: string) {
    for (let attempt = 0; attempt < 360; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 1_000));
      const response = await fetch(`/api/generations/${jobId}`, { cache: "no-store" });
      const data = (await response.json()) as GenerationResponse;
      if (!response.ok || !data.job) throw new Error(data.error || "Generation progress is unavailable.");
      setGenerationJob(data.job);
      if (data.concepts?.length) setVariations(data.concepts);
      if (data.provider) setGenerationProvider(`${data.provider}${data.model ? ` · ${data.model}` : ""}`);
      if (isClientJobTerminal(data.job)) return data;
    }
    throw new Error("Generation is taking longer than expected. Your job is saved; try checking it again shortly.");
  }

  async function retryFailedConcepts() {
    if (!generationJob || isGenerating || generationJob.failedCount < 1) return;
    setIsGenerating(true);
    setError("");
    try {
      const response = await fetch(`/api/generations/${generationJob.id}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const queued = (await response.json()) as GenerationResponse;
      if (!response.ok || !queued.job) throw new Error(queued.error || "Failed concepts could not be retried.");
      setGenerationJob(queued.job);
      const completed = await pollGenerationJob(queued.job.id);
      if (completed.job) setGenerationJob(completed.job);
      if (completed.concepts?.length) setVariations(completed.concepts);
      if (completed.job?.status === "failed") throw new Error("The retry did not produce a concept. Please adjust the direction and try again.");
      setToast(completed.job?.status === "partial" ? "Some variations still need attention" : "All requested concepts are ready");
    } catch (retryError) {
      setError(retryError instanceof Error ? retryError.message : "Failed concepts could not be retried.");
    } finally {
      setIsGenerating(false);
    }
  }

  function refineVariation(variation: Variation) {
    setStage("design");
    setMessages((current) => [...current, {
      id: crypto.randomUUID(),
      role: "assistant",
      content: `Let’s refine “${variation.name}.” Tell me exactly what you want to keep, change, add, or remove, then generate a new set when you’re ready.`,
    }]);
    setInput(`For ${variation.name}, I’d like to `);
  }

  async function saveToProject(id: string) {
    const selected = variations.find((item) => item.id === id);
    if (!selected || selected.saved || savingVariationIds.includes(id)) return selected?.projectId;
    if (!sourceAsset || !selected.assetId) {
      setError("Only stored AI concepts can be added to the persistent project library. Configure a real image provider first.");
      return;
    }
    setSavingVariationIds((current) => [...current, id]);
    setError("");
    try {
      const assets = [
        { assetId: sourceAsset.normalizedAssetId || sourceAsset.id, role: "source", sortOrder: 0 },
        ...(sourceAsset.thumbnailAssetId ? [{ assetId: sourceAsset.thumbnailAssetId, role: "thumbnail", sortOrder: 0 }] : []),
        { assetId: selected.assetId, role: "concept", sortOrder: 0 },
      ];
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: selected.name,
          propertyType: inferPropertyType(messages),
          brief: {
            styles: selectedStyles,
            hurricanePreparedness: selectedStyles.includes("Hurricane-Resistant"),
            requestedFeatures: messages.filter((message) => message.role === "user").map((message) => message.content.slice(0, 160)).slice(0, 12),
          },
          selectedConceptAssetId: selected.assetId,
          assets,
        }),
      });
      const data = await response.json() as { project?: ClientProject; error?: string };
      if (!response.ok || !data.project) throw new Error(data.error || "The concept could not be saved.");
      setVariations((current) => current.map((item) => item.id === id ? { ...item, saved: true, projectId: data.project!.id } : item));
      setToast("Saved to My Projects");
      return data.project.id;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "The concept could not be saved.");
    } finally {
      setSavingVariationIds((current) => current.filter((item) => item !== id));
    }
  }

  async function openMatching(variation: Variation) {
    const projectId = variation.projectId || (variation.saved ? undefined : await saveToProject(variation.id));
    if (!variation.saved && !projectId) return;
    setMatchConcept({ ...variation, saved: true, projectId: projectId || variation.projectId });
  }

  async function shareProject(variation: Variation) {
    const projectId = variation.projectId || await saveToProject(variation.id);
    if (!projectId) return;
    const response = await fetch(`/api/projects/${projectId}/share`, { method: "POST" });
    const data = await response.json() as { share?: { url: string }; error?: string };
    if (!response.ok || !data.share) return setError(data.error || "A public project link could not be created.");
    const url = new URL(data.share.url, window.location.origin).toString();
    if (navigator.share) {
      await navigator.share({ title: `My Reimagine Project — ${variation.name}`, text: variation.description, url }).catch(() => undefined);
    } else {
      await navigator.clipboard.writeText(url);
      setToast("Public project link copied");
    }
  }

  async function exportProjectPdf(variation: Variation) {
    const projectId = variation.projectId || await saveToProject(variation.id);
    if (!projectId) return;
    window.location.assign(`/api/projects/${projectId}/export?format=pdf`);
  }

  async function shareVariation(variation: Variation) {
    const shareData = { title: `Reimagine — ${variation.name}`, text: variation.description, url: window.location.href };
    if (navigator.share) await navigator.share(shareData).catch(() => undefined);
    else {
      await navigator.clipboard.writeText(window.location.href);
      setToast("Share link copied");
    }
  }

  function downloadVariation(variation: Variation) {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.filter = variation.filter || "none";
      context.drawImage(image, 0, 0);
      context.filter = "none";
      const size = Math.max(18, canvas.width * 0.022);
      context.fillStyle = "rgba(8, 31, 26, .72)";
      context.fillRect(canvas.width - size * 11, canvas.height - size * 2.7, size * 10.2, size * 1.8);
      context.fillStyle = "white";
      context.font = `600 ${size}px sans-serif`;
      context.fillText("REIMAGINE™ CONCEPT", canvas.width - size * 10.5, canvas.height - size * 1.45);
      const link = document.createElement("a");
      link.download = `reimagine-${variation.name.toLowerCase().replaceAll(" ", "-")}.jpg`;
      link.href = canvas.toDataURL("image/jpeg", .92);
      link.click();
    };
    image.src = variation.imageUrl;
  }

  function startNewSpace() {
    if (preview) URL.revokeObjectURL(preview);
    mediaUpload.resetUpload();
    setPreview("");
    setFileName("");
    setSourceAsset(null);
    setStage("upload");
    setVariations([]);
    setMessages([STARTER_MESSAGE]);
    setSelectedStyles([]);
    setVariationCount(3);
    setGenerationProvider("");
    setGenerationJob(null);
    setError("");
  }

  const userMessageCount = messages.filter((message) => message.role === "user").length;

  return (
    <main className="min-h-screen bg-[#FAFAF7] text-[#1A1A1A]">
      <Header authenticationEnabled={authenticationEnabled} stage={stage} onBack={() => setStage(stage === "gallery" ? "design" : "upload")} />
      {toast && <div role="status" className="fixed right-5 top-24 z-50 flex items-center gap-2 rounded-full bg-[#1F6B47] px-5 py-3 text-sm font-semibold text-white shadow-xl"><Check size={16} />{toast}</div>}
      {matchConcept && <VendorMatchDialog concept={matchConcept} onClose={() => setMatchConcept(null)} />}
      {concept3D && <Concept3DViewer concept={concept3D} onClose={() => setConcept3D(null)} />}

      {stage === "upload" && (
        <section className="mx-auto grid max-w-7xl gap-12 px-5 py-12 lg:grid-cols-[.9fr_1.1fr] lg:items-center lg:px-10 lg:py-20">
          <div className="max-w-xl">
            <span className="eyebrow"><Sparkles size={15} /> AI visualization · real local pros</span>
            <h1 className="mt-6 font-serif text-5xl leading-[1.04] tracking-[-.035em] text-[#1A1A1A] sm:text-7xl">Picture the project.<br /><span className="text-[#2D8B5F]">Find the right pro.</span></h1>
            <p className="mt-7 max-w-lg text-lg leading-8 text-[#444]">Turn one photo into a clear project vision. Reimagine™ helps you explore what’s possible, define what you want, and get ready to match with vetted vendors across Cape Coral and Fort Myers.</p>
            <div className="mt-9 grid max-w-lg grid-cols-3 gap-3 text-sm text-[#4e625c]">
              <TrustItem icon={<WandSparkles size={17} />} label="1–6 tailored concepts" />
              <TrustItem icon={<ShieldCheck size={17} />} label="Built for SWFL" />
              <TrustItem icon={<Check size={17} />} label="Vendor-match ready" />
            </div>
            <div className="mt-8 flex max-w-lg items-start gap-3 rounded-2xl border border-[#E0E7E2] bg-white/60 p-4"><div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#E6F4EA] text-[#2D8B5F]"><FileText size={17} /></div><p className="text-sm leading-6 text-[#596862]"><strong className="text-[#1A1A1A]">Useful before you ever hire.</strong> Leave with a visual direction, clearer scope, shareable project link, and vendor-ready PDF brief.</p></div>
          </div>

          <div className="rounded-[2rem] border border-white/80 bg-white/65 p-3 shadow-[0_30px_80px_rgba(25,62,52,.13)] backdrop-blur">
            <div onDrop={onDrop} onDragOver={(event) => event.preventDefault()} className="relative flex min-h-[430px] flex-col items-center justify-center overflow-hidden rounded-[1.55rem] border border-dashed border-[#8ea89f] bg-[#F0F5F0] p-8 text-center">
              {preview ? <NextImage unoptimized fill src={preview} alt="Your uploaded space" className="object-cover" /> : <div className="absolute inset-0 upload-grid opacity-40" />}
              {preview && <div className="absolute inset-0 bg-gradient-to-t from-[#1A1A1A]/70 via-transparent to-transparent" />}
              <div className={`relative z-10 ${preview ? "mt-auto text-white" : ""}`}>
                <div className={`mx-auto flex size-16 items-center justify-center rounded-2xl ${preview ? "bg-white/20 backdrop-blur" : "bg-white text-[#D4603C] shadow-sm"}`}><ImagePlus size={28} /></div>
                <h2 className="mt-5 text-xl font-semibold">{preview ? fileName : "Drop your space here"}</h2>
                <p className={`mt-2 text-sm ${preview ? "text-white/80" : "text-[#687b75]"}`}>{uploadStatusCopy(mediaUpload.state, Boolean(sourceAsset))}</p>
                <button onClick={() => inputRef.current?.click()} className={`mt-6 inline-flex h-12 items-center gap-2 rounded-full px-6 text-sm font-semibold transition ${preview ? "bg-white text-[#2D8B5F] hover:bg-[#f4eee5]" : "bg-[#2D8B5F] text-white hover:bg-[#1F6B47]"}`}><Upload size={17} />{preview ? "Choose another" : "Choose a photo"}</button>
              </div>
              <input ref={inputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event: ChangeEvent<HTMLInputElement>) => void acceptFile(event.target.files?.[0])} />
            </div>
            {error && <p role="alert" className="px-4 pt-3 text-sm font-medium text-red-700">{error}</p>}
            <button disabled={!sourceAsset || sourceAsset.status !== "ready"} onClick={() => setStage("design")} className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#2D8B5F] text-sm font-bold text-white shadow-[0_4px_18px_rgba(45,139,95,.24)] transition hover:-translate-y-0.5 hover:bg-[#1F6B47] disabled:cursor-not-allowed disabled:opacity-40">Visualize my project <ArrowRight size={18} /></button>
          </div>
        </section>
      )}

      {stage === "design" && (
        <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div><span className="eyebrow"><MessageCircleMore size={15} /> Design conversation</span><h1 className="mt-3 font-serif text-4xl tracking-tight sm:text-5xl">Let’s shape your vision.</h1></div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#65766f]"><span className="size-2 animate-pulse rounded-full bg-emerald-500" /> Your photo stays private to this session</div>
          </div>
          <div className="grid min-h-[660px] overflow-hidden rounded-[2rem] border border-[#d8ded6] bg-white shadow-[0_24px_70px_rgba(25,62,52,.1)] lg:grid-cols-[.82fr_1.18fr]">
            <div className="relative min-h-[300px] bg-[#dfe5dd] lg:min-h-full"><NextImage unoptimized fill src={preview} alt="Original space to reimagine" className="object-cover" /><span className="absolute left-5 top-5 rounded-full bg-[#122f29]/75 px-4 py-2 text-xs font-bold uppercase tracking-widest text-white backdrop-blur">Original</span><div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0d2822]/80 to-transparent p-6 pt-28 text-white"><p className="text-xs uppercase tracking-[.18em] text-white/65">Your project</p><p className="mt-1 font-serif text-2xl">A space ready for possibility</p></div></div>
            <div className="flex min-h-[620px] flex-col">
              <div className="flex items-center justify-between border-b border-[#edf0eb] px-5 py-4 sm:px-7"><div className="flex items-center gap-3"><div className="flex size-10 items-center justify-center rounded-full bg-[#2D8B5F] text-white"><Sparkles size={18} /></div><div><p className="text-sm font-bold">Mercurius Design Guide</p><p className="text-xs text-[#73817c]">Powered by AI · SWFL-aware</p></div></div><span className="rounded-full bg-[#E8F5ED] px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-[#1B7340]">Private</span></div>
              <div className="flex-1 space-y-5 overflow-y-auto px-5 py-6 sm:px-7">
                {messages.map((message) => <div key={message.id} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}><div className={`max-w-[86%] rounded-2xl px-4 py-3 text-sm leading-6 ${message.role === "user" ? "rounded-br-sm bg-[#2D8B5F] text-white" : "rounded-bl-sm bg-[#f0f2ed] text-[#304b44]"}`}>{message.content}</div></div>)}
                {messages.length === 1 && <div className="flex flex-wrap gap-2">{QUICK_REPLIES.map((reply) => <button key={reply} onClick={() => sendMessage(reply)} className="rounded-full border border-[#cad5cf] px-4 py-2 text-xs font-semibold text-[#1F6B47] hover:border-[#D4603C] hover:text-[#C45434]">{reply}</button>)}</div>}
                <div className="rounded-2xl border border-[#E2E8E3] bg-[#FAFAF7] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#6B6B6B]">Style shortcuts</p>
                  <div className="mt-3 flex flex-wrap gap-2">{STYLE_PRESETS.map((style) => <button key={style} disabled={isReplying} onClick={() => chooseStyle(style)} className={`rounded-full border px-3 py-2 text-xs font-semibold transition ${selectedStyles.includes(style) ? "border-[#2D8B5F] bg-[#E6F4EA] text-[#1B7340]" : "border-[#D8DED9] bg-white text-[#4C5E58] hover:border-[#2D8B5F]"}`}>{selectedStyles.includes(style) && <Check className="mr-1 inline" size={12} />}{style}</button>)}</div>
                  <p className="mt-3 text-[11px] text-[#7A8782]">Combine presets or describe any custom aesthetic in the chat.</p>
                </div>
                {isReplying && <div className="flex w-fit gap-1 rounded-2xl bg-[#f0f2ed] px-4 py-4"><i className="typing-dot" /><i className="typing-dot [animation-delay:150ms]" /><i className="typing-dot [animation-delay:300ms]" /></div>}
                <div ref={chatEndRef} />
              </div>
              {error && <div role="alert" className="mx-5 mb-2 flex items-center justify-between rounded-xl bg-red-50 px-4 py-2 text-xs font-medium text-red-700"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError("")}><X size={14} /></button></div>}
              <div className="border-t border-[#edf0eb] p-4 sm:p-5">
                <form onSubmit={(event: FormEvent) => { event.preventDefault(); sendMessage(); }} className="flex gap-2 rounded-2xl border border-[#ccd7d1] bg-white p-2 focus-within:border-[#6d9488] focus-within:ring-4 focus-within:ring-[#E8F5ED]"><label htmlFor="design-message" className="sr-only">Your design preferences</label><input id="design-message" maxLength={600} value={input} onChange={(event) => setInput(event.target.value)} placeholder="Tell me what you envision…" className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none placeholder:text-[#89958f]" /><button disabled={!input.trim() || isReplying} aria-label="Send message" className="flex size-10 items-center justify-center rounded-xl bg-[#2D8B5F] text-white disabled:opacity-35"><Send size={17} /></button></form>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="hidden text-[11px] text-[#82908b] sm:block">Avoid sharing names, addresses, or personal details.</p>
                  <div className="ml-auto flex items-center gap-2"><label htmlFor="variation-count" className="text-xs font-semibold text-[#5F6E69]">Variations</label><select id="variation-count" value={variationCount} onChange={(event) => setVariationCount(Number(event.target.value))} className="h-11 rounded-xl border border-[#CCD7D1] bg-white px-3 text-sm font-bold outline-none focus:border-[#2D8B5F]">{[1, 2, 3, 4, 5, 6].map((count) => <option key={count} value={count}>{count}</option>)}</select><button disabled={isGenerating || userMessageCount < 1} onClick={generateConcepts} className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#D4603C] px-5 text-xs font-bold text-white hover:bg-[#B94F2E] disabled:opacity-40">{isGenerating ? <><LoaderCircle className="animate-spin" size={16} /> Creating {generationJob ? `${generationJob.completedCount}/${generationJob.requestedCount}` : variationCount}…</> : <><WandSparkles size={16} /> Generate {variationCount} {variationCount === 1 ? "concept" : "concepts"}</>}</button></div>
                </div>
                <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#FFF7F1] px-3 py-2 text-[10px] leading-4 text-[#87513E]"><Crown size={14} className="shrink-0 text-[#D4603C]" /><span><strong>Spark Pro preview:</strong> unlimited concept generations, project history, and priority AI vendor matching.</span></div>
              </div>
            </div>
          </div>
        </section>
      )}

      {stage === "gallery" && (
        <section className="mx-auto max-w-7xl px-5 py-10 lg:px-10 lg:py-14">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><span className="eyebrow"><Images size={15} /> Your concept collection</span><h1 className="mt-4 font-serif text-5xl tracking-tight sm:text-6xl">{variations.length} {variations.length === 1 ? "way" : "ways"} forward.</h1><p className="mt-3 text-[#64756f]">Choose a direction, refine it conversationally, or generate a completely new set.</p>{generationProvider && <p className="mt-2 text-[10px] font-bold uppercase tracking-[.14em] text-[#2D8B5F]">Generated with {generationProvider}</p>}{generationJob && <p className="mt-1 text-[10px] font-semibold text-[#687973]">Job {generationJob.completedCount}/{generationJob.requestedCount} complete · {generationJob.status}</p>}</div><div className="flex flex-wrap gap-2">{generationJob && generationJob.failedCount > 0 && isClientJobTerminal(generationJob) && <button disabled={isGenerating} onClick={retryFailedConcepts} className="flex w-fit items-center gap-2 rounded-full bg-[#FFF1E9] px-5 py-3 text-xs font-bold text-[#B95031] disabled:opacity-50">{isGenerating ? <LoaderCircle className="animate-spin" size={16} /> : <RotateCcw size={16} />} Retry {generationJob.failedCount} failed</button>}<button onClick={() => setStage("design")} className="flex w-fit items-center gap-2 rounded-full border border-[#b9c8c1] px-5 py-3 text-xs font-bold"><ChevronLeft size={16} /> Refine direction</button></div></div>
          <div className="mt-9 grid gap-6 md:grid-cols-2 xl:grid-cols-3">{variations.map((variation, index) => <article key={variation.id} className="group overflow-hidden rounded-[1.6rem] border border-white bg-white shadow-[0_20px_60px_rgba(25,62,52,.1)]"><div className="relative aspect-[4/3] overflow-hidden bg-[#dfe5dd]"><NextImage unoptimized fill src={variation.imageUrl} alt={`${variation.name} after concept`} style={{ filter: variation.filter }} className="object-cover transition duration-700 group-hover:scale-[1.03]" /><span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest text-[#1B7340] backdrop-blur">Concept {String(index + 1).padStart(2, "0")}</span><span className="absolute bottom-3 right-3 rounded-md bg-[#1A1A1A]/72 px-3 py-1.5 text-[9px] font-bold tracking-widest text-white backdrop-blur">REIMAGINE™</span></div><div className="p-5"><h2 className="font-serif text-2xl">{variation.name}</h2><p className="mt-2 min-h-12 text-sm leading-6 text-[#687973]">{variation.description}</p><button onClick={() => setConcept3D(variation)} className="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#8DB5A3] bg-[#F0F5F0] text-xs font-bold text-[#1F6B47] hover:bg-[#E6F4EA]"><Box size={15} /> View in 3D <span className="rounded-full bg-[#D4603C] px-2 py-0.5 text-[8px] uppercase tracking-wider text-white">Beta</span></button><div className="mt-3 flex flex-wrap gap-2"><button aria-label={`Download ${variation.name}`} onClick={() => downloadVariation(variation)} className="icon-button"><Download size={17} /></button><button aria-label={`Share ${variation.name}`} onClick={() => shareVariation(variation)} className="icon-button"><Share2 size={17} /></button><button onClick={() => refineVariation(variation)} className="flex h-10 items-center gap-2 rounded-full border border-[#B8C9C1] px-4 text-xs font-bold text-[#1F6B47]"><WandSparkles size={14} /> Refine</button><button onClick={() => void saveToProject(variation.id)} disabled={variation.saved || savingVariationIds.includes(variation.id)} className="ml-auto flex h-10 items-center gap-2 rounded-full border border-[#B8C9C1] px-4 text-xs font-bold text-[#1F6B47] disabled:border-[#E6F4EA] disabled:bg-[#E6F4EA] disabled:text-[#1B7340]">{savingVariationIds.includes(variation.id) ? <><LoaderCircle className="animate-spin" size={15} /> Saving</> : variation.saved ? <><Check size={15} /> In My Projects</> : <><ImagePlus size={15} /> Save</>}</button></div>{variation.saved && <div className="mt-3 flex gap-2"><button onClick={() => void shareProject(variation)} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#F0F5F0] text-[11px] font-bold text-[#1F6B47]"><Link2 size={13} /> Share project</button><button onClick={() => exportProjectPdf(variation)} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#F0F5F0] text-[11px] font-bold text-[#1F6B47]"><FileText size={13} /> Export PDF</button></div>}<button onClick={() => void openMatching(variation)} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2D8B5F] text-xs font-bold text-white hover:bg-[#1F6B47]">Match with Local Pros <ArrowRight size={15} /></button></div></article>)}</div>
          <div className="mt-8 grid gap-4 rounded-2xl border border-[#d4ddd7] bg-[#F0F5F0] px-6 py-6 sm:grid-cols-[1fr_auto] sm:items-center">
            <div><p className="font-serif text-2xl font-bold text-[#1A1A1A]">Your concept is valuable—with or without the marketplace.</p><p className="mt-1 text-sm text-[#555]">Keep refining, share the project, or export the brief for any contractor. When you’re ready, Mercurius can identify qualified local pros whose specialties fit the design.</p><p className="mt-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#2D8B5F]"><BrainCircuit size={13} /> Concept-aware AI matching</p></div>
            <button onClick={() => variations[0] && void openMatching(variations.find((variation) => variation.saved) || variations[0])} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#2D8B5F] px-6 text-sm font-bold text-white shadow-[0_4px_16px_rgba(45,139,95,.24)] hover:bg-[#1F6B47]">Find My Best Pros <ArrowRight size={17} /></button>
          </div>
          <div className="mt-4 flex flex-col items-center justify-between gap-4 px-2 text-sm text-[#6B6B6B] sm:flex-row"><div className="flex items-center gap-2"><ShieldCheck size={17} className="text-[#2D8B5F]" /><span>Watermarked concepts · temporary private media is automatically scheduled for deletion</span></div><button onClick={startNewSpace} className="shrink-0 font-bold text-[#D4603C]">Start a new space →</button></div>
        </section>
      )}
    </main>
  );
}

const SAMPLE_VENDORS = [
  { name: "Gulf Coast Home & Outdoor", specialty: "Design-build · Cape Coral", rating: "4.9", jobs: "127 verified projects", badge: "96% match", distance: "4.2 mi", response: "Usually replies in 18 min", availability: "Consultations this week", matchReason: "Strong fit for your indoor-outdoor style, finish level, and project scope." },
  { name: "Calusa Renovation Co.", specialty: "Remodeling · Fort Myers", rating: "4.8", jobs: "94 verified projects", badge: "92% match", distance: "8.7 mi", response: "Usually replies in 1 hr", availability: "Next opening: Tuesday", matchReason: "Similar completed transformations and materials aligned with this concept." },
  { name: "Palmetto Property Pros", specialty: "Storm-smart upgrades · SWFL", rating: "4.9", jobs: "81 verified projects", badge: "89% match", distance: "11 mi", response: "Usually replies same day", availability: "Estimates within 48 hrs", matchReason: "Recommended for resilient details and low-maintenance SWFL execution." },
];

function VendorMatchDialog({ concept, onClose }: { concept: Variation; onClose: () => void }) {
  const [quoteRequested, setQuoteRequested] = useState(false);
  const [isMatching, setIsMatching] = useState(true);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  useEffect(() => {
    const timer = window.setTimeout(() => setIsMatching(false), 1100);
    return () => window.clearTimeout(timer);
  }, []);

  function requestQuotes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const requests = JSON.parse(localStorage.getItem("reimagine-quote-requests") || "[]") as object[];
    localStorage.setItem("reimagine-quote-requests", JSON.stringify([...requests, {
      id: crypto.randomUUID(),
      conceptId: concept.id,
      conceptName: concept.name,
      service: String(form.get("service") || "Not specified"),
      zip: String(form.get("zip") || ""),
      timeline: String(form.get("timeline") || "Flexible"),
      createdAt: new Date().toISOString(),
      status: "mock-requested",
    }]));
    setQuoteRequested(true);
  }

  return <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#10251F]/65 p-0 backdrop-blur-sm sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="match-title" className="max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-t-[2rem] bg-[#FAFAF7] shadow-2xl sm:rounded-[2rem]">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E4E7E3] bg-[#FAFAF7]/95 px-5 py-4 backdrop-blur sm:px-7"><div><p className="eyebrow"><BrainCircuit size={14} /> AI marketplace preview</p><h2 id="match-title" className="mt-1 font-serif text-2xl font-bold">Pros selected for “{concept.name}”</h2></div><button onClick={onClose} aria-label="Close vendor matching" className="icon-button bg-white"><X size={18} /></button></div>
      <div className="grid grid-cols-4 border-b border-[#E4E7E3] bg-white px-4 py-3 sm:px-7">{["Visualized", "Project saved", "Pros matched", "Quotes requested"].map((step, index) => <div key={step} className="flex items-center"><span className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${index < (quoteRequested ? 4 : isMatching ? 2 : 3) ? "bg-[#2D8B5F] text-white" : "bg-[#ECEFEB] text-[#8A948F]"}`}>{index < (quoteRequested ? 4 : isMatching ? 2 : 3) ? <Check size={12} /> : index + 1}</span><span className="ml-2 hidden text-[9px] font-bold uppercase tracking-wider text-[#66746F] sm:block">{step}</span>{index < 3 && <span className="mx-2 h-px flex-1 bg-[#DCE2DE]" />}</div>)}</div>
      {isMatching ? <div className="flex min-h-[480px] flex-col items-center justify-center px-6 text-center"><div className="match-loader"><BrainCircuit size={26} /></div><h3 className="mt-7 font-serif text-3xl font-bold">Understanding your concept…</h3><p className="mt-2 max-w-md text-sm leading-6 text-[#66746F]">AI is comparing design style, scope, resilience needs, budget signals, location, vendor specialties, availability, and verified performance.</p><div className="mt-7 flex flex-wrap justify-center gap-2">{["Concept details", "Vetted & insured", "Project fit", "Service radius", "Availability"].map((item) => <span key={item} className="rounded-full bg-[#E6F4EA] px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[#1B7340]">{item}</span>)}</div></div> : quoteRequested ? <div className="mx-auto max-w-xl px-6 py-16 text-center"><div className="success-burst mx-auto flex size-20 items-center justify-center rounded-full bg-[#2D8B5F] text-white shadow-[0_12px_40px_rgba(45,139,95,.3)]"><BadgeCheck size={40} /></div><p className="mt-6 text-[10px] font-bold uppercase tracking-[.2em] text-[#2D8B5F]">Marketplace handoff complete</p><h3 className="mt-2 font-serif text-3xl font-bold">Your project is ready for pros.</h3><p className="mt-3 leading-7 text-[#5C6964]">In the live Mercurius marketplace, these matched professionals would receive “{concept.name},” your project brief, and timeline. You’d track replies and quotes from My Project.</p><div className="mt-6 rounded-2xl border border-[#D9E5DF] bg-[#F0F5F0] p-4 text-left text-sm"><p className="font-bold text-[#1A1A1A]">What happens next</p><p className="mt-1 text-[#5C6964]">Pros review the visual brief → interested matches ask questions → you compare transparent quotes and book.</p></div><button onClick={onClose} className="mt-7 h-12 rounded-xl bg-[#2D8B5F] px-7 text-sm font-bold text-white hover:bg-[#1F6B47]">Track in My Project</button><p className="mt-3 text-[10px] text-[#87918D]">Demo only—no vendor was contacted.</p></div> : <div className="grid lg:grid-cols-[1.1fr_.9fr]">
        <div className="border-b border-[#E4E7E3] p-5 sm:p-7 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between gap-4"><div><h3 className="font-serif text-2xl font-bold">Concept-aware matches</h3><p className="mt-1 text-sm text-[#67756F]">Ranked for this design—not simply the nearest directory listings.</p></div><span className="rounded-full bg-[#E6F4EA] px-3 py-2 text-[10px] font-bold uppercase tracking-widest text-[#1B7340]">AI suggested</span></div>
          <div className="mt-5 space-y-3">{SAMPLE_VENDORS.map((vendor, index) => <article key={vendor.name} className={`rounded-2xl border bg-white p-4 ${index === 0 ? "border-[#7AB99B] ring-2 ring-[#E6F4EA]" : "border-[#E5E7E4]"}`}><div className="flex gap-3"><div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#F0F5F0] font-serif text-lg font-bold text-[#2D8B5F]">{vendor.name.charAt(0)}</div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold text-[#232323]">{vendor.name}</h4><span className="rounded-full bg-[#FCEEE9] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-[#B95031]">{vendor.badge}</span></div><p className="mt-1 flex items-center gap-1 text-xs text-[#65736E]"><MapPin size={12} /> {vendor.specialty} · {vendor.distance}</p><p className="mt-2 flex items-center gap-1 text-xs font-semibold"><Star size={13} className="fill-amber-400 text-amber-400" /> {vendor.rating} <span className="font-normal text-[#89928E]">· {vendor.jobs}</span></p><p className="mt-2 rounded-lg bg-[#F6F8F5] px-2.5 py-2 text-[10px] leading-4 text-[#52625C]"><BrainCircuit className="mr-1 inline text-[#2D8B5F]" size={11} /><strong>Why this match:</strong> {vendor.matchReason}</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-[#65736E]"><span className="flex items-center gap-1"><Clock3 size={11} /> {vendor.response}</span><span className="flex items-center gap-1"><Check size={11} className="text-[#2D8B5F]" /> {vendor.availability}</span></div></div></div></article>)}</div>
          <div className="mt-5 rounded-xl bg-[#F0F5F0] p-4 text-xs leading-5 text-[#566760]"><strong className="text-[#1A1A1A]">How matching works:</strong> Mercurius sends your visual brief to relevant insured professionals. Interested pros respond with next steps or quote questions—without forcing you to chase leads.</div>
        </div>
        <form onSubmit={requestQuotes} className="p-5 sm:p-7"><h3 className="font-serif text-2xl font-bold">Get quotes now</h3><p className="mt-1 text-sm leading-6 text-[#67756F]">Tell matched pros how to follow up. Fields are used only for this simulated request.</p><div className="mt-5 grid gap-4"><label className="text-xs font-bold text-[#3E4C47]">Service needed<select name="service" required className="mt-1.5 h-11 w-full rounded-xl border border-[#CCD5D0] bg-white px-3 text-sm font-normal outline-none focus:border-[#2D8B5F]"><option value="">Choose a service</option><option>Interior remodeling</option><option>Pool renovation</option><option>Landscape design</option><option>Outdoor living</option><option>Storm-resilient upgrades</option><option>Not sure yet</option></select></label><div className="grid grid-cols-2 gap-3"><label className="text-xs font-bold text-[#3E4C47]">ZIP code<input name="zip" required inputMode="numeric" pattern="[0-9]{5}" maxLength={5} placeholder="33914" className="mt-1.5 h-11 w-full rounded-xl border border-[#CCD5D0] bg-white px-3 text-sm font-normal outline-none focus:border-[#2D8B5F]" /></label><label className="text-xs font-bold text-[#3E4C47]">Timeline<select name="timeline" required className="mt-1.5 h-11 w-full rounded-xl border border-[#CCD5D0] bg-white px-3 text-sm font-normal outline-none focus:border-[#2D8B5F]"><option>ASAP</option><option>1–3 months</option><option>3–6 months</option><option>Just exploring</option></select></label></div><label className="text-xs font-bold text-[#3E4C47]">Name<input name="name" required autoComplete="name" className="mt-1.5 h-11 w-full rounded-xl border border-[#CCD5D0] bg-white px-3 text-sm font-normal outline-none focus:border-[#2D8B5F]" /></label><label className="text-xs font-bold text-[#3E4C47]">Email<input name="email" required type="email" autoComplete="email" placeholder="you@example.com" className="mt-1.5 h-11 w-full rounded-xl border border-[#CCD5D0] bg-white px-3 text-sm font-normal outline-none focus:border-[#2D8B5F]" /></label></div><button type="submit" className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#D4603C] text-sm font-bold text-white shadow-[0_4px_16px_rgba(212,96,60,.2)] hover:bg-[#B94F2E]">Request Quotes from 3 Pros <ArrowRight size={16} /></button><div className="mt-3 flex items-start gap-2 rounded-xl bg-[#FFF7F1] p-3 text-[10px] leading-4 text-[#87513E]"><Crown size={14} className="shrink-0 text-[#D4603C]" /><span><strong>Spark Pro:</strong> priority placement with best-fit vendors and faster quote routing.</span></div><p className="mt-3 text-center text-[10px] leading-4 text-[#87918D]">Demo only. Contact details are not stored or transmitted; request metadata remains in this browser.</p></form>
      </div>}
    </section>
  </div>;
}

function Header({ authenticationEnabled, stage, onBack }: { authenticationEnabled: boolean; stage: Stage; onBack: () => void }) {
  return <header className="sticky top-0 z-40 border-b border-[#EBEBEB] bg-[#FAFAF7]/92 backdrop-blur-xl"><div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 lg:px-10"><button onClick={() => stage !== "upload" && onBack()} className="flex items-center gap-3 text-left"><BrandMark /><span><span className="block font-serif text-xl font-bold leading-5 tracking-tight text-[#1A1A1A]">Reimagine<span className="text-[#D4603C]">™</span></span><span className="text-[9px] font-bold uppercase tracking-[.24em] text-[#2D8B5F]">By Mercurius</span></span></button><div className="flex items-center gap-4"><Link href="/projects" className="hidden items-center gap-2 text-xs font-bold text-[#1F6B47] sm:flex"><FolderOpen size={15} /> My Projects</Link><AccountControls enabled={authenticationEnabled} /><nav aria-label="Progress" className="flex items-center gap-2">{(["upload", "design", "gallery"] as Stage[]).map((item, index) => <div key={item} className="flex items-center gap-2"><span className={`flex size-7 items-center justify-center rounded-full text-[10px] font-bold ${item === stage ? "bg-[#2D8B5F] text-white" : index < (["upload", "design", "gallery"] as Stage[]).indexOf(stage) ? "bg-[#E6F4EA] text-[#1B7340]" : "bg-[#f0f0ed] text-[#87928e]"}`}>{index < (["upload", "design", "gallery"] as Stage[]).indexOf(stage) ? <Check size={13} /> : index + 1}</span><span className={`hidden text-[10px] font-bold uppercase tracking-widest lg:block ${item === stage ? "text-[#1A1A1A]" : "text-[#89948f]"}`}>{item}</span>{index < 2 && <span className="h-px w-4 bg-[#d8d8d4] sm:w-8" />}</div>)}</nav></div></div></header>;
}

function inferPropertyType(messages: ChatMessage[]): PropertyType {
  const text = messages.filter((message) => message.role === "user").map((message) => message.content).join(" ").toLowerCase();
  if (/pool/.test(text)) return "pool";
  if (/backyard|landscap|garden|lanai/.test(text)) return "backyard";
  if (/exterior|facade|roof|driveway/.test(text)) return "exterior";
  if (/room|kitchen|bath|bed|living|interior/.test(text)) return "room";
  return "other";
}

function BrandMark() {
  return <span aria-hidden="true" className="brand-mark"><span>M</span><i /></span>;
}

function TrustItem({ icon, label }: { icon: React.ReactNode; label: string }) {
  return <div className="flex flex-col gap-2 border-l border-[#ccd6d0] pl-3"><span className="text-[#D4603C]">{icon}</span><span className="leading-tight">{label}</span></div>;
}
