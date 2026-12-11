/**
 * The narrow request body: exactly what Sarv's rewrite and translate buttons
 * send, checked against allow-lists. The prompt itself is built on the
 * server from these fields (native/prompts.mjs), so a client can choose a
 * task but never write the system prompt or pick a model.
 */
import { REGISTERS, STYLES, type TransformRequest } from "../../native/prompts.mjs";

export const MAX_VERSES = 5;
export const MAX_VERSE_CHARS = 300;
export const MAX_POET_CHARS = 60;

export type Checked =
  | { ok: true; request: TransformRequest }
  | { ok: false; error: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Styles the shared key serves. "custom" (a free-form instruction) is left
 * out: it would turn the shared key into a general chatbot. */
export function allowedStyle(style: unknown): style is string {
  return (
    typeof style === "string" &&
    style !== "custom" &&
    Object.hasOwn(STYLES, style)
  );
}

export function checkRequest(body: unknown, maxChars: number): Checked {
  if (!isObject(body)) return { ok: false, error: "invalid_request" };
  const { operation, text, style, register, targetLanguage, englishInLatin } =
    body;
  if (typeof text !== "string" || !text.trim())
    return { ok: false, error: "empty_text" };
  if (text.length > maxChars) return { ok: false, error: "too_long" };
  if (
    register !== undefined &&
    !(typeof register === "string" && REGISTERS.includes(register))
  )
    return { ok: false, error: "invalid_request" };
  if (englishInLatin !== undefined && typeof englishInLatin !== "boolean")
    return { ok: false, error: "invalid_request" };
  if (body.instruction !== undefined)
    return { ok: false, error: "invalid_request" };
  const common = {
    text,
    ...(register ? { register: register as TransformRequest["register"] } : {}),
    ...(englishInLatin ? { englishInLatin: true } : {}),
  };
  if (operation === "translate") {
    if (targetLanguage !== "en" && targetLanguage !== "fa")
      return { ok: false, error: "invalid_request" };
    return {
      ok: true,
      request: { operation: "translate", targetLanguage, ...common },
    };
  }
  if (operation !== "rewrite" || !allowedStyle(style))
    return { ok: false, error: "invalid_request" };
  const request: TransformRequest = { operation: "rewrite", style, ...common };
  if (body.verses !== undefined) {
    const verses = body.verses;
    if (
      style !== "poetic" ||
      !Array.isArray(verses) ||
      verses.length > MAX_VERSES ||
      !verses.every(
        (verse) =>
          isObject(verse) &&
          typeof verse.text === "string" &&
          typeof verse.poet === "string" &&
          verse.text.length <= MAX_VERSE_CHARS &&
          verse.poet.length <= MAX_POET_CHARS,
      )
    )
      return { ok: false, error: "invalid_request" };
    // Only the couplet and the poet reach the prompt.
    request.verses = verses.map((verse: { text: string; poet: string }) => ({
      text: verse.text,
      poet: verse.poet,
      source: "",
      url: "",
    }));
  }
  return { ok: true, request };
}
