import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export async function listRunDirsDesc(outputDir: string): Promise<string[]> {
  try {
    const entries = await readdir(outputDir, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

export async function readMetadata(outputDir: string, runId: string): Promise<any | null> {
  try {
    const raw = await readFile(path.join(outputDir, runId, "metadata.json"), "utf-8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function getLatestMetadata(outputDir: string): Promise<{ runId: string; metadata: any } | null> {
  const dirs = await listRunDirsDesc(outputDir);
  for (const runId of dirs) {
    const metadata = await readMetadata(outputDir, runId);
    if (metadata) return { runId, metadata };
  }
  return null;
}
