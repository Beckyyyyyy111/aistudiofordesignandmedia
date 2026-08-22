import { writePsdBuffer, type Layer, type Psd } from "ag-psd";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { fontPsdName } from "./fonts.js";

async function falPost<T>(model: string, body: unknown): Promise<T> {
  const apiKey = process.env.FAL_KEY;
  if (!apiKey) throw new Error("FAL_KEY is not set");

  const res = await fetch(`https://fal.run/${model}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`fal ${model} failed (${res.status}): ${await res.text()}`);
  }

  return (await res.json()) as T;
}

interface FalImageAsset {
  url: string;
  width?: number;
  height?: number;
}

export async function inpaintBackground(imageUrl: string, maskUrl: string): Promise<string> {
  const data = await falPost<{ images: FalImageAsset[] }>("fal-ai/flux-lora/inpainting", {
    image_url: imageUrl,
    mask_url: maskUrl,
    prompt:
      "plain empty background, smooth continuous surface matching the surrounding colors and lighting, no people, no objects, no screens, no devices, no UI elements, no text, no icons, nothing in the removed area",
  });
  return data.images[0].url;
}

async function fetchRaw(
  url: string,
  targetWidth?: number,
  targetHeight?: number
): Promise<{ data: Uint8Array; width: number; height: number }> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch image (${res.status}): ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());

  let pipeline = sharp(buf);
  if (targetWidth && targetHeight) pipeline = pipeline.resize(targetWidth, targetHeight, { fit: "fill" });

  const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function fetchGray(url: string, targetWidth: number, targetHeight: number): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch mask (${res.status}): ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());

  const { data } = await sharp(buf)
    .resize(targetWidth, targetHeight, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data;
}

interface CandidateMask {
  maskUrl: string;
  gray: Uint8Array;
  areaFraction: number;
}

export async function autoSegmentObjects(
  imageUrl: string,
  canvasWidth: number,
  canvasHeight: number,
  opts: { maxObjects?: number; minAreaFraction?: number; maxAreaFraction?: number } = {}
): Promise<CandidateMask[]> {
  const data = await falPost<{ individual_masks: FalImageAsset[] }>("fal-ai/sam2/auto-segment", {
    image_url: imageUrl,
    points_per_side: 32,
    pred_iou_thresh: 0.86,
    stability_score_thresh: 0.9,
    min_mask_region_area: 200,
  });

  const totalPixels = canvasWidth * canvasHeight;
  const minFrac = opts.minAreaFraction ?? 0.0015;
  const maxFrac = opts.maxAreaFraction ?? 0.4;
  const maxObjects = opts.maxObjects ?? 10;

  const scored = await Promise.all(
    data.individual_masks.map(async (m): Promise<CandidateMask | null> => {
      const gray = await fetchGray(m.url, canvasWidth, canvasHeight);
      let opaque = 0;
      for (let i = 0; i < gray.length; i++) if (gray[i] > 127) opaque++;
      const areaFraction = opaque / totalPixels;
      if (areaFraction < minFrac || areaFraction > maxFrac) return null;
      return { maskUrl: m.url, gray, areaFraction };
    })
  );

  const filtered = scored
    .filter((s): s is CandidateMask => s !== null)
    .sort((a, b) => b.areaFraction - a.areaFraction);

  // Greedily accept masks smallest-first, skipping ones that mostly overlap
  // a mask already accepted (SAM's proposals are hierarchical: a "content
  // block" mask and its individual text/icon sub-masks all get returned).
  const bySize = [...filtered].sort((a, b) => a.areaFraction - b.areaFraction);
  const accepted: CandidateMask[] = [];

  for (const candidate of bySize) {
    const candidatePixelCount = candidate.areaFraction * totalPixels;
    const overlapsExisting = accepted.some((acc) => {
      let intersection = 0;
      for (let i = 0; i < candidate.gray.length; i++) {
        if (candidate.gray[i] > 127 && acc.gray[i] > 127) intersection++;
      }
      return intersection / candidatePixelCount > 0.6;
    });
    if (!overlapsExisting) accepted.push(candidate);
  }

  return accepted.sort((a, b) => b.areaFraction - a.areaFraction).slice(0, maxObjects);
}

interface CutoutLayer {
  name: string;
  data: Uint8Array;
  width: number;
  height: number;
  top: number;
  left: number;
}

export function cutoutFromMask(
  original: { data: Uint8Array; width: number; height: number },
  gray: Uint8Array,
  name: string
): CutoutLayer {
  const { width, height, data: origRgba } = original;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      if (gray[rowOffset + x] > 127) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    minX = 0;
    minY = 0;
    maxX = width - 1;
    maxY = height - 1;
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const out = new Uint8Array(bw * bh * 4);

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const sx = minX + x;
      const sy = minY + y;
      const srcIdx = (sy * width + sx) * 4;
      const dstIdx = (y * bw + x) * 4;
      const alpha = gray[sy * width + sx];
      out[dstIdx] = origRgba[srcIdx];
      out[dstIdx + 1] = origRgba[srcIdx + 1];
      out[dstIdx + 2] = origRgba[srcIdx + 2];
      out[dstIdx + 3] = alpha;
    }
  }

  return { name, data: out, width: bw, height: bh, top: minY, left: minX };
}

export async function buildCleanBackground(originalUrl: string, maskUrls: string[]): Promise<string> {
  let currentUrl = originalUrl;
  for (const maskUrl of maskUrls) {
    currentUrl = await inpaintBackground(currentUrl, maskUrl);
  }
  return currentUrl;
}

function wrapText(text: string, maxWidth: number, fontSize: number): string {
  const avgCharWidth = fontSize * 0.55;
  const maxCharsPerLine = Math.max(4, Math.floor(maxWidth / avgCharWidth));
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxCharsPerLine && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.join("\r");
}

/** Wraps text to fit maxWidth, shrinking fontSize if it would still overflow maxLines. */
function fitText(
  text: string,
  maxWidth: number,
  baseFontSize: number,
  maxLines = 3
): { text: string; fontSize: number } {
  let fontSize = baseFontSize;
  for (let i = 0; i < 4; i++) {
    const wrapped = wrapText(text, maxWidth, fontSize);
    if (wrapped.split("\r").length <= maxLines) return { text: wrapped, fontSize };
    fontSize = Math.round(fontSize * 0.82);
  }
  return { text: wrapText(text, maxWidth, fontSize), fontSize };
}

export function buildTextLayer(opts: {
  name: string;
  text: string;
  left: number;
  top: number;
  fontSize: number;
  bold?: boolean;
  color?: { r: number; g: number; b: number };
  fontFamily?: string;
}): Layer {
  return {
    name: opts.name,
    text: {
      text: opts.text,
      transform: [1, 0, 0, 1, opts.left, opts.top],
      style: {
        font: { name: fontPsdName(opts.fontFamily, !!opts.bold) },
        fontSize: opts.fontSize,
        fillColor: opts.color ?? { r: 20, g: 20, b: 20 },
      },
    },
  };
}

/** Finds the widest, short (button-shaped) object sitting in the lower half of the canvas. */
function findButtonObject(objects: CutoutLayer[], canvasWidth: number, canvasHeight: number): CutoutLayer | null {
  const candidates = objects.filter((o) => {
    const aspect = o.width / o.height;
    const inLowerHalf = o.top > canvasHeight * 0.5;
    const wideEnough = o.width > canvasWidth * 0.25;
    return aspect > 2 && inLowerHalf && wideEnough;
  });
  if (candidates.length === 0) return null;
  return candidates.sort((a, b) => b.width - a.width)[0];
}

export async function buildMultiLayerPsd(opts: {
  originalUrl: string;
  backgroundUrl: string;
  objects: CutoutLayer[];
  texts?: { headline?: string; subtitle?: string; cta?: string };
  destPath: string;
}): Promise<void> {
  const originalMeta = await sharp(
    Buffer.from(await (await fetch(opts.originalUrl)).arrayBuffer())
  ).metadata();
  const width = originalMeta.width!;
  const height = originalMeta.height!;

  const [background, composite] = await Promise.all([
    fetchRaw(opts.backgroundUrl, width, height),
    fetchRaw(opts.originalUrl, width, height),
  ]);

  const backgroundLayer: Layer = {
    name: "Background",
    top: 0,
    left: 0,
    imageData: { data: background.data, width, height },
  };

  const objectLayers: Layer[] = opts.objects.map((o) => ({
    name: o.name,
    top: o.top,
    left: o.left,
    imageData: { data: o.data, width: o.width, height: o.height },
  }));

  const textLayers: Layer[] = [];
  const texts = opts.texts ?? {};

  const maxTextWidth = width * 0.8;

  if (texts.headline) {
    const fit = fitText(texts.headline, maxTextWidth, Math.round(height * 0.06), 3);
    textLayers.push(
      buildTextLayer({
        name: "Headline",
        text: fit.text,
        left: width * 0.1,
        top: height * 0.4,
        fontSize: fit.fontSize,
        bold: true,
      })
    );
  }

  if (texts.subtitle) {
    const fit = fitText(texts.subtitle, maxTextWidth, Math.round(height * 0.026), 3);
    textLayers.push(
      buildTextLayer({
        name: "Subtitle",
        text: fit.text,
        left: width * 0.1,
        top: height * 0.48,
        fontSize: fit.fontSize,
        color: { r: 90, g: 90, b: 90 },
      })
    );
  }

  if (texts.cta) {
    const button = findButtonObject(opts.objects, width, height);
    if (button) {
      const fit = fitText(texts.cta, button.width * 0.85, Math.round(button.height * 0.32), 1);
      const estimatedTextWidth = fit.text.length * fit.fontSize * 0.55;
      textLayers.push(
        buildTextLayer({
          name: "CTA Label",
          text: fit.text,
          left: button.left + Math.max(0, (button.width - estimatedTextWidth) / 2),
          top: button.top + button.height * 0.68,
          fontSize: fit.fontSize,
          bold: true,
          color: { r: 255, g: 255, b: 255 },
        })
      );
    } else {
      const fit = fitText(texts.cta, maxTextWidth, Math.round(height * 0.032), 1);
      textLayers.push(
        buildTextLayer({
          name: "CTA Label",
          text: fit.text,
          left: width * 0.3,
          top: height * 0.87,
          fontSize: fit.fontSize,
          bold: true,
        })
      );
    }
  }

  const psd: Psd = {
    width,
    height,
    children: [backgroundLayer, ...objectLayers, ...textLayers],
    imageData: { data: composite.data, width, height },
  };

  await mkdir(path.dirname(opts.destPath), { recursive: true });
  const buffer = writePsdBuffer(psd);
  await writeFile(opts.destPath, buffer);
}

export async function splitIntoLayers(
  originalUrl: string,
  destPath: string,
  texts?: { headline?: string; subtitle?: string; cta?: string }
): Promise<{ objectCount: number }> {
  const original = await fetchRaw(originalUrl);
  const { width, height } = original;

  const candidates = await autoSegmentObjects(originalUrl, width, height);

  if (candidates.length === 0) {
    await buildMultiLayerPsd({ originalUrl, backgroundUrl: originalUrl, objects: [], texts, destPath });
    return { objectCount: 0 };
  }

  const objects = candidates.map((c, i) => cutoutFromMask(original, c.gray, `Object ${i + 1}`));
  const backgroundUrl = await buildCleanBackground(
    originalUrl,
    candidates.map((c) => c.maskUrl)
  );

  await buildMultiLayerPsd({ originalUrl, backgroundUrl, objects, texts, destPath });
  return { objectCount: objects.length };
}

/** Writes a PSD from an already-rendered background image plus a flat list of precomputed text layers. */
export async function buildFlatPsd(opts: {
  backgroundPng: Buffer;
  width: number;
  height: number;
  texts: {
    name: string;
    text: string;
    left: number;
    top: number;
    fontSize: number;
    bold?: boolean;
    color?: { r: number; g: number; b: number };
    fontFamily?: string;
  }[];
  stickers?: { name: string; path: string; left: number; top: number; width: number; height: number }[];
  destPath: string;
}): Promise<void> {
  const { data } = await sharp(opts.backgroundPng)
    .resize(opts.width, opts.height, { fit: "fill" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const backgroundLayer: Layer = {
    name: "Background",
    top: 0,
    left: 0,
    imageData: { data, width: opts.width, height: opts.height },
  };

  const stickerLayers: Layer[] = [];
  for (const s of opts.stickers ?? []) {
    const stickerBuf = await readFile(s.path);
    const w = Math.round(s.width);
    const h = Math.round(s.height);
    const { data: stickerData } = await sharp(stickerBuf)
      .resize(w, h, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    stickerLayers.push({
      name: s.name,
      top: Math.round(s.top),
      left: Math.round(s.left),
      imageData: { data: stickerData, width: w, height: h },
    });
  }

  const textLayers: Layer[] = opts.texts.map((t) => buildTextLayer(t));

  const psd: Psd = {
    width: opts.width,
    height: opts.height,
    children: [backgroundLayer, ...stickerLayers, ...textLayers],
    imageData: { data, width: opts.width, height: opts.height },
  };

  await mkdir(path.dirname(opts.destPath), { recursive: true });
  const buffer = writePsdBuffer(psd);
  await writeFile(opts.destPath, buffer);
}
