import { readFile } from "node:fs/promises";
import sharp from "sharp";

export interface StickerPlacement {
  path: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Composites background chrome + positioned stickers (e.g. the mascot) + rendered text SVG into one flat PNG. */
export async function composeDigestImage(opts: {
  backgroundPath: string;
  stickers: StickerPlacement[];
  textSvg: string;
  destPath: string;
}): Promise<void> {
  const backgroundBuf = await readFile(opts.backgroundPath);
  const textPng = await sharp(Buffer.from(opts.textSvg)).png().toBuffer();

  const overlays: { input: Buffer; left: number; top: number }[] = [];

  for (const s of opts.stickers) {
    const stickerBuf = await readFile(s.path);
    const resized = await sharp(stickerBuf)
      .resize(Math.round(s.width), Math.round(s.height), { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    overlays.push({ input: resized, left: Math.round(s.left), top: Math.round(s.top) });
  }

  overlays.push({ input: textPng, left: 0, top: 0 });

  await sharp(backgroundBuf).composite(overlays).png().toFile(opts.destPath);
}
