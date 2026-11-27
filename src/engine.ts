/** Shared shapes for checking results. Every range uses JavaScript/DOM
 * UTF-16 offsets, including text with emoji. */
export type Category = "correctness" | "clarity" | "engagement" | "delivery";

export interface Issue {
  id: string;
  ruleId: string;
  offset: number;
  length: number;
  original: string;
  replacements: string[];
  message: string;
  shortMessage: string;
  category: Category;
  kind: "spelling" | "grammar" | "style";
  /** Sure enough to fix as the writer types, if they turned that on. Only
   * spelling slips with one clear fix get it, never a real word. */
  autoFix?: boolean;
}

export interface EngineOptions {
  dictionary?: string[];
  categories?: Partial<Record<Category, boolean>>;
  /** Formal or colloquial Persian; auto follows the text's own register. */
  persianRegister?: "auto" | "formal" | "casual";
  /** Offer English spelling for English words Persian has not adopted. */
  englishInLatin?: boolean;
}
