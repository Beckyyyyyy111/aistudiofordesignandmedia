import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { DigestItem } from "./digestLayout.js";
import { uploadToFalStorage } from "./falStorage.js";
import { publishCarouselToInstagram, publishImageToInstagram } from "./instagram.js";

export interface DigestPost {
  timestamp: string;
  topic?: string;
  dateLabel: string;
  items: DigestItem[];
  insights: string[];
  /** Slide image paths in order. A single entry publishes as a normal photo post; 2+ publishes as a carousel. */
  imagePaths: string[];
  psdPath?: string;
  caption?: string;
  hashtags?: string[];
}

const FEED_PATH = path.join(process.cwd(), "output", "feed.jsonl");

export interface PublishResult {
  instagramMediaId?: string;
  instagramError?: string;
}

function buildCaption(post: DigestPost): string {
  const topic = post.topic?.trim();
  const topicHashtag = topic
    ? "#" + topic.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("")
    : null;

  const defaultBody = [
      topic ? `${topic} Daily — ${post.dateLabel}` : `AI Daily — ${post.dateLabel}`,
      "",
      ...post.items.map((item, i) => `${i + 1}. ${item.headline}`),
    ].join("\n");
  const tags = ["#AI", "#ArtificialIntelligence", "#TechNews", topicHashtag, ...(post.hashtags ?? [])]
    .filter(Boolean)
    .map((tag) => String(tag).trim().replace(/^([^#])/, "#$1").replace(/\s+/g, ""));
  return [post.caption?.trim() || defaultBody, "", [...new Set(tags)].join(" ")].join("\n");
}

export async function publishDigest(post: DigestPost): Promise<PublishResult> {
  await mkdir(path.dirname(FEED_PATH), { recursive: true });
  await appendFile(FEED_PATH, JSON.stringify(post) + "\n");

  console.log(`\nPublished AI Daily — ${post.dateLabel}`);
  post.items.forEach((item, i) => console.log(`  ${i + 1}. ${item.headline} (${item.source})`));
  console.log(`  ${post.imagePaths.length} slide(s): ${post.imagePaths.join(", ")}`);
  if (post.psdPath) console.log(`  layers: ${post.psdPath}`);

  const webhookUrl = process.env.WEBHOOK_URL;
  if (webhookUrl) {
    const summaryLines = post.items.map((item, i) => `${i + 1}. ${item.headline}`).join("\n");
    try {
      await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: `**AI Daily — ${post.dateLabel}**\n${summaryLines}`,
        }),
      });
    } catch (err) {
      console.error("Webhook publish failed:", err);
    }
  }

  if (process.env.SKIP_PUBLISH === "true") {
    console.log("SKIP_PUBLISH=true — not posting to Instagram (dry run).");
    return {};
  }

  if (process.env.IG_USER_ID && process.env.IG_ACCESS_TOKEN) {
    try {
      console.log(`Uploading ${post.imagePaths.length} slide(s) to fal storage for Instagram...`);
      const publicUrls: string[] = [];
      for (let i = 0; i < post.imagePaths.length; i++) {
        const buffer = await readFile(post.imagePaths[i]);
        publicUrls.push(await uploadToFalStorage(buffer, `slide-${i}.png`, "image/png"));
      }

      const caption = buildCaption(post);

      console.log(post.imagePaths.length > 1 ? "Publishing carousel to Instagram..." : "Publishing to Instagram...");
      const mediaId =
        publicUrls.length > 1
          ? await publishCarouselToInstagram(publicUrls, caption)
          : await publishImageToInstagram(publicUrls[0], caption);

      console.log(`  Instagram post published: ${mediaId}`);
      return { instagramMediaId: mediaId };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("Instagram publish failed:", err);
      return { instagramError: message };
    }
  }

  return {};
}
