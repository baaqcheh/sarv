import { proseMask } from "./prose";
export type WritingLanguage = "en" | "fa";
export type LanguageMode = "auto" | WritingLanguage;
const arabicScript = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/gu;
const latinScript = /[A-Za-zÀ-ɏ]/gu;
/** Script majority, locally. English and Persian never share an alphabet, so
 * counting letters is more reliable than n-grams on short or mixed text. */
export function detectLanguage(
  text: string,
  mode: LanguageMode = "auto",
): WritingLanguage {
  if (mode === "en" || mode === "fa") return mode;
  const prose = proseMask(text).slice(0, 6000);
  const persian = prose.match(arabicScript)?.length ?? 0;
  const latin = prose.match(latinScript)?.length ?? 0;
  return persian > latin ? "fa" : "en";
}
