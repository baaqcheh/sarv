export interface TransformRequest {
  operation: "rewrite" | "translate";
  text: string;
  style?: string;
  instruction?: string;
  targetLanguage?: "en" | "fa";
  register?: "auto" | "formal" | "casual";
  /** Write English words Persian has not adopted in English letters. */
  englishInLatin?: boolean;
  /** Real couplets from Ganjoor for the poetic tone. */
  verses?: Verse[];
}
export interface Verse {
  text: string;
  poet: string;
  source: string;
  url: string;
}
export const LANGUAGE_NAMES: Record<"en" | "fa", string>;
export const SYSTEM_PROMPT: string;
export const API_SYSTEM_PROMPT: string;
export const STYLES: Record<string, string>;
export const REGISTERS: string[];
export function registerInstruction(request: TransformRequest): string;
export function transformationInstruction(request: TransformRequest): string;
export function userPrompt(
  request: TransformRequest,
  output?: "json" | "text",
): string;
export function cleanReply(reply: string, source: string): string;
