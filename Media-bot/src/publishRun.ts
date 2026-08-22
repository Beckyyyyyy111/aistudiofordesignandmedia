import "dotenv/config";
import path from "node:path";
import { publishRun } from "./dailyPipeline.js";
import { readFile } from "node:fs/promises";

async function main() {
  const runId = process.argv[2];
  if (!runId) {
    console.error("Usage: publishRun.ts <runId>");
    process.exit(1);
  }

  const outDir = path.join(process.cwd(), "output", runId);
  const social = process.argv[3] ? JSON.parse(process.argv[3]) : undefined;
  const result = await publishRun(outDir, social);
  const metadata = JSON.parse(await readFile(path.join(outDir, "metadata.json"), "utf-8"));

  console.log("PUBLISH_RESULT:" + JSON.stringify({ runId, metadata, result }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
