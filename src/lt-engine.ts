import init, { LtEngine } from "lingotweaker-wasm";
import type { EngineOptions, Issue } from "./engine";
import { proseMask } from "./prose";
import { normalizePersian, persianIssues } from "./persian";
import {
  colloquialWordCount,
  createPersianSpeller,
  persianSpellingIssues,
  type PersianDictionary,
} from "./persian-spelling";
import { detectPersianRegister, useDictionary } from "./persian-register";

/** The register rules ask the dictionary whether a generated form is a word. */
function withDictionary<T extends { known(word: string): boolean }>(
  speller: T,
) {
  useDictionary((word) => speller.known(word));
  return speller;
}

/** Languages checked by the bundled LingoTweaker engine; English uses Harper. */
export type LtLanguage = "fa";

const locales: Record<LtLanguage, string> = { fa: "fa-IR" };
const names: Record<LtLanguage, string> = { fa: "Persian" };

let initializing: ReturnType<typeof init> | undefined;
function initializeWasm(wasm: ArrayBuffer) {
  // The bindings share one global WASM instance. Concurrent initialization
  // would replace its memory and invalidate engines created by the first call.
  return (initializing ??= init({ module_or_path: wasm }).catch((error) => {
    initializing = undefined;
    throw error;
  }));
}

/** LingoTweaker reports UTF-8 byte ranges; editors use UTF-16 code units. */
export function ltByteMatches(text: string, matches: any[]): any[] {
  const offsets = new Map<number, number>([[0, 0]]);
  let bytes = 0;
  let units = 0;
  for (const character of text) {
    const point = character.codePointAt(0)!;
    bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
    units += character.length;
    offsets.set(bytes, units);
  }
  return matches.flatMap((match) => {
    const start = offsets.get(match.range?.start);
    const end = offsets.get(match.range?.end);
    if (start === undefined || end === undefined || end < start) return [];
    return [
      {
        offset: start,
        length: end - start,
        message: match.message,
        shortMessage: match.short_message,
        replacements: match.suggestions,
        rule: { id: match.rule_id, issueType: match.issue_type?.toLowerCase() },
      },
    ];
  });
}

export function createLtChecker(
  language: LtLanguage,
  loadAssets: () => Promise<{
    wasm: ArrayBuffer;
    pack: Uint8Array;
    /** The engine's Persian rules have no spelling; Hunspell supplies it. */
    dictionary?: PersianDictionary;
  }>,
) {
  let loading:
    | Promise<{
        instance: LtEngine;
        speller?: ReturnType<typeof createPersianSpeller>;
      }>
    | undefined;
  const engine = () =>
    (loading ??= (async () => {
      const { wasm, pack, dictionary } = await loadAssets();
      await initializeWasm(wasm);
      const instance = new LtEngine(
        locales[language],
        pack,
        JSON.stringify({ today: new Date().toISOString() }),
      );
      // Never report an incomplete initialization as a successful grammar check.
      if (
        !instance.active_rule_count() ||
        JSON.parse(instance.compile_failures_json()).length
      ) {
        instance.free();
        throw new Error(
          `${names[language]} grammar rules could not be loaded.`,
        );
      }
      return {
        instance,
        speller: dictionary && withDictionary(createPersianSpeller(dictionary)),
      };
    })().catch((error) => {
      loading = undefined;
      throw error;
    }));
  return {
    async check(text: string, options: EngineOptions = {}): Promise<Issue[]> {
      if (!text.trim()) return [];
      const { instance, speller } = await engine();
      const prose = proseMask(text);
      // Arabic yeh/kaf are reported by Vira itself (see persian.ts); the engine
      // and dictionary see the Persian letters so they do not call them typos.
      const input = normalizePersian(prose);
      const result = JSON.parse(instance.check_matches_json(input));
      if (!Array.isArray(result.matches))
        throw new Error("Invalid grammar result.");
      const matches = ltByteMatches(input, result.matches);
      // Formal or colloquial: chosen in settings, or detected from the text.
      const mode = options.persianRegister ?? "auto";
      const register =
        mode !== "auto"
          ? mode
          : detectPersianRegister(
              text,
              speller ? colloquialWordCount(text, speller) : 0,
            );
      return persianIssues(
        text,
        matches,
        options,
        speller ? persianSpellingIssues(text, speller, options, register) : [],
        register,
      );
    },
  };
}
