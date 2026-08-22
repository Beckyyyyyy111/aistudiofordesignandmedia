import "dotenv/config";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { renderEditablePoster, type PosterTextLayer } from "./lib/editablePoster.js";

async function main() {
  const input = JSON.parse(process.argv[2] || "{}");
  if (!input.runId || !/^[A-Za-z0-9._-]+$/.test(input.runId)) throw new Error("Invalid runId");
  const metadataPath = path.join(process.cwd(), "output", input.runId, "metadata.json");
  const metadata = JSON.parse(await readFile(metadataPath, "utf-8"));
  const editor = metadata.editors?.[input.editorIndex ?? 0];
  if (!editor) throw new Error("Editable poster not found");

  const deleted = new Set(input.deletedLayers ?? []);
  editor.textLayers = editor.textLayers.filter((l: PosterTextLayer) => !deleted.has(l.name));
  for (const layer of editor.textLayers as PosterTextLayer[]) {
    if (input.edits?.[layer.name] !== undefined) layer.text = input.edits[layer.name];
    const pos = input.positions?.[layer.name];
    if (pos) { layer.left = pos.left; layer.top = pos.top; if (pos.fontSize) layer.fontSize = pos.fontSize; }
    if (input.fonts?.[layer.name]) layer.fontFamily = input.fonts[layer.name];
  }
  for (const layer of input.newLayers ?? []) editor.textLayers.push(layer);
  const deletedStickers = new Set(input.deletedStickers ?? []);
  editor.stickers = (editor.stickers ?? []).filter((sticker: any) => !deletedStickers.has(sticker.name));
  for (const sticker of editor.stickers ?? []) {
    const pos = input.stickerPositions?.[sticker.name];
    if (pos) { sticker.left = pos.left; sticker.top = pos.top; if (pos.width) sticker.width = pos.width; if (pos.height) sticker.height = pos.height; }
  }
  await renderEditablePoster(editor);
  await writeFile(metadataPath, JSON.stringify(metadata, null, 2));
  console.log("POSTER_RERENDER_RESULT:" + JSON.stringify({ runId: input.runId, metadata }));
}
main().catch(err => { console.error(err); process.exit(1); });
