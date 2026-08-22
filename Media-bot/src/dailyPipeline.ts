import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { composeDigestImage } from "./lib/compose.js";
import { buildCarousel, renderTextLayersSvg, type DigestItem } from "./lib/digestLayout.js";
import { buildFlatPsd } from "./lib/layers.js";
import { generateMascotPng } from "./lib/mascot.js";
import { publishDigest } from "./lib/publish.js";
import { loadPostedUrls, savePostedUrls } from "./lib/state.js";
import { tavilySearch, type TavilyResult } from "./lib/tavily.js";
import sharp from "sharp";

const BOILERPLATE_PATTERNS = [
  /subscribe/i,
  /sign up/i,
  /cookie/i,
  /all rights reserved/i,
  /check your email/i,
  /advertisement/i,
];

function cleanSummary(content: string): string {
  const sentences = content
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 40 && s.length < 220 && !BOILERPLATE_PATTERNS.some((p) => p.test(s)));

  return sentences[0] ?? content.slice(0, 160).trim();
}

function sourceName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const SPAM_TITLE_PATTERNS = [
  /\([A-Za-z0-9]{6,}\)/, // tracking-code-looking suffix, e.g. "(F5QPJo0k6F)"
  /🚨|📢|🔥/, // clickbait emoji spam
];

function isLikelySpam(title: string): boolean {
  return SPAM_TITLE_PATTERNS.some((p) => p.test(title));
}

const MONTHS: Record<string, number> = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
  july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
};

function parseExplicitTitleDate(title: string, now: Date): Date | null {
  const match = title.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:,\s*(\d{4}))?/i
  );
  if (!match) return null;
  const month = MONTHS[match[1].toLowerCase()];
  const day = Number(match[2]);
  let year = match[3] ? Number(match[3]) : now.getFullYear();
  let parsed = new Date(Date.UTC(year, month, day, 12));
  if (!match[3] && parsed.getTime() > now.getTime() + 24 * 60 * 60 * 1000) {
    year -= 1;
    parsed = new Date(Date.UTC(year, month, day, 12));
  }
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isFreshResult(result: TavilyResult, now: Date, maxAgeDays: number): boolean {
  const cutoff = now.getTime() - maxAgeDays * 24 * 60 * 60 * 1000;
  const published = result.published_date ? new Date(result.published_date) : null;
  if (published && !Number.isNaN(published.getTime())) {
    return published.getTime() >= cutoff && published.getTime() <= now.getTime() + 24 * 60 * 60 * 1000;
  }

  // Some search results omit published_date. Reject them when the headline itself
  // advertises an old date, e.g. "News & Commentary: February 23".
  const titleDate = parseExplicitTitleDate(result.title, now);
  return !titleDate || (
    titleDate.getTime() >= cutoff && titleDate.getTime() <= now.getTime() + 24 * 60 * 60 * 1000
  );
}

function dedupeByDomain(results: TavilyResult[], limit: number): TavilyResult[] {
  const seenDomains = new Set<string>();
  const picked: TavilyResult[] = [];

  for (const r of results) {
    if (isLikelySpam(r.title)) continue;
    const domain = sourceName(r.url);
    if (seenDomains.has(domain)) continue;
    seenDomains.add(domain);
    picked.push(r);
    if (picked.length >= limit) break;
  }
  return picked;
}

export async function runDailyDigest(topic?: string): Promise<void> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const subject = topic?.trim() || "AI";
  const now = new Date();
  const maxAgeDays = Math.min(14, Math.max(1, Number(process.env.NEWS_MAX_AGE_DAYS ?? "3") || 3));
  console.log(`\n[${new Date().toISOString()}] Building daily digest for topic: "${subject}"...`);

  const newsLimit = Math.min(24, Math.max(1, Number(process.env.NEWS_LIMIT ?? "20") || 20));
  const dateContext = now.toISOString().slice(0, 10);
  const newsSearch = await tavilySearch(
    `latest ${subject} news published within the last ${maxAgeDays} days as of ${dateContext}`,
    {
    topic: "news",
    maxResults: Math.min(40, newsLimit * 2),
      days: maxAgeDays,
    }
  );

  const posted = await loadPostedUrls();
  const fresh = newsSearch.results.filter((r) => isFreshResult(r, now, maxAgeDays));
  const unposted = fresh.filter((r) => !posted.has(r.url));
  // Up to 24 stories still fit within Instagram's 10-slide carousel limit after adding
  // the cover and insights slides, while giving the paginator enough content to
  // keep every story slide visually dense.
  const picked = dedupeByDomain(unposted, newsLimit);

  if (picked.length === 0) {
    console.log(`No news found for "${subject}" this run.`);
    return;
  }

  const items: DigestItem[] = picked.map((r) => ({
    headline: r.title,
    summary: cleanSummary(r.content),
    source: sourceName(r.url),
  }));

  console.log(`Selected ${items.length} stories.`);

  const trendsSearch = await tavilySearch(`${subject} trends and analysis this week`, {
    topic: "news",
    maxResults: 5,
  });

  const insights = (trendsSearch.answer ?? "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20)
    .slice(0, 3);

  console.log(`Generating mascot illustration with fal...`);
  const mascotPng = await generateMascotPng();

  console.log("Composing carousel layout...");
  const dateLabel = now.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const weekdayLabel = now.toLocaleDateString("en-US", { weekday: "long" });

  const { slides: builtSlides } = buildCarousel({ items, insights, dateLabel, weekdayLabel, topic: subject });
  console.log(`Built ${builtSlides.length} slide(s): ${builtSlides.map((s) => s.name).join(", ")}`);

  const outDir = path.join(process.cwd(), "output", timestamp);
  await mkdir(outDir, { recursive: true });

  const slidesOut: any[] = [];

  for (let i = 0; i < builtSlides.length; i++) {
    const slide = builtSlides[i];
    const chromePng = await sharp(Buffer.from(slide.chromeSvg)).png().toBuffer();

    const backgroundPath = path.join(outDir, `slide-${i}-bg.png`);
    await sharp(chromePng).png().toFile(backgroundPath);

    const stickers: { name: string; path: string; left: number; top: number; width: number; height: number }[] = [];

    if (slide.mascotBox) {
      const mascotResized = await sharp(mascotPng)
        .resize(slide.mascotBox.w, slide.mascotBox.h, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      const mascotPath = path.join(outDir, `slide-${i}-mascot.png`);
      await sharp(mascotResized).png().toFile(mascotPath);
      stickers.push({ name: "Mascot", path: mascotPath, left: slide.mascotBox.x, top: slide.mascotBox.y, width: slide.mascotBox.w, height: slide.mascotBox.h });
    }

    const textSvg = renderTextLayersSvg(slide.width, slide.height, slide.textLayers);
    const imagePath = path.join(outDir, `slide-${i}.png`);
    await composeDigestImage({ backgroundPath, stickers, textSvg, destPath: imagePath });

    const psdPath = path.join(outDir, `slide-${i}.psd`);
    try {
      await buildFlatPsd({
        backgroundPng: chromePng,
        width: slide.width,
        height: slide.height,
        texts: slide.textLayers,
        stickers,
        destPath: psdPath,
      });
    } catch (err) {
      console.warn(`Slide ${i} PSD build failed, keeping flat PNG only:`, err);
    }

    slidesOut.push({
      name: slide.name,
      width: slide.width,
      height: slide.height,
      imagePath,
      backgroundPath,
      psdPath,
      textLayers: slide.textLayers,
      stickers,
    });
  }

  console.log(`${slidesOut.length} slide(s) rendered, each with real text + PSD layers.`);

  await writeFile(
    path.join(outDir, "metadata.json"),
    JSON.stringify(
      {
        timestamp,
        topic: subject,
        items,
        insights,
        dateLabel,
        weekdayLabel,
        slides: slidesOut,
        imagePath: slidesOut[0]?.imagePath, // cover slide, used as the representative thumbnail
        published: false,
      },
      null,
      2
    )
  );

  for (const r of picked) posted.add(r.url);
  await savePostedUrls(posted);

  console.log(`\nDraft ready: ${outDir}`);
  console.log(`Not published yet — review/edit in the dashboard, then publish explicitly.`);

  if (process.env.AUTO_PUBLISH === "true") {
    console.log("AUTO_PUBLISH=true — publishing immediately without review.");
    await publishRun(outDir);
  }
}

export async function publishRun(
  outDir: string,
  social?: { caption?: string; hashtags?: string[] }
): Promise<import("./lib/publish.js").PublishResult> {
  const metadata = JSON.parse(await readFile(path.join(outDir, "metadata.json"), "utf-8"));

  const imagePaths: string[] = (metadata.slides ?? []).map((s: any) => s.imagePath);

  const result = await publishDigest({
    timestamp: metadata.timestamp,
    topic: metadata.topic,
    dateLabel: metadata.dateLabel,
    items: metadata.items,
    insights: metadata.insights,
    imagePaths,
    psdPath: metadata.slides?.[0]?.psdPath,
    caption: social?.caption,
    hashtags: social?.hashtags,
  });

  await writeFile(
    path.join(outDir, "metadata.json"),
    JSON.stringify({
      ...metadata,
      published: true,
      instagramCaption: social?.caption ?? metadata.instagramCaption,
      instagramHashtags: social?.hashtags ?? metadata.instagramHashtags,
      ...result,
    }, null, 2)
  );

  return result;
}
