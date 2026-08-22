export interface FontDef {
  label: string;
  css: string;
  psdRegular: string;
  psdBold: string;
}

export const FONT_FAMILIES: Record<string, FontDef> = {
  arial: { label: "Arial", css: "Arial, Helvetica, sans-serif", psdRegular: "ArialMT", psdBold: "Arial-BoldMT" },
  georgia: { label: "Georgia", css: "Georgia, 'Times New Roman', serif", psdRegular: "Georgia", psdBold: "Georgia-Bold" },
  courier: { label: "Courier New", css: "'Courier New', Courier, monospace", psdRegular: "CourierNewPSMT", psdBold: "CourierNewPS-BoldMT" },
  times: { label: "Times New Roman", css: "'Times New Roman', Times, serif", psdRegular: "TimesNewRomanPSMT", psdBold: "TimesNewRomanPS-BoldMT" },
  verdana: { label: "Verdana", css: "Verdana, Geneva, sans-serif", psdRegular: "Verdana", psdBold: "Verdana-Bold" },
};

export const DEFAULT_FONT_KEY = "arial";

export function fontCss(key: string | undefined): string {
  return (FONT_FAMILIES[key ?? DEFAULT_FONT_KEY] ?? FONT_FAMILIES[DEFAULT_FONT_KEY]).css;
}

export function fontPsdName(key: string | undefined, bold: boolean): string {
  const def = FONT_FAMILIES[key ?? DEFAULT_FONT_KEY] ?? FONT_FAMILIES[DEFAULT_FONT_KEY];
  return bold ? def.psdBold : def.psdRegular;
}
