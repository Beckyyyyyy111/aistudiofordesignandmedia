import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

export const DESIGN_AGENT_DIR = path.join(ROOT, "design-agent");
export const MEDIA_BOT_DIR = path.join(ROOT, "Media-bot");

export const DESIGN_AGENT_OUTPUT = path.join(DESIGN_AGENT_DIR, "output");
export const MEDIA_BOT_OUTPUT = path.join(MEDIA_BOT_DIR, "output");

export function toDesignFileUrl(absPath: string): string {
  const rel = path.relative(DESIGN_AGENT_OUTPUT, absPath).split(path.sep).join("/");
  return `/design-files/${rel}`;
}

export function toDigestFileUrl(absPath: string): string {
  const rel = path.relative(MEDIA_BOT_OUTPUT, absPath).split(path.sep).join("/");
  return `/digest-files/${rel}`;
}
