import express, { type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { getLatestMetadata, listRunDirsDesc, readMetadata } from "./history.js";
import {
  DESIGN_AGENT_DIR,
  DESIGN_AGENT_OUTPUT,
  MEDIA_BOT_DIR,
  MEDIA_BOT_OUTPUT,
  toDesignFileUrl,
  toDigestFileUrl,
} from "./projects.js";
import { runTsxScript, runTsxScriptCapture } from "./runner.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 4000);

const app = express();

app.use(express.json({ limit: "20mb" }));
const noCacheStatic = { setHeaders(res: Response) { res.setHeader("Cache-Control", "no-store, max-age=0"); } };
app.use(express.static(path.join(__dirname, "..", "public"), noCacheStatic));
app.use("/design-files", express.static(DESIGN_AGENT_OUTPUT, noCacheStatic));
app.use("/digest-files", express.static(MEDIA_BOT_OUTPUT, noCacheStatic));

function transformDesignMetadata(metadata: any) {
  return {
    ...metadata,
    images: (metadata.images ?? []).map(toDesignFileUrl),
    psds: (metadata.psds ?? []).map(toDesignFileUrl),
    editors: (metadata.editors ?? []).map((editor: any) => ({
      ...editor,
      imageUrl: toDesignFileUrl(editor.imagePath),
      backgroundUrl: toDesignFileUrl(editor.backgroundPath),
      psdUrl: toDesignFileUrl(editor.psdPath),
      stickers: (editor.stickers ?? []).map((s: any) => ({ ...s, url: toDesignFileUrl(s.path) })),
    })),
  };
}

const designAssetSets = new Map<string, { paths: string[]; eventDetails: string }>();
app.post("/api/design/assets", async (req: Request, res: Response) => {
  const files = Array.isArray(req.body?.files) ? req.body.files.slice(0, 12) : [];
  const assetId = randomUUID();
  const dir = path.join(DESIGN_AGENT_DIR, "uploads", assetId);
  await mkdir(dir, { recursive: true });
  const paths: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const match = String(files[i].dataUrl ?? "").match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);
    if (!match) continue;
    const ext = match[1] === "jpeg" ? "jpg" : match[1];
    const dest = path.join(dir, `logo-${i + 1}.${ext}`);
    await writeFile(dest, Buffer.from(match[2], "base64"));
    paths.push(dest);
  }
  designAssetSets.set(assetId, {
    paths,
    eventDetails: String(req.body?.eventDetails ?? "").trim().slice(0, 20_000),
  });
  res.json({ assetId, count: paths.length });
});

function transformSlide(slide: any) {
  return {
    ...slide,
    imagePath: slide.imagePath ? toDigestFileUrl(slide.imagePath) : undefined,
    psdPath: slide.psdPath ? toDigestFileUrl(slide.psdPath) : undefined,
    backgroundUrl: slide.backgroundPath ? toDigestFileUrl(slide.backgroundPath) : undefined,
    stickers: (slide.stickers ?? []).map((s: any) => ({ ...s, url: toDigestFileUrl(s.path) })),
  };
}

function transformDigestMetadata(metadata: any) {
  return {
    ...metadata,
    imagePath: metadata.imagePath ? toDigestFileUrl(metadata.imagePath) : undefined,
    slides: (metadata.slides ?? []).map(transformSlide),
  };
}

function sse(res: Response) {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  return {
    send(event: string, data: unknown) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    close() {
      res.end();
    },
  };
}

let designRunning = false;

app.get("/api/design/stream", async (req: Request, res: Response) => {
  const stream = sse(res);

  if (designRunning) {
    stream.send("error", { message: "A design-agent generation is already running." });
    return stream.close();
  }

  const brief = String(req.query.brief ?? "").trim();
  if (!brief) {
    stream.send("error", { message: "brief is required." });
    return stream.close();
  }

  const args = ["--brief", brief];
  const headline = String(req.query.headline ?? "").trim();
  const subtitle = String(req.query.subtitle ?? "").trim();
  const cta = String(req.query.cta ?? "").trim();
  const format = String(req.query.format ?? "app").trim();
  const n = String(req.query.n ?? "1").trim();
  const layers = req.query.layers !== "false";
  const assetId = String(req.query.assetId ?? "").trim();
  const assetSet = designAssetSets.get(assetId);
  const eventDetails = assetSet?.eventDetails ?? String(req.query.eventDetails ?? "").trim();
  const stickerPrompt = String(req.query.stickerPrompt ?? "").trim().slice(0, 1000);
  const stickerCount = String(req.query.stickerCount ?? "0").trim();
  const posterWidth = String(req.query.posterWidth ?? "").trim();
  const posterHeight = String(req.query.posterHeight ?? "").trim();

  if (format) args.push("--format", format);
  if (headline) args.push("--headline", headline);
  if (subtitle) args.push("--subtitle", subtitle);
  if (cta) args.push("--cta", cta);
  if (eventDetails) args.push("--event-details", eventDetails);
  if (stickerPrompt) {
    args.push("--sticker-prompt", stickerPrompt, "--sticker-count", stickerCount);
  }
  if (format === "poster" && posterWidth && posterHeight) {
    args.push("--poster-width", posterWidth, "--poster-height", posterHeight);
  }
  for (const logoPath of assetSet?.paths ?? []) args.push("--sponsor-logo", logoPath);
  args.push("--n", format === "poster" ? "1" : n);
  if (!layers) args.push("--no-layers");

  designRunning = true;
  stream.send("log", { line: `Starting: design-agent --brief "${brief}"`, stream: "stdout" });

  const result = await runTsxScript(DESIGN_AGENT_DIR, args, (line, streamName) => {
    stream.send("log", { line, stream: streamName });
  });

  designRunning = false;

  if (result.exitCode !== 0) {
    stream.send("error", { message: `Process exited with code ${result.exitCode}` });
    return stream.close();
  }

  const latest = await getLatestMetadata(DESIGN_AGENT_OUTPUT);
  if (!latest) {
    stream.send("error", { message: "No output found after generation." });
    return stream.close();
  }

  stream.send("done", { runId: latest.runId, metadata: transformDesignMetadata(latest.metadata) });
  stream.close();
});

let digestRunning = false;

app.get("/api/digest/stream", async (req: Request, res: Response) => {
  const stream = sse(res);

  if (digestRunning) {
    stream.send("error", { message: "A digest generation is already running." });
    return stream.close();
  }

  const topic = String(req.query.topic ?? "").trim();
  const args = ["--once"];
  if (topic) args.push("--topic", topic);

  digestRunning = true;
  stream.send("log", { line: `Starting: AI Daily digest generation (topic: ${topic || "AI"})`, stream: "stdout" });

  const result = await runTsxScript(MEDIA_BOT_DIR, args, (line, streamName) => {
    stream.send("log", { line, stream: streamName });
  });

  digestRunning = false;

  if (result.exitCode !== 0) {
    stream.send("error", { message: `Process exited with code ${result.exitCode}` });
    return stream.close();
  }

  const latest = await getLatestMetadata(MEDIA_BOT_OUTPUT);
  if (!latest) {
    stream.send("error", { message: "No output found after generation." });
    return stream.close();
  }

  stream.send("done", { runId: latest.runId, metadata: transformDigestMetadata(latest.metadata) });
  stream.close();
});

function extractMarkerJson(output: string, marker: string): any | null {
  const idx = output.indexOf(marker);
  if (idx === -1) return null;
  try {
    return JSON.parse(output.slice(idx + marker.length).trim());
  } catch {
    return null;
  }
}

app.post("/api/digest/edit", async (req: Request, res: Response) => {
  const { runId, slides } = req.body ?? {};
  if (!runId || !Array.isArray(slides)) {
    return res.status(400).json({ message: "runId and slides[] are required." });
  }

  const { exitCode, output } = await runTsxScriptCapture(MEDIA_BOT_DIR, "src/rerender.ts", [
    JSON.stringify({ runId, slides }),
  ]);

  if (exitCode !== 0) {
    return res.status(500).json({ message: `Re-render failed (exit ${exitCode}): ${output.slice(-500)}` });
  }

  const parsed = extractMarkerJson(output, "RERENDER_RESULT:");
  if (!parsed) return res.status(500).json({ message: "Re-render produced no result." });

  res.json({ runId: parsed.runId, metadata: transformDigestMetadata(parsed.metadata) });
});

app.post("/api/design/edit", async (req: Request, res: Response) => {
  const runId = String(req.body?.runId ?? "");
  if (!/^[A-Za-z0-9._-]+$/.test(runId)) return res.status(400).json({ message: "Invalid runId" });
  const { exitCode, output } = await runTsxScriptCapture(DESIGN_AGENT_DIR, "src/rerenderPoster.ts", [JSON.stringify(req.body)]);
  if (exitCode !== 0) return res.status(500).json({ message: `Poster save failed: ${output.slice(-500)}` });
  const parsed = extractMarkerJson(output, "POSTER_RERENDER_RESULT:");
  if (!parsed) return res.status(500).json({ message: "Poster save produced no result." });
  res.json({ runId: parsed.runId, metadata: transformDesignMetadata(parsed.metadata) });
});

let mascotGenerating = false;

app.post("/api/digest/regenerate-mascot", async (req: Request, res: Response) => {
  const runId = String(req.body?.runId ?? "").trim();
  const prompt = String(req.body?.prompt ?? "").trim().slice(0, 500);
  if (!runId || !/^[A-Za-z0-9._-]+$/.test(runId)) {
    return res.status(400).json({ message: "A valid runId is required." });
  }
  if (mascotGenerating) {
    return res.status(409).json({ message: "An AI logo generation is already in progress." });
  }

  mascotGenerating = true;
  try {
    const { exitCode, output } = await runTsxScriptCapture(
      MEDIA_BOT_DIR,
      "src/regenerateMascot.ts",
      [runId, prompt]
    );
    if (exitCode !== 0) {
      return res.status(500).json({ message: `AI logo generation failed (exit ${exitCode}): ${output.slice(-500)}` });
    }

    const parsed = extractMarkerJson(output, "MASCOT_RESULT:");
    if (!parsed) return res.status(500).json({ message: "AI logo generation produced no result." });
    res.json({ runId: parsed.runId, metadata: transformDigestMetadata(parsed.metadata) });
  } finally {
    mascotGenerating = false;
  }
});

let publishing = false;

app.post("/api/digest/publish", async (req: Request, res: Response) => {
  const { runId } = req.body ?? {};
  const caption = String(req.body?.caption ?? "").trim().slice(0, 2200);
  const hashtags = String(req.body?.hashtags ?? "")
    .split(/[\s,]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 30);
  if (!runId) return res.status(400).json({ message: "runId is required." });

  if (publishing) return res.status(409).json({ message: "A publish is already in progress." });
  publishing = true;

  try {
    const { exitCode, output } = await runTsxScriptCapture(MEDIA_BOT_DIR, "src/publishRun.ts", [
      runId,
      JSON.stringify({ caption: caption || undefined, hashtags }),
    ]);

    if (exitCode !== 0) {
      return res.status(500).json({ message: `Publish failed (exit ${exitCode}): ${output.slice(-500)}` });
    }

    const parsed = extractMarkerJson(output, "PUBLISH_RESULT:");
    if (!parsed) return res.status(500).json({ message: "Publish produced no result." });

    res.json({ runId: parsed.runId, metadata: transformDigestMetadata(parsed.metadata), result: parsed.result });
  } finally {
    publishing = false;
  }
});

app.get("/api/design/history", async (_req: Request, res: Response) => {
  const dirs = await listRunDirsDesc(DESIGN_AGENT_OUTPUT);
  const runs = [];
  for (const runId of dirs.slice(0, 20)) {
    const metadata = await readMetadata(DESIGN_AGENT_OUTPUT, runId);
    if (metadata) runs.push({ runId, metadata: transformDesignMetadata(metadata) });
  }
  res.json(runs);
});

app.get("/api/digest/history", async (_req: Request, res: Response) => {
  const dirs = await listRunDirsDesc(MEDIA_BOT_OUTPUT);
  const runs = [];
  for (const runId of dirs.slice(0, 20)) {
    const metadata = await readMetadata(MEDIA_BOT_OUTPUT, runId);
    if (metadata) runs.push({ runId, metadata: transformDigestMetadata(metadata) });
  }
  res.json(runs);
});

app.listen(PORT, () => {
  console.log(`Dashboard running at http://localhost:${PORT}`);
});
