import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { composeDigestImage } from "./lib/compose.js";
import { renderTextLayersSvg } from "./lib/digestLayout.js";
import { buildFlatPsd } from "./lib/layers.js";
import { generateMascotPng } from "./lib/mascot.js";

async function main() {
  const runId = process.argv[2];
  const prompt = process.argv[3]?.trim();
  if (!runId || !/^[A-Za-z0-9._-]+$/.test(runId)) {
    throw new Error("A valid runId is required.");
  }

  const outDir = path.join(process.cwd(), "output", runId);
  const metadataPath = path.join(outDir, "metadata.json");
  const metadata = JSON.parse(await readFile(metadataPath, "utf-8"));
  const slide = metadata.slides?.find((s: any) =>
    (s.stickers ?? []).some((sticker: any) => sticker.name === "Mascot")
  );
  if (!slide) throw new Error("This digest has no editable cover mascot/logo.");

  const sticker = slide.stickers.find((s: any) => s.name === "Mascot");
  console.log("Generating a new AI logo/mascot with fal...");
  const mascotPng = await generateMascotPng(prompt);
  await sharp(mascotPng).png().toFile(sticker.path);

  const textSvg = renderTextLayersSvg(slide.width, slide.height, slide.textLayers);
  await composeDigestImage({
    backgroundPath: slide.backgroundPath,
    stickers: slide.stickers,
    textSvg,
    destPath: slide.imagePath,
  });

  if (slide.psdPath) {
    await buildFlatPsd({
      backgroundPng: await readFile(slide.backgroundPath),
      width: slide.width,
      height: slide.height,
      texts: slide.textLayers,
      stickers: slide.stickers,
      destPath: slide.psdPath,
    });
  }

  metadata.logoPrompt = prompt || "minimal AI brand mascot logo";
  await writeFile(metadataPath, JSON.stringify(metadata, null, 2));
  console.log("MASCOT_RESULT:" + JSON.stringify({ runId, metadata }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
