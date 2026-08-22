import sharp from "sharp";
import { falGenerateImage } from "./fal.js";

/** Generates an original mascot/logo illustration and keys out its near-white background to alpha. */
export async function generateMascotPng(customPrompt?: string): Promise<Buffer> {
  const subject = customPrompt?.trim() ||
    "A distinctive minimal AI brand mascot logo, friendly futuristic robot symbol, premium editorial technology identity";
  const images = await falGenerateImage(
    `${subject}. Original artwork for an AI news brand. Flat modern vector logo illustration, bold clean silhouette, refined blue and white palette, centered and isolated on a plain solid white background. No words, no letters, no watermark, no border, no mockup, no scenery.`,
    { imageSize: "square_hd", numImages: 1 }
  );

  const res = await fetch(images[0].url);
  const buf = Buffer.from(await res.arrayBuffer());

  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;

  for (let i = 0; i < width * height; i++) {
    const idx = i * channels;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    if (r > 240 && g > 240 && b > 240) {
      data[idx + 3] = 0;
    }
  }

  // Generated logo marks often occupy only a small part of the square canvas.
  // Trim transparent margins so the editor's sticker box represents the visible
  // artwork rather than the original 1024px generation canvas.
  return sharp(data, { raw: { width, height, channels } }).png().trim().toBuffer();
}
