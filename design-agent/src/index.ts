import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { tavilySearch } from "./lib/tavily.js";
import { downloadImage, falGenerateImage } from "./lib/fal.js";
import { splitIntoLayers } from "./lib/layers.js";
import { FORMATS, type DesignFormat } from "./lib/formats.js";
import { createEditablePoster, defaultPosterTextLayers, type EditablePoster } from "./lib/editablePoster.js";

function defaultHeadline(brief: string): string {
  const words = brief.split(/\s+/).slice(0, 6).join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  let brief = "";
  let numImages = 1;
  let layers = true;
  let format: DesignFormat = "app";
  let headline: string | undefined;
  let subtitle: string | undefined;
  let cta: string | undefined;
  let eventDetails: string | undefined;
  const logoPaths: string[] = [];
  let stickerPrompt: string | undefined;
  let stickerCount = 0;
  let posterWidth: number | undefined;
  let posterHeight: number | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--brief") {
      brief = args[++i] ?? "";
    } else if (args[i] === "--n") {
      numImages = Number(args[++i] ?? "1");
    } else if (args[i] === "--no-layers") {
      layers = false;
    } else if (args[i] === "--format") {
      const value = args[++i] ?? "app";
      if (value !== "app" && value !== "poster" && value !== "wechat") {
        throw new Error(`Unknown --format "${value}". Use one of: app, poster, wechat`);
      }
      format = value;
    } else if (args[i] === "--headline") {
      headline = args[++i];
    } else if (args[i] === "--subtitle") {
      subtitle = args[++i];
    } else if (args[i] === "--cta") {
      cta = args[++i];
    } else if (args[i] === "--event-details") {
      eventDetails = args[++i];
    } else if (args[i] === "--sponsor-logo") {
      logoPaths.push(args[++i]);
    } else if (args[i] === "--sticker-prompt") {
      stickerPrompt = args[++i];
    } else if (args[i] === "--sticker-count") {
      stickerCount = Math.min(4, Math.max(0, Number(args[++i] ?? "0") || 0));
    } else if (args[i] === "--poster-width") {
      posterWidth = Math.min(2048, Math.max(512, Number(args[++i] ?? "0") || 0));
    } else if (args[i] === "--poster-height") {
      posterHeight = Math.min(2048, Math.max(512, Number(args[++i] ?? "0") || 0));
    } else if (!args[i].startsWith("--")) {
      brief = brief ? `${brief} ${args[i]}` : args[i];
    }
  }

  return {
    brief,
    numImages,
    layers,
    format,
    headline: headline ?? defaultHeadline(brief),
    subtitle,
    cta: cta ?? (format === "app" ? "Get Started" : undefined),
    eventDetails,
    logoPaths,
    stickerPrompt,
    stickerCount,
    posterWidth,
    posterHeight,
  };
}

async function main() {
  const { brief, numImages, layers, format, headline, subtitle, cta, eventDetails, logoPaths, stickerPrompt, stickerCount, posterWidth, posterHeight } = parseArgs(process.argv);

  if (!brief) {
    console.error(
      'Usage: npm start -- --brief "minimalist fintech app onboarding screen" [--format app|poster|wechat] [--headline "..."] [--subtitle "..."] [--cta "Get Started"] [--n 2] [--no-layers]'
    );
    process.exit(1);
  }

  const formatConfig = FORMATS[format];
  console.log(`Design brief: ${brief}`);
  console.log(`Format: ${formatConfig.label}`);
  console.log("Searching for current design trend references...");

  const query = `${brief} design trends 2026 visual style reference`;
  const search = await tavilySearch(query, { maxResults: 5 });

  const insights = search.answer ?? "";
  const references = search.results.map((r) => ({ title: r.title, url: r.url }));

  console.log(`Found ${references.length} references.`);
  if (insights) console.log(`Trend summary: ${insights}`);

  // Never send event copy to the image model for editable posters. Even when a
  // prompt says "no text", including the actual headline/details encourages the
  // diffusion model to paint them (usually as garbled, non-editable lettering).
  // All event copy is added later as real movable text layers.
  const prompt = format === "poster" && layers
    ? [
        "Create only a professional abstract event-poster background artwork for a modern technology and innovation event.",
        "Use illustration, shapes, gradients, lighting, texture and generous intentional empty areas for later layout.",
        "The image must be completely free of typography: absolutely no text, no words, no letters, no numbers, no quotation marks, no logos, no labels, no signage, no captions, no handwriting, no pseudo-text and no glyph-like marks anywhere.",
        "Do not imitate a finished printed poster. Produce background artwork only; all copy and logos will be added separately as editable layers.",
        formatConfig.noTextPrompt,
        "high quality, professional, detailed, polished.",
      ].join(" ")
    : [
        `${brief}.`,
        insights && `Design trend context to draw on: ${insights}`,
        layers ? formatConfig.noTextPrompt : formatConfig.withTextPrompt,
        "high quality, professional, detailed, polished.",
      ].filter(Boolean).join(" ");

  console.log("Generating image(s) with fal...");
  const requestedImages = format === "poster" ? 1 : numImages;
  const imageSize = format === "poster" && posterWidth && posterHeight
    ? { width: posterWidth, height: posterHeight }
    : formatConfig.imageSize;
  const images = await falGenerateImage(prompt, { numImages: requestedImages, imageSize });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.join(process.cwd(), "output", timestamp);
  await mkdir(outDir, { recursive: true });

  const decorativePaths: string[] = [];
  if (format === "poster" && layers && stickerPrompt && stickerCount > 0) {
    console.log(`Generating ${stickerCount} editable decorative sticker(s) with fal...`);
    const stickerImages = await falGenerateImage(
      `${stickerPrompt}. A single isolated decorative sticker for a professional event poster, bold clean silhouette, polished vector illustration, centered on a plain pure white background, no words, no letters, no numbers, no watermark, no border, no mockup, no scenery.`,
      { numImages: stickerCount, imageSize: "square_hd" }
    );
    for (let i = 0; i < stickerImages.length; i++) {
      const response = await fetch(stickerImages[i].url);
      if (!response.ok) throw new Error(`Failed to download AI sticker ${i + 1}`);
      const source = Buffer.from(await response.arrayBuffer());
      const { data, info } = await (await import("sharp")).default(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let p = 0; p < info.width * info.height; p++) {
        const offset = p * info.channels;
        if (data[offset] > 240 && data[offset + 1] > 240 && data[offset + 2] > 240) data[offset + 3] = 0;
      }
      const stickerPath = path.join(outDir, `ai-sticker-${i + 1}.png`);
      await (await import("sharp")).default(data, { raw: info }).png().trim().toFile(stickerPath);
      decorativePaths.push(stickerPath);
    }
  }

  const savedPaths: string[] = [];
  const psdPaths: string[] = [];
  const editors: EditablePoster[] = [];

  for (let i = 0; i < images.length; i++) {
    const dest = path.join(outDir, `image-${i + 1}.png`);
    await downloadImage(images[i].url, dest);
    savedPaths.push(dest);

    if (!layers) continue;

    try {
      console.log(`Splitting image ${i + 1} into editable layers (segmenting objects)...`);
      const psdPath = path.join(outDir, `image-${i + 1}.psd`);
      if (format === "poster") {
        const imageMeta = await (await import("sharp")).default(dest).metadata();
        const textLayers = defaultPosterTextLayers(
          { headline, subtitle, details: eventDetails || brief, cta }, imageMeta.width!, imageMeta.height!
        );
        const editor = await createEditablePoster({ generatedPath: dest, psdPath, textLayers, logoPaths, decorativePaths });
        editors.push(editor);
        psdPaths.push(psdPath);
        console.log(`  created editable poster with ${textLayers.length} text layer(s) and ${logoPaths.length} sponsor logo(s)`);
        continue;
      }
      const { objectCount } = await splitIntoLayers(images[i].url, psdPath, { headline, subtitle, cta }, {
        headline: formatConfig.headline,
        subtitle: formatConfig.subtitle,
        ctaUseButtonDetection: formatConfig.ctaUseButtonDetection,
        ctaFallback: formatConfig.ctaFallback,
        textScrim: formatConfig.textScrim,
      });
      const textLayerNames = ["Headline", subtitle && "Subtitle", cta && "CTA"].filter(Boolean).join(", ");
      console.log(`  found ${objectCount} object layer(s) + text layers (${textLayerNames})`);
      psdPaths.push(psdPath);
    } catch (err) {
      console.warn(`  Layer split failed for image ${i + 1}, keeping flat PNG only:`, err);
    }
  }

  await writeFile(
    path.join(outDir, "metadata.json"),
    JSON.stringify({ brief, format, prompt, references, insights, images: savedPaths, psds: psdPaths, editors, canvasSize: imageSize }, null, 2)
  );

  console.log(`\nDone. Saved ${savedPaths.length} image(s) to: ${outDir}`);
  savedPaths.forEach((p) => console.log(`  - ${p}`));
  if (psdPaths.length) {
    console.log(`\nLayered PSDs (open in Photopea.com or Photoshop to edit):`);
    psdPaths.forEach((p) => console.log(`  - ${p}`));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
