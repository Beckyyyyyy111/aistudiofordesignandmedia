import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { writePsdBuffer, type Layer, type Psd } from "ag-psd";

export interface PosterTextLayer {
  name: string; text: string; left: number; top: number; fontSize: number;
  bold?: boolean; color?: { r: number; g: number; b: number }; fontFamily?: string;
}
export interface PosterSticker {
  name: string; path: string; left: number; top: number; width: number; height: number;
}
export interface EditablePoster {
  width: number; height: number; imagePath: string; backgroundPath: string; psdPath: string;
  textLayers: PosterTextLayer[]; stickers: PosterSticker[];
}

const PSD_FONTS: Record<string, [string, string]> = {
  arial: ["ArialMT", "Arial-BoldMT"], georgia: ["Georgia", "Georgia-Bold"],
  courier: ["CourierNewPSMT", "CourierNewPS-BoldMT"],
  times: ["TimesNewRomanPSMT", "TimesNewRomanPS-BoldMT"], verdana: ["Verdana", "Verdana-Bold"],
};

function escapeXml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function wrap(text: string, maxChars: number, maxLines: number): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = []; let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && next.length > maxChars) { lines.push(line); line = word; } else line = next;
    if (lines.length >= maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines.join("\r");
}

export function defaultPosterTextLayers(opts: { headline: string; subtitle?: string; details?: string; cta?: string }, width: number, height: number): PosterTextLayer[] {
  const white = { r: 255, g: 255, b: 255 };
  const layers: PosterTextLayer[] = [
    { name: "Headline", text: wrap(opts.headline, 24, 3), left: width * .08, top: height * .14, fontSize: height * .065, bold: true, color: white, fontFamily: "arial" },
  ];
  if (opts.subtitle) layers.push({ name: "Subtitle", text: wrap(opts.subtitle, 42, 3), left: width * .08, top: height * .36, fontSize: height * .026, color: white, fontFamily: "arial" });
  if (opts.details) layers.push({ name: "Event Details", text: wrap(opts.details, 50, 8), left: width * .08, top: height * .50, fontSize: height * .022, color: white, fontFamily: "arial" });
  if (opts.cta) layers.push({ name: "CTA", text: opts.cta, left: width * .08, top: height * .86, fontSize: height * .028, bold: true, color: white, fontFamily: "arial" });
  return layers;
}

export async function createEditablePoster(opts: { generatedPath: string; psdPath: string; textLayers: PosterTextLayer[]; logoPaths: string[]; decorativePaths?: string[] }): Promise<EditablePoster> {
  const meta = await sharp(opts.generatedPath).metadata();
  const width = meta.width!; const height = meta.height!;
  const backgroundPath = opts.generatedPath.replace(/\.png$/i, ".background.png");
  await copyFile(opts.generatedPath, backgroundPath);
  const assetDir = path.join(path.dirname(opts.generatedPath), "assets");
  await mkdir(assetDir, { recursive: true });
  const stickers: PosterSticker[] = [];
  for (let i = 0; i < opts.logoPaths.length; i++) {
    const ext = path.extname(opts.logoPaths[i]) || ".png";
    const dest = path.join(assetDir, `Sponsor-${i + 1}${ext}`);
    await copyFile(opts.logoPaths[i], dest);
    const logoMeta = await sharp(dest).metadata();
    const maxW = width * .16, maxH = height * .08;
    const ratio = Math.min(maxW / (logoMeta.width || maxW), maxH / (logoMeta.height || maxH), 1);
    const w = (logoMeta.width || maxW) * ratio, h = (logoMeta.height || maxH) * ratio;
    stickers.push({ name: `Sponsor Logo ${i + 1}`, path: dest, left: width * .08 + i * (maxW + 24), top: height * .91, width: w, height: h });
  }
  for (let i = 0; i < (opts.decorativePaths ?? []).length; i++) {
    const source = opts.decorativePaths![i];
    const dest = path.join(assetDir, `AI-Sticker-${i + 1}.png`);
    await copyFile(source, dest);
    const artMeta = await sharp(dest).metadata();
    const maxW = width * .28, maxH = height * .22;
    const ratio = Math.min(maxW / (artMeta.width || maxW), maxH / (artMeta.height || maxH), 1);
    const w = (artMeta.width || maxW) * ratio, h = (artMeta.height || maxH) * ratio;
    stickers.push({
      name: `AI Sticker ${i + 1}`,
      path: dest,
      left: width - w - width * .07,
      top: height * (.18 + i * .24),
      width: w,
      height: h,
    });
  }
  const editor = { width, height, imagePath: opts.generatedPath, backgroundPath, psdPath: opts.psdPath, textLayers: opts.textLayers, stickers };
  await renderEditablePoster(editor);
  return editor;
}

export async function renderEditablePoster(editor: EditablePoster): Promise<void> {
  const overlays: { input: Buffer; left: number; top: number }[] = [];
  for (const s of editor.stickers) {
    overlays.push({ input: await sharp(await readFile(s.path)).resize(Math.round(s.width), Math.round(s.height), { fit: "contain" }).png().toBuffer(), left: Math.round(s.left), top: Math.round(s.top) });
  }
  const textSvg = `<svg width="${editor.width}" height="${editor.height}" xmlns="http://www.w3.org/2000/svg">${editor.textLayers.map(l => {
    const lines=l.text.split("\r"); const fill=l.color?`rgb(${l.color.r},${l.color.g},${l.color.b})`:"white";
    return lines.map((line,i)=>`<text x="${l.left}" y="${l.top+i*l.fontSize*1.25}" font-family="${l.fontFamily || "Arial"}" font-size="${l.fontSize}" font-weight="${l.bold?"bold":"normal"}" fill="${fill}">${escapeXml(line)}</text>`).join("");
  }).join("")}</svg>`;
  overlays.push({ input: await sharp(Buffer.from(textSvg)).png().toBuffer(), left: 0, top: 0 });
  await sharp(editor.backgroundPath).composite(overlays).png().toFile(editor.imagePath);

  const bg = await sharp(editor.backgroundPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const children: Layer[] = [{ name: "Background", imageData: { data: bg.data, width: editor.width, height: editor.height }, left: 0, top: 0 }];
  for (const s of editor.stickers) {
    const raw=await sharp(s.path).resize(Math.round(s.width),Math.round(s.height),{fit:"contain"}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    children.push({name:s.name,left:Math.round(s.left),top:Math.round(s.top),imageData:{data:raw.data,width:raw.info.width,height:raw.info.height}});
  }
  for (const l of editor.textLayers) {
    const fonts=PSD_FONTS[l.fontFamily || "arial"] || PSD_FONTS.arial;
    children.push({name:l.name,text:{text:l.text,transform:[1,0,0,1,l.left,l.top],style:{font:{name:l.bold?fonts[1]:fonts[0]},fontSize:l.fontSize,fillColor:l.color||{r:255,g:255,b:255}}}});
  }
  const psd:Psd={width:editor.width,height:editor.height,children,imageData:{data:bg.data,width:editor.width,height:editor.height}};
  await writeFile(editor.psdPath,writePsdBuffer(psd));
}
