import "server-only";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import sharp from "sharp";
import { blobAssetRepository } from "@/lib/asset-repository";
import { vercelBlobStorage } from "@/lib/storage/vercel-blob";
import type { Project } from "@/types/projects";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 52;

export function createProjectJsonExport(project: Project) {
  return {
    schemaVersion: 1,
    product: "Reimagine by Mercurius",
    project: {
      title: project.title,
      propertyType: project.propertyType,
      status: project.status,
      brief: project.brief,
      conceptCount: project.assets.filter((asset) => asset.role === "concept").length,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    },
    notice: "AI visualization for planning. Confirm scope, materials, pricing, permits, and site conditions with a qualified professional.",
  };
}

export async function createProjectPdf(project: Project) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${project.title} — Reimagine Project Brief`);
  pdf.setAuthor("Mercurius");
  pdf.setCreator("Reimagine by Mercurius");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);

  page.drawRectangle({ x: 0, y: PAGE_HEIGHT - 112, width: PAGE_WIDTH, height: 112, color: rgb(0.08, 0.19, 0.16) });
  page.drawText("REIMAGINE™", { x: MARGIN, y: PAGE_HEIGHT - 56, size: 19, font: bold, color: rgb(1, 1, 1) });
  page.drawText("BY MERCURIUS · SWFL PROJECT BRIEF", { x: MARGIN, y: PAGE_HEIGHT - 79, size: 8, font: bold, color: rgb(0.62, 0.82, 0.7) });

  let y = PAGE_HEIGHT - 158;
  y = drawWrappedText(page, project.title, MARGIN, y, PAGE_WIDTH - MARGIN * 2, 26, 30, serif, rgb(0.1, 0.1, 0.1)) - 8;
  page.drawText(`${titleCase(project.propertyType)} · ${titleCase(project.status)}`, { x: MARGIN, y, size: 9, font: bold, color: rgb(0.18, 0.55, 0.37) });
  y -= 24;

  const concept = await readSelectedConcept(project);
  if (concept) {
    const image = await pdf.embedJpg(concept);
    const maxWidth = PAGE_WIDTH - MARGIN * 2;
    const maxHeight = 290;
    const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    page.drawImage(image, { x: MARGIN + (maxWidth - width) / 2, y: y - height, width, height });
    y -= height + 28;
  }

  page.drawText("PROJECT DIRECTION", { x: MARGIN, y, size: 9, font: bold, color: rgb(0.18, 0.55, 0.37) });
  y -= 22;
  const details = exportDetailLines(project);
  for (const detail of details) {
    y = drawWrappedText(page, detail, MARGIN, y, PAGE_WIDTH - MARGIN * 2, 10, 15, regular, rgb(0.28, 0.33, 0.31)) - 7;
  }

  page.drawLine({ start: { x: MARGIN, y: 61 }, end: { x: PAGE_WIDTH - MARGIN, y: 61 }, thickness: 0.7, color: rgb(0.84, 0.87, 0.85) });
  page.drawText("AI visualization for planning. Confirm scope, pricing, permits, and site conditions with a qualified professional.", { x: MARGIN, y: 42, size: 7.2, font: regular, color: rgb(0.42, 0.47, 0.45) });
  return pdf.save();
}

async function readSelectedConcept(project: Project) {
  const reference = project.assets.find((asset) => asset.assetId === project.selectedConceptAssetId && asset.role === "concept")
    || project.assets.find((asset) => asset.role === "concept");
  if (!reference) return null;
  const sessionId = project.owner.kind === "anonymous" ? project.owner.sessionId : project.owner.createdBySessionId;
  const asset = await blobAssetRepository.get(sessionId, reference.assetId).catch(() => null);
  if (!asset || asset.status !== "ready" || !asset.contentType.startsWith("image/")) return null;
  try {
    const bytes = await vercelBlobStorage.read(asset.pathname, { maxBytes: 20 * 1024 * 1024 });
    return await sharp(bytes).rotate().resize({ width: 1400, height: 1000, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 84 }).toBuffer();
  } catch {
    return null;
  }
}

function exportDetailLines(project: Project) {
  const lines = [
    project.brief.styles?.length ? `Style: ${project.brief.styles.join(", ")}` : "Style: To be refined with your local professional",
    project.brief.budgetRange ? `Budget direction: ${project.brief.budgetRange}` : "Budget direction: Not specified",
    `Hurricane preparedness: ${project.brief.hurricanePreparedness ? "Priority" : "Not specified"}`,
  ];
  if (project.brief.requestedFeatures?.length) lines.push(`Requested features: ${project.brief.requestedFeatures.join(" · ")}`);
  return lines;
}

function drawWrappedText(page: ReturnType<PDFDocument["addPage"]>, text: string, x: number, y: number, maxWidth: number, size: number, lineHeight: number, font: Awaited<ReturnType<PDFDocument["embedFont"]>>, color: ReturnType<typeof rgb>) {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !line) line = candidate;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  lines.slice(0, 8).forEach((value, index) => page.drawText(value, { x, y: y - index * lineHeight, size, font, color }));
  return y - lines.slice(0, 8).length * lineHeight;
}

function titleCase(value: string) {
  return value.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function projectExportFilename(title: string, extension: "pdf" | "json") {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "reimagine-project";
  return `${slug}.${extension}`;
}
