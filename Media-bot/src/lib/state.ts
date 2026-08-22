import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const STATE_PATH = path.join(process.cwd(), "output", "posted.json");

export async function loadPostedUrls(): Promise<Set<string>> {
  try {
    const raw = await readFile(STATE_PATH, "utf-8");
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export async function savePostedUrls(urls: Set<string>): Promise<void> {
  await mkdir(path.dirname(STATE_PATH), { recursive: true });
  await writeFile(STATE_PATH, JSON.stringify([...urls], null, 2));
}
