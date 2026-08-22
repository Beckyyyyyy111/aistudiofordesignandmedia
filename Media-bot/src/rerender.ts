import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { composeDigestImage } from "./lib/compose.js";
import { renderTextLayersSvg, type DigestTextLayer } from "./lib/digestLayout.js";
import { buildFlatPsd } from "./lib/layers.js";

interface Position {
  left: number;
  top: number;
  fontSize?: number;
}

interface SlideEdit {
  slideIndex: number;
  edits: Record<string, string>;
  positions?: Record<string, Position>;
  stickerPositions?: Record<string, Position>;
  fonts?: Record<string, string>;
  newLayers?: DigestTextLayer[];
  deletedLayers?: string[];
}

interface RerenderInput {
  runId: string;
  slides: SlideEdit[];
}

function applyReverseMapping(
  layerName: string,
  newText: string,
  items: { headline: string; summary: string; source: string }[],
  insights: string[]
) {
  const itemMatch = layerName.match(/^Item (\d+) (Headline|Summary|Source)$/);
  if (itemMatch) {
    const idx = Number(itemMatch[1]) - 1;
    const field = itemMatch[2];
    if (items[idx]) {
      if (field === "Headline") items[idx].headline = newText.replace(/\r/g, " ");
      else if (field === "Summary") items[idx].summary = newText.replace(/\r/g, " ");
      else if (field === "Source") items[idx].source = newText.replace(/^Source:\s*/i, "").replace(/\r/g, " ");
    }
    return;
  }

  const insightMatch = layerName.match(/^Insight ([A-H])$/);
  if (insightMatch) {
    const idx = "ABCDEFGH".indexOf(insightMatch[1]);
    if (idx >= 0 && idx < insights.length) insights[idx] = newText.replace(/\r/g, " ");
  }
}

async function rerenderSlide(slideMeta: any, edit: SlideEdit, items: any[], insights: string[]) {
  let textLayers: DigestTextLayer[] = slideMeta.textLayers;
  const stickers: { name: string; path: string; left: number; top: number; width: number; height: number }[] =
    slideMeta.stickers ?? [];

  const deleted = new Set(edit.deletedLayers ?? []);
  textLayers = textLayers.filter((l) => !deleted.has(l.name));

  for (const layer of textLayers) {
    const edited = edit.edits[layer.name];
    if (edited !== undefined) {
      layer.text = edited;
      applyReverseMapping(layer.name, edited, items, insights);
    }
    const pos = edit.positions?.[layer.name];
    if (pos) {
      layer.left = pos.left;
      layer.top = pos.top;
      if (pos.fontSize) layer.fontSize = pos.fontSize;
    }
    const font = edit.fonts?.[layer.name];
    if (font) layer.fontFamily = font;
  }

  for (const newLayer of edit.newLayers ?? []) {
    textLayers.push(newLayer);
  }

  for (const sticker of stickers) {
    const pos = edit.stickerPositions?.[sticker.name];
    if (pos) {
      sticker.left = pos.left;
      sticker.top = pos.top;
    }
  }

  const textSvg = renderTextLayersSvg(slideMeta.width, slideMeta.height, textLayers);
  await composeDigestImage({
    backgroundPath: slideMeta.backgroundPath,
    stickers,
    textSvg,
    destPath: slideMeta.imagePath,
  });

  if (slideMeta.psdPath) {
    const backgroundPng = await readFile(slideMeta.backgroundPath);
    await buildFlatPsd({
      backgroundPng,
      width: slideMeta.width,
      height: slideMeta.height,
      texts: textLayers,
      stickers,
      destPath: slideMeta.psdPath,
    });
  }

  slideMeta.textLayers = textLayers;
  slideMeta.stickers = stickers;
}

async function main() {
  const raw = process.argv[2];
  if (!raw) {
    console.error("Usage: rerender.ts '<json input>'");
    process.exit(1);
  }

  const input = JSON.parse(raw) as RerenderInput;
  const outDir = path.join(process.cwd(), "output", input.runId);

  const metadata = JSON.parse(await readFile(path.join(outDir, "metadata.json"), "utf-8"));

  if (!metadata.slides?.length) {
    console.error("This run predates the editable-layers format and cannot be re-rendered.");
    process.exit(1);
  }

  const items = metadata.items ?? [];
  const insights: string[] = metadata.insights ?? [];

  for (const edit of input.slides) {
    const slideMeta = metadata.slides[edit.slideIndex];
    if (!slideMeta) continue;
    await rerenderSlide(slideMeta, edit, items, insights);
  }

  metadata.items = items;
  metadata.insights = insights;
  metadata.imagePath = metadata.slides[0]?.imagePath;

  await writeFile(path.join(outDir, "metadata.json"), JSON.stringify(metadata, null, 2));

  console.log("RERENDER_RESULT:" + JSON.stringify({ runId: input.runId, metadata }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
