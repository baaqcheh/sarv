/**
 * Typefaces for Dast's interface. All are free (SIL Open Font License),
 * cover Persian fully, half-space included, and carry matching Latin
 * letters, so names like API or GitHub do not fall back to another font.
 * Each one was compared on prose from twelve domains (bench/domains) at the
 * assistant's 12–13px and at 16px reading size.
 */
export type FontId =
  | "estedad"
  | "vazirmatn"
  | "ibmplex"
  | "dastkhat"
  | "shabnam"
  | "parastoo"
  | "naskh"
  | "system";

export interface FontChoice {
  id: FontId;
  /** Family name Dast registers it under; "Dast " keeps clear of page fonts. */
  family: string;
  /** woff2 files in fonts/, by weight ("100 900" for variable fonts). */
  files: [file: string, weight: string][];
}

export const FONTS: FontChoice[] = [
  // Default: designed for Persian screens, distinct, clear at small sizes.
  {
    id: "estedad",
    family: "Dast Estedad",
    files: [["Estedad.woff2", "100 900"]],
  },
  {
    id: "vazirmatn",
    family: "Dast Vazirmatn",
    files: [["Vazirmatn.woff2", "100 900"]],
  },
  {
    id: "ibmplex",
    family: "Dast IBM Plex",
    files: [
      ["IBMPlexSansArabic-Regular.woff2", "400"],
      ["IBMPlexSansArabic-Bold.woff2", "700"],
    ],
  },
  {
    id: "dastkhat",
    family: "Dast Dastkhat",
    files: [["Dastkhat-Variable.woff2", "100 900"]],
  },
  {
    id: "shabnam",
    family: "Dast Shabnam",
    files: [
      ["Shabnam.woff2", "400"],
      ["Shabnam-Bold.woff2", "700"],
    ],
  },
  {
    id: "parastoo",
    family: "Dast Parastoo",
    files: [
      ["Parastoo.woff2", "400"],
      ["Parastoo-Bold.woff2", "700"],
    ],
  },
  {
    id: "naskh",
    family: "Dast Naskh",
    files: [["NotoNaskhArabic.woff2", "400 700"]],
  },
  { id: "system", family: "", files: [] },
];

export const DEFAULT_FONT: FontId = "estedad";
const FALLBACK = `Vazirmatn,"Segoe UI",Tahoma,"Geeza Pro",sans-serif`;

export function fontChoice(id: string | undefined): FontChoice {
  return FONTS.find((font) => font.id === id) ?? FONTS[0];
}

/** The CSS font-family value for a choice. */
export function fontStack(id: string | undefined): string {
  const { family } = fontChoice(id);
  return family ? `"${family}",${FALLBACK}` : `system-ui,${FALLBACK}`;
}

/** @font-face rules for extension pages, where fonts/ is a relative path. */
export function fontFaces(base = "fonts/"): string {
  return FONTS.flatMap(({ family, files }) =>
    files.map(
      ([file, weight]) =>
        `@font-face{font-family:"${family}";src:url("${base}${file}") format("woff2");font-weight:${weight};font-style:normal;font-display:swap}`,
    ),
  ).join("\n");
}

const loaded = new Set<FontId>();
/**
 * Registers a choice on this document from the font bytes, not a URL, so a
 * web page's font policy cannot block it. Used by the in-page assistant.
 */
export async function loadFont(id: FontId, url: (file: string) => string) {
  const choice = fontChoice(id);
  if (loaded.has(choice.id) || !choice.files.length) return;
  loaded.add(choice.id);
  await Promise.all(
    choice.files.map(async ([file, weight]) => {
      const data = await (await fetch(url(`fonts/${file}`))).arrayBuffer();
      const face = new FontFace(choice.family, data, {
        weight,
        display: "swap",
      });
      document.fonts.add(face);
      await face.load();
    }),
  ).catch(() => loaded.delete(choice.id));
}
