import type { ImageSize } from "./fal.js";

export type DesignFormat = "app" | "poster" | "wechat";

interface FractionalPos {
  left: number;
  top: number;
  fontSize: number;
  color?: { r: number; g: number; b: number };
}

export interface TextScrim {
  left: number;
  top: number;
  width: number;
  height: number;
  color: { r: number; g: number; b: number; a: number };
}

export interface FormatConfig {
  label: string;
  imageSize: ImageSize;
  noTextPrompt: string;
  withTextPrompt: string;
  headline: FractionalPos;
  subtitle: FractionalPos;
  ctaUseButtonDetection: boolean;
  ctaFallback: FractionalPos;
  textScrim?: TextScrim;
}

export const FORMATS: Record<DesignFormat, FormatConfig> = {
  app: {
    label: "App / product UI mockup",
    imageSize: "square_hd",
    noTextPrompt:
      "Render concrete UI structure — icons, illustration, a clear rounded rectangle button shape, layout blocks — but absolutely NO text, words, letters, numbers, or typography anywhere in the image. Leave label areas as plain empty shapes; the text will be added separately.",
    withTextPrompt:
      "Render concrete, realistic on-screen content (headline text, supporting copy, buttons, icons, or other UI elements as appropriate) — do not leave the design blank or empty.",
    headline: { left: 0.1, top: 0.4, fontSize: 0.06 },
    subtitle: { left: 0.1, top: 0.48, fontSize: 0.026 },
    ctaUseButtonDetection: true,
    ctaFallback: { left: 0.3, top: 0.87, fontSize: 0.032 },
  },
  poster: {
    label: "Poster",
    imageSize: { width: 1024, height: 1536 },
    noTextPrompt:
      "Professional poster design, full-bleed graphic illustration, bold standalone visual composition, print/social poster layout. Absolutely NO phone, tablet, laptop, browser window, or any device mockup — this is flat poster artwork, not a UI screen. Render concrete graphic elements (illustration, background art, decorative shapes, color blocks) but absolutely NO text, words, letters, numbers, or typography anywhere — the headline and copy will be added separately.",
    withTextPrompt:
      "Professional poster design, full-bleed graphic illustration, bold standalone visual composition, print/social poster layout, with a bold headline treatment and supporting copy rendered directly in the artwork. Absolutely NO phone, tablet, or device mockup — this is flat poster artwork, not a UI screen.",
    headline: { left: 0.08, top: 0.1, fontSize: 0.085, color: { r: 255, g: 255, b: 255 } },
    subtitle: { left: 0.08, top: 0.21, fontSize: 0.034, color: { r: 255, g: 255, b: 255 } },
    ctaUseButtonDetection: false,
    ctaFallback: { left: 0.08, top: 0.9, fontSize: 0.026, color: { r: 255, g: 255, b: 255 } },
    textScrim: { left: 0.04, top: 0.06, width: 0.92, height: 0.23, color: { r: 10, g: 15, b: 30, a: 140 } },
  },
  wechat: {
    label: "WeChat official account cover (公众号封面图)",
    imageSize: { width: 1200, height: 500 },
    noTextPrompt:
      "WeChat official account article cover image (公众号封面图), clean modern editorial graphic design, bold banner-style composition, landscape social media cover art. Absolutely NO phone, tablet, laptop, browser window, or any device mockup — this is flat cover artwork, not a UI screen. Render concrete graphic elements (illustration, background art, gradient or color-block layout) but absolutely NO text, words, letters, numbers, or typography anywhere — the headline will be added separately.",
    withTextPrompt:
      "WeChat official account article cover image (公众号封面图), clean modern editorial graphic design, bold banner-style composition, landscape social media cover art, with a bold headline treatment rendered directly in the artwork. Absolutely NO phone, tablet, or device mockup — this is flat cover artwork, not a UI screen.",
    headline: { left: 0.06, top: 0.28, fontSize: 0.16, color: { r: 255, g: 255, b: 255 } },
    subtitle: { left: 0.06, top: 0.68, fontSize: 0.06, color: { r: 255, g: 255, b: 255 } },
    ctaUseButtonDetection: false,
    ctaFallback: { left: 0.55, top: 0.82, fontSize: 0.05, color: { r: 255, g: 255, b: 255 } },
    textScrim: { left: 0.03, top: 0.15, width: 0.94, height: 0.75, color: { r: 10, g: 15, b: 30, a: 140 } },
  },
};
