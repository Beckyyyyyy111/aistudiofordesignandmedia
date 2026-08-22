import { fontCss } from "./fonts.js";

export interface DigestItem {
  headline: string;
  summary: string;
  source: string;
}

export interface DigestTextLayer {
  name: string;
  text: string;
  left: number;
  top: number;
  fontSize: number;
  bold?: boolean;
  color?: { r: number; g: number; b: number };
  fontFamily?: string;
}

export interface BuiltDigest {
  width: number;
  height: number;
  chromeSvg: string;
  fullSvg: string;
  textLayers: DigestTextLayer[];
  mascotBox: { x: number; y: number; w: number; h: number };
}

const WIDTH = 1080;
const MARGIN = 60;
const CONTENT_W = WIDTH - MARGIN * 2;
const ACCENT = "#1d4ed8";
const ACCENT_DARK = "#1e3a8a";
const DARK = "#111827";
const GRAY = "#6b7280";
const LIGHT_BG = "#f8fafc";
const CARD_BORDER = "#e2e8f0";

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wrapLines(text: string, maxWidth: number, fontSize: number): string[] {
  const avgCharWidth = fontSize * 0.53;
  const maxChars = Math.max(4, Math.floor(maxWidth / avgCharWidth));
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";

  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (cand.length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = cand;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function textEl(
  x: number,
  y: number,
  fontSize: number,
  fill: string,
  bold: boolean,
  content: string,
  fontFamily = "Arial, Helvetica, sans-serif"
): string {
  const weight = bold ? "bold" : "normal";
  return `<text x="${x}" y="${y}" font-size="${fontSize}" font-family="${fontFamily}" font-weight="${weight}" fill="${fill}">${escapeXml(content)}</text>`;
}

export function buildDigest(opts: {
  items: DigestItem[];
  insights: string[];
  dateLabel: string;
  weekdayLabel: string;
  topic?: string;
}): BuiltDigest {
  const topic = opts.topic?.trim() || "AI";
  const chrome: string[] = [];
  const text: string[] = [];
  const textLayers: DigestTextLayer[] = [];

  const headerH = 220;
  chrome.push(`<rect x="0" y="0" width="${WIDTH}" height="${headerH}" fill="${ACCENT}"/>`);
  chrome.push(
    `<rect x="0" y="${headerH - 6}" width="${WIDTH}" height="6" fill="${ACCENT_DARK}"/>`
  );

  const mascotBox = { x: WIDTH - 210, y: 25, w: 170, h: 170 };

  text.push(textEl(MARGIN, 95, 58, "#ffffff", true, "AI DAILY"));
  textLayers.push({ name: "Title", text: "AI DAILY", left: MARGIN, top: 95, fontSize: 58, bold: true, color: { r: 255, g: 255, b: 255 } });

  const dateLine = `${opts.dateLabel} · ${opts.weekdayLabel}`;
  text.push(textEl(MARGIN, 140, 26, "#dbeafe", false, dateLine));
  textLayers.push({ name: "Date", text: dateLine, left: MARGIN, top: 140, fontSize: 26, color: { r: 219, g: 234, b: 254 } });

  const tagline = `Today's top ${topic} stories`;
  text.push(textEl(MARGIN, 190, 24, "#ffffff", false, `★ ${tagline}`));
  textLayers.push({
    name: "Header Tagline",
    text: tagline,
    left: MARGIN,
    top: 190,
    fontSize: 24,
    color: { r: 255, g: 255, b: 255 },
  });

  let y = headerH + 60;

  const sectionLabel = `LATEST ${topic.toUpperCase()} NEWS`;
  chrome.push(`<rect x="${MARGIN}" y="${y - 40}" width="${CONTENT_W}" height="52" rx="10" fill="${ACCENT}"/>`);
  text.push(textEl(MARGIN + 24, y - 5, 26, "#ffffff", true, sectionLabel));
  textLayers.push({ name: "Section Label", text: sectionLabel, left: MARGIN + 24, top: y - 5, fontSize: 26, bold: true, color: { r: 255, g: 255, b: 255 } });

  y += 50;

  const badgeR = 26;
  const textLeft = MARGIN + badgeR * 2 + 24;
  const textWidth = CONTENT_W - (badgeR * 2 + 24);

  opts.items.forEach((item, i) => {
    const cardTop = y;
    const badgeCx = MARGIN + badgeR + 4;
    const badgeCy = cardTop + 46;

    const headlineLines = wrapLines(item.headline, textWidth, 27);
    const summaryLines = wrapLines(item.summary, textWidth, 21).slice(0, 2);

    const headlineH = headlineLines.length * 34;
    const summaryH = summaryLines.length * 27;
    const cardH = 30 + headlineH + summaryH + 34 + 20;

    chrome.push(
      `<rect x="${MARGIN}" y="${cardTop}" width="${CONTENT_W}" height="${cardH}" rx="14" fill="${LIGHT_BG}" stroke="${CARD_BORDER}" stroke-width="1.5"/>`
    );
    chrome.push(`<circle cx="${badgeCx}" cy="${badgeCy}" r="${badgeR}" fill="${ACCENT}"/>`);
    // Badge numbers are structural chrome (derived from item order), not editable content.
    chrome.push(
      `<text x="${badgeCx}" y="${badgeCy + 9}" font-size="24" font-family="Arial, sans-serif" font-weight="bold" fill="#ffffff" text-anchor="middle">${i + 1}</text>`
    );

    let ty = cardTop + 40;
    headlineLines.forEach((line, li) => {
      text.push(textEl(textLeft, ty, 27, DARK, true, line));
      if (li === 0) {
        textLayers.push({ name: `Item ${i + 1} Headline`, text: headlineLines.join("\r"), left: textLeft, top: ty, fontSize: 27, bold: true, color: { r: 17, g: 24, b: 39 } });
      }
      ty += 34;
    });

    summaryLines.forEach((line, li) => {
      text.push(textEl(textLeft, ty, 21, GRAY, false, line));
      if (li === 0) {
        textLayers.push({ name: `Item ${i + 1} Summary`, text: summaryLines.join("\r"), left: textLeft, top: ty, fontSize: 21, color: { r: 107, g: 114, b: 128 } });
      }
      ty += 27;
    });

    ty += 6;
    const sourceLine = `Source: ${item.source}`;
    text.push(textEl(textLeft, ty, 18, ACCENT, false, sourceLine));
    textLayers.push({ name: `Item ${i + 1} Source`, text: sourceLine, left: textLeft, top: ty, fontSize: 18, color: { r: 29, g: 78, b: 216 } });

    y = cardTop + cardH + 20;
  });

  y += 20;

  if (opts.insights.length > 0) {
    chrome.push(`<rect x="${MARGIN}" y="${y - 40}" width="${CONTENT_W}" height="52" rx="10" fill="${ACCENT_DARK}"/>`);
    text.push(textEl(MARGIN + 24, y - 5, 26, "#ffffff", true, "⚡ TREND INSIGHTS"));
    textLayers.push({ name: "Insights Label", text: "TREND INSIGHTS", left: MARGIN + 24, top: y - 5, fontSize: 26, bold: true, color: { r: 255, g: 255, b: 255 } });

    y += 50;

    const letters = "ABCDEFGH";
    const wrappedInsights = opts.insights.map((insight) => wrapLines(insight, CONTENT_W - 90, 22).slice(0, 2));
    const cardH = wrappedInsights.reduce((sum, lines) => sum + lines.length * 28 + 18, 0) + 12;

    chrome.push(
      `<rect x="${MARGIN}" y="${y}" width="${CONTENT_W}" height="${cardH}" rx="14" fill="${LIGHT_BG}" stroke="${CARD_BORDER}" stroke-width="1.5"/>`
    );

    let iy = y + 36;
    wrappedInsights.forEach((lines, i) => {
      const label = `${letters[i]}.`;
      text.push(textEl(MARGIN + 24, iy, 22, ACCENT, true, label));
      lines.forEach((line, li) => {
        text.push(textEl(MARGIN + 60, iy + li * 28, 22, DARK, false, line));
      });
      textLayers.push({
        name: `Insight ${letters[i]}`,
        text: lines.join("\r"),
        left: MARGIN + 60,
        top: iy,
        fontSize: 22,
        color: { r: 17, g: 24, b: 39 },
      });
      iy += lines.length * 28 + 18;
    });

    y += cardH + 30;
  }

  const footerText = "Compiled from public sources for informational purposes only. Not investment advice.";
  text.push(textEl(MARGIN, y + 20, 16, GRAY, false, footerText));
  textLayers.push({ name: "Footer", text: footerText, left: MARGIN, top: y + 20, fontSize: 16, color: { r: 107, g: 114, b: 128 } });

  const height = y + 60;

  const svgOpen = `<svg width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" xmlns="http://www.w3.org/2000/svg">`;
  const bg = `<rect x="0" y="0" width="${WIDTH}" height="${height}" fill="#ffffff"/>`;

  const chromeSvg = `${svgOpen}${bg}${chrome.join("")}</svg>`;
  const fullSvg = `${svgOpen}${bg}${chrome.join("")}${text.join("")}</svg>`;

  return { width: WIDTH, height, chromeSvg, fullSvg, textLayers, mascotBox };
}

// ============ CAROUSEL (multi-slide Instagram post) ============

export interface CarouselSlide {
  name: string;
  width: number;
  height: number;
  chromeSvg: string;
  textLayers: DigestTextLayer[];
  mascotBox?: { x: number; y: number; w: number; h: number };
}

// Instagram crops every carousel slide to match the first slide's aspect ratio,
// so all slides share the same portrait size used by the approved digest design.
const SLIDE_W = 1080;
const SLIDE_H = 1328;
const SLIDE_MARGIN = 50;
const SLIDE_CONTENT_W = SLIDE_W - SLIDE_MARGIN * 2;

function slideSvgWrap(chrome: string[]): string {
  return `<svg width="${SLIDE_W}" height="${SLIDE_H}" viewBox="0 0 ${SLIDE_W} ${SLIDE_H}" xmlns="http://www.w3.org/2000/svg">${chrome.join("")}</svg>`;
}

function slideBg(): string {
  return `<rect x="0" y="0" width="${SLIDE_W}" height="${SLIDE_H}" fill="#ffffff"/>`;
}

function buildCoverSlide(topic: string, dateLabel: string, weekdayLabel: string, storyCount: number): CarouselSlide {
  const chrome: string[] = [`<rect x="0" y="0" width="${SLIDE_W}" height="${SLIDE_H}" fill="${ACCENT}"/>`];
  chrome.push(`<rect x="0" y="${SLIDE_H - 12}" width="${SLIDE_W}" height="12" fill="${ACCENT_DARK}"/>`);
  chrome.push(`<circle cx="${SLIDE_W - 60}" cy="60" r="140" fill="${ACCENT_DARK}" opacity="0.35"/>`);
  chrome.push(`<circle cx="60" cy="${SLIDE_H - 60}" r="110" fill="${ACCENT_DARK}" opacity="0.25"/>`);

  const textLayers: DigestTextLayer[] = [
    { name: "Title", text: "AI DAILY", left: 70, top: 150, fontSize: 76, bold: true, color: { r: 255, g: 255, b: 255 } },
    {
      name: "Date",
      text: `${dateLabel} · ${weekdayLabel}`,
      left: 70,
      top: 210,
      fontSize: 28,
      color: { r: 219, g: 234, b: 254 },
    },
    {
      name: "Header Tagline",
      text: `${storyCount} top ${topic} stories today`,
      left: 70,
      top: 260,
      fontSize: 30,
      bold: true,
      color: { r: 255, g: 255, b: 255 },
    },
    {
      name: "Swipe CTA",
      text: "Swipe for today's stories →",
      left: 70,
      top: SLIDE_H - 130,
      fontSize: 36,
      bold: true,
      color: { r: 255, g: 255, b: 255 },
    },
  ];

  const mascotSize = 420;
  const mascotBox = { x: (SLIDE_W - mascotSize) / 2, y: (SLIDE_H - mascotSize) / 2 + 40, w: mascotSize, h: mascotSize };

  return { name: "Cover", width: SLIDE_W, height: SLIDE_H, chromeSvg: slideSvgWrap(chrome), textLayers, mascotBox };
}

function measureCardHeight(item: DigestItem, textWidth: number): number {
  const headlineLines = wrapLines(item.headline, textWidth, 26).slice(0, 2);
  const summaryLines = wrapLines(item.summary, textWidth, 20).slice(0, 2);
  return 34 + headlineLines.length * 32 + summaryLines.length * 25 + 36 + 20;
}

/**
 * Uses at most five stories per slide and distributes them evenly across all
 * pages. For example: 10 => 5+5, 8 => 4+4, 12 => 4+4+4.
 */
function paginateItems(items: DigestItem[]): DigestItem[][] {
  const maxItemsPerPage = 5;
  const pageCount = Math.ceil(items.length / maxItemsPerPage);
  if (pageCount === 0) return [];

  const pages: DigestItem[][] = [];
  const baseSize = Math.floor(items.length / pageCount);
  const extra = items.length % pageCount;
  let offset = 0;

  for (let page = 0; page < pageCount; page++) {
    const size = baseSize + (page < extra ? 1 : 0);
    pages.push(items.slice(offset, offset + size));
    offset += size;
  }

  return pages;
}

function buildStorySlide(
  items: DigestItem[],
  startIndex: number,
  topic: string,
  pageNum: number,
  totalPages: number
): CarouselSlide {
  const chrome: string[] = [slideBg()];
  const textLayers: DigestTextLayer[] = [];

  const headerH = 100;
  chrome.push(`<rect x="0" y="0" width="${SLIDE_W}" height="${headerH}" fill="${ACCENT}"/>`);

  const sectionLabel = `LATEST ${topic.toUpperCase()} NEWS`;
  textLayers.push({ name: "Section Label", text: sectionLabel, left: SLIDE_MARGIN - 20, top: 63, fontSize: 24, bold: true, color: { r: 255, g: 255, b: 255 } });
  textLayers.push({ name: "Page Indicator", text: `${pageNum} / ${totalPages}`, left: SLIDE_W - 130, top: 63, fontSize: 20, color: { r: 219, g: 234, b: 254 } });

  const badgeR = 26;
  const textLeft = SLIDE_MARGIN + badgeR * 2 + 24;
  const textWidth = SLIDE_CONTENT_W - (badgeR * 2 + 24);

  // Cards get a little extra breathing room when there's slack, but the gap is
  // capped — otherwise a handful of short items get stretched into large internal
  // gaps instead of just leaving a modest, normal-looking margin at the bottom.
  const MAX_GAP = 34;
  const cardHeights = items.map((item) => measureCardHeight(item, textWidth));
  const totalCardsH = cardHeights.reduce((a, b) => a + b, 0);
  const bottomMargin = 50;
  const available = SLIDE_H - headerH - 40 - bottomMargin;
  const gap = items.length > 1 ? Math.min(MAX_GAP, Math.max(22, (available - totalCardsH) / (items.length - 1))) : 22;
  const extraTop = Math.min(60, Math.max(0, (available - totalCardsH - gap * Math.max(0, items.length - 1)) / 2));

  let y = headerH + 40 + extraTop;

  items.forEach((item, i) => {
    const globalIndex = startIndex + i + 1;
    const cardTop = y;
    const badgeCx = SLIDE_MARGIN + badgeR + 4;
    const badgeCy = cardTop + 46;

    const headlineLines = wrapLines(item.headline, textWidth, 26).slice(0, 2);
    const summaryLines = wrapLines(item.summary, textWidth, 20).slice(0, 2);
    const cardH = cardHeights[i];

    chrome.push(
      `<rect x="${SLIDE_MARGIN}" y="${cardTop}" width="${SLIDE_CONTENT_W}" height="${cardH}" rx="14" fill="${LIGHT_BG}" stroke="${CARD_BORDER}" stroke-width="1.5"/>`
    );
    chrome.push(`<circle cx="${badgeCx}" cy="${badgeCy}" r="${badgeR}" fill="${ACCENT}"/>`);
    chrome.push(
      `<text x="${badgeCx}" y="${badgeCy + 9}" font-size="24" font-family="Arial, sans-serif" font-weight="bold" fill="#ffffff" text-anchor="middle">${globalIndex}</text>`
    );

    let ty = cardTop + 42;
    textLayers.push({ name: `Item ${globalIndex} Headline`, text: headlineLines.join("\r"), left: textLeft, top: ty, fontSize: 26, bold: true, color: { r: 17, g: 24, b: 39 } });
    ty += headlineLines.length * 32;

    textLayers.push({ name: `Item ${globalIndex} Summary`, text: summaryLines.join("\r"), left: textLeft, top: ty, fontSize: 20, color: { r: 107, g: 114, b: 128 } });
    ty += summaryLines.length * 25 + 8;

    textLayers.push({ name: `Item ${globalIndex} Source`, text: `Source: ${item.source}`, left: textLeft, top: ty, fontSize: 17, color: { r: 29, g: 78, b: 216 } });

    y = cardTop + cardH + gap;
  });

  return { name: `Stories ${pageNum}`, width: SLIDE_W, height: SLIDE_H, chromeSvg: slideSvgWrap(chrome), textLayers };
}

function buildInsightsSlide(insights: string[], topic: string): CarouselSlide {
  const chrome: string[] = [slideBg()];
  const textLayers: DigestTextLayer[] = [];

  const headerH = 100;
  chrome.push(`<rect x="0" y="0" width="${SLIDE_W}" height="${headerH}" fill="${ACCENT_DARK}"/>`);
  textLayers.push({ name: "Insights Label", text: "TREND INSIGHTS", left: SLIDE_MARGIN - 20, top: 63, fontSize: 26, bold: true, color: { r: 255, g: 255, b: 255 } });

  const letters = "ABCDEFGH";

  // Insight cards use a bigger font and more generous spacing than the story
  // cards (there are usually only 2-3 of them) so the slide reads as intentional,
  // not sparse.
  const fontSize = insights.length <= 2 ? 30 : 24;
  const lineH = fontSize + 12;
  const wrappedInsights = insights.map((insight) => wrapLines(insight, SLIDE_CONTENT_W - 100, fontSize).slice(0, 5));
  const cardHeights = wrappedInsights.map((lines) => lines.length * lineH + 44);
  const totalCardsH = cardHeights.reduce((a, b) => a + b, 0);

  const bottomBlockH = 100; // follow CTA + footer
  const available = SLIDE_H - headerH - 50 - bottomBlockH - 40;
  const MAX_GAP = 36;
  const gap = insights.length > 1 ? Math.min(MAX_GAP, Math.max(24, (available - totalCardsH) / (insights.length - 1))) : 24;
  const extraTop = Math.min(50, Math.max(0, (available - totalCardsH - gap * Math.max(0, insights.length - 1)) / 2));

  let y = headerH + 50 + extraTop;

  wrappedInsights.forEach((lines, i) => {
    const cardH = cardHeights[i];
    chrome.push(
      `<rect x="${SLIDE_MARGIN}" y="${y}" width="${SLIDE_CONTENT_W}" height="${cardH}" rx="14" fill="${LIGHT_BG}" stroke="${CARD_BORDER}" stroke-width="1.5"/>`
    );

    textLayers.push({ name: `Insight ${letters[i]}`, text: lines.join("\r"), left: SLIDE_MARGIN + 70, top: y + cardH / 2 - ((lines.length - 1) * lineH) / 2 - fontSize * 0.3, fontSize, color: { r: 17, g: 24, b: 39 } });
    chrome.push(
      `<text x="${SLIDE_MARGIN + 24}" y="${y + cardH / 2 + fontSize * 0.35}" font-size="${fontSize}" font-family="Arial, sans-serif" font-weight="bold" fill="${ACCENT}">${letters[i]}.</text>`
    );

    y += cardH + gap;
  });

  // Follow the last card with a fixed margin (not pinned to the slide bottom) so any
  // leftover slack ends up as a normal trailing margin below the footer, not a gap
  // in the middle of the content.
  y += 30;
  textLayers.push({
    name: "Follow CTA",
    text: `Follow for daily ${topic} updates`,
    left: SLIDE_MARGIN,
    top: y,
    fontSize: 26,
    bold: true,
    color: { r: 29, g: 78, b: 216 },
  });
  y += 44;

  textLayers.push({
    name: "Footer",
    text: "Compiled from public sources for informational purposes only. Not investment advice.",
    left: SLIDE_MARGIN,
    top: y,
    fontSize: 16,
    color: { r: 107, g: 114, b: 128 },
  });

  return { name: "Insights", width: SLIDE_W, height: SLIDE_H, chromeSvg: slideSvgWrap(chrome), textLayers };
}

/** Builds a multi-slide Instagram carousel: a cover slide, height-filled story slides, and an insights slide. */
export function buildCarousel(opts: {
  items: DigestItem[];
  insights: string[];
  dateLabel: string;
  weekdayLabel: string;
  topic?: string;
}): { slides: CarouselSlide[] } {
  const topic = opts.topic?.trim() || "AI";
  const slides: CarouselSlide[] = [buildCoverSlide(topic, opts.dateLabel, opts.weekdayLabel, opts.items.length)];

  const pages = paginateItems(opts.items);
  let startIndex = 0;
  pages.forEach((pageItems, p) => {
    slides.push(buildStorySlide(pageItems, startIndex, topic, p + 1, pages.length));
    startIndex += pageItems.length;
  });

  if (opts.insights.length > 0) {
    slides.push(buildInsightsSlide(opts.insights, topic));
  }

  return { slides: slides.slice(0, 10) }; // Instagram carousels cap at 10 items
}

/** Re-renders just the text SVG layer from a (possibly edited) textLayers array, for use after in-browser edits. */
export function renderTextLayersSvg(width: number, height: number, layers: DigestTextLayer[]): string {
  const parts = layers.map((l) => {
    const color = l.color ? `rgb(${l.color.r},${l.color.g},${l.color.b})` : "#111827";
    const lines = l.text.split("\r").filter((s) => s.length > 0);
    return lines
      .map((line, i) => textEl(l.left, l.top + i * l.fontSize * 1.28, l.fontSize, color, !!l.bold, line, fontCss(l.fontFamily)))
      .join("");
  });
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join("")}</svg>`;
}
