import { proseMask } from "./prose";
/** Languages Sarv translates between. It checks Persian only. */
export type WritingLanguage = "en" | "fa";
const arabicScript = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/gu;
const latinScript = /[A-Za-z\u00C0-\u024F]/gu;
/** Script majority, locally: which way an automatic translation should go.
 * Persian text with English words in it still counts as Persian. */
export function detectLanguage(text: string): WritingLanguage {
  const prose = proseMask(text).slice(0, 6000);
  const persian = prose.match(arabicScript)?.length ?? 0;
  const latin = prose.match(latinScript)?.length ?? 0;
  return persian > latin ? "fa" : "en";
}
