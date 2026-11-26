import { ensureOffscreen } from "./offscreen";
import type { EngineOptions } from "./engine";
import type { LtLanguage } from "./lt-engine";

/** Check Persian text with the bundled engine in the offscreen worker. */
export async function checkLocal(
  language: LtLanguage,
  text: string,
  options: EngineOptions,
) {
  await ensureOffscreen();
  return chrome.runtime.sendMessage({
    target: "grammar-offscreen",
    language,
    text,
    options: {
      dictionary: options.dictionary,
      categories: options.categories,
      persianRegister: options.persianRegister,
      englishInLatin: options.englishInLatin,
    },
  });
}
