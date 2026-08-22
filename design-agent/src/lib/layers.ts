import { writePsdBuffer, type Layer, type Psd } from "ag-psd";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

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

function buildTextLayer(opts: {
  name: string;
  text: string;
  left: number;
  top: number;
  fontSize: number;
  bold?: boolean;
  color?: { r: number; g: number; b: number };
}): Layer {
  return {
    name: opts.name,
    text: {
      text: opts.text,
      transform: [1, 0, 0, 1, opts.left, opts.top],
      style: {
        font: { name: opts.bold ? "Arial-BoldMT" : "ArialMT" },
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

interface FractionalPos {
  left: number;
  top: number;
  fontSize: number;
  color?: { r: number; g: number; b: number };
}

interface TextScrimConfig {
  left: number;
  top: number;
  width: number;
  height: number;
  color: { r: number; g: number; b: number; a: number };
}

export interface TextLayoutConfig {
  headline: FractionalPos;
  subtitle: FractionalPos;
  ctaUseButtonDetection: boolean;
  ctaFallback: FractionalPos;
  textScrim?: TextScrimConfig;
}

const DEFAULT_LAYOUT: TextLayoutConfig = {
  headline: { left: 0.1, top: 0.4, fontSize: 0.06 },
  subtitle: { left: 0.1, top: 0.48, fontSize: 0.026 },
  ctaUseButtonDetection: true,
  ctaFallback: { left: 0.3, top: 0.87, fontSize: 0.032 },
};

async function buildScrimLayer(scrim: TextScrimConfig, canvasWidth: number, canvasHeight: number): Promise<Layer> {
  const w = Math.round(scrim.width * canvasWidth);
  const h = Math.round(scrim.height * canvasHeight);
  const { data } = await sharp({
    create: { width: w, height: h, channels: 4, background: { r: scrim.color.r, g: scrim.color.g, b: scrim.color.b, alpha: scrim.color.a / 255 } },
  })
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    name: "Text Backdrop",
    left: Math.round(scrim.left * canvasWidth),
    top: Math.round(scrim.top * canvasHeight),
    imageData: { data, width: w, height: h },
  };
}

export async function buildMultiLayerPsd(opts: {
  originalUrl: string;
  backgroundUrl: string;
  objects: CutoutLayer[];
  texts?: { headline?: string; subtitle?: string; cta?: string };
  layout?: TextLayoutConfig;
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
  const layout = opts.layout ?? DEFAULT_LAYOUT;

  const maxTextWidth = width * 0.8;

  if (texts.headline) {
    const fit = fitText(texts.headline, maxTextWidth, Math.round(height * layout.headline.fontSize), 3);
    textLayers.push(
      buildTextLayer({
        name: "Headline",
        text: fit.text,
        left: width * layout.headline.left,
        top: height * layout.headline.top,
        fontSize: fit.fontSize,
        bold: true,
        color: layout.headline.color,
      })
    );
  }

  if (texts.subtitle) {
    const fit = fitText(texts.subtitle, maxTextWidth, Math.round(height * layout.subtitle.fontSize), 3);
    textLayers.push(
      buildTextLayer({
        name: "Subtitle",
        text: fit.text,
        left: width * layout.subtitle.left,
        top: height * layout.subtitle.top,
        fontSize: fit.fontSize,
        color: layout.subtitle.color ?? { r: 90, g: 90, b: 90 },
      })
    );
  }

  if (texts.cta) {
    const button = layout.ctaUseButtonDetection ? findButtonObject(opts.objects, width, height) : null;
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
      const fit = fitText(texts.cta, maxTextWidth, Math.round(height * layout.ctaFallback.fontSize), 1);
      textLayers.push(
        buildTextLayer({
          name: "CTA Label",
          text: fit.text,
          left: width * layout.ctaFallback.left,
          top: height * layout.ctaFallback.top,
          fontSize: fit.fontSize,
          bold: true,
          color: layout.ctaFallback.color,
        })
      );
    }
  }

  const scrimLayer = layout.textScrim ? [await buildScrimLayer(layout.textScrim, width, height)] : [];

  const psd: Psd = {
    width,
    height,
    children: [backgroundLayer, ...objectLayers, ...scrimLayer, ...textLayers],
    imageData: { data: composite.data, width, height },
  };

  await mkdir(path.dirname(opts.destPath), { recursive: true });
  const buffer = writePsdBuffer(psd);
  await writeFile(opts.destPath, buffer);
}

export async function splitIntoLayers(
  originalUrl: string,
  destPath: string,
  texts?: { headline?: string; subtitle?: string; cta?: string },
  layout?: TextLayoutConfig
): Promise<{ objectCount: number }> {
  const original = await fetchRaw(originalUrl);
  const { width, height } = original;

  const candidates = await autoSegmentObjects(originalUrl, width, height);

  if (candidates.length === 0) {
    await buildMultiLayerPsd({ originalUrl, backgroundUrl: originalUrl, objects: [], texts, layout, destPath });
    return { objectCount: 0 };
  }

  const objects = candidates.map((c, i) => cutoutFromMask(original, c.gray, `Object ${i + 1}`));
  const backgroundUrl = await buildCleanBackground(
    originalUrl,
    candidates.map((c) => c.maskUrl)
  );

  await buildMultiLayerPsd({ originalUrl, backgroundUrl, objects, texts, layout, destPath });
  return { objectCount: objects.length };
}
