import type { Issue } from "./engine";

/**
 * Fixing as the writer types: which sure fixes (Issue.autoFix) to make now.
 * Only words the writer has just typed and finished with a space or a mark
 * are changed; text that was already there, pasted or dictated is left to
 * the cards. The page applies the fixes; this module only decides.
 */

/** The stretch of the text the writer has typed in one go, as offsets. */
export interface TypedSpan {
  from: number;
  to: number;
}

/**
 * The typed stretch after one input event. `before` and `after` are the
 * caret's offsets around the event, or null when there was a selection.
 * Typing continues the stretch; Backspace shortens it; anything else (paste,
 * drop, dictation, undo, typing somewhere else) ends it.
 */
export function followTyping(
  span: TypedSpan | null,
  inputType: string,
  before: number | null,
  after: number | null,
): TypedSpan | null {
  if (before === null || after === null) return null;
  if (
    inputType === "insertText" ||
    inputType === "insertCompositionText" ||
    inputType === "insertLineBreak" ||
    inputType === "insertParagraph"
  ) {
    if (after <= before) return null;
    return span && span.to === before
      ? { from: span.from, to: after }
      : { from: before, to: after };
  }
  if (inputType === "deleteContentBackward" && span && before === span.to)
    return after >= span.from ? { from: span.from, to: after } : null;
  return null;
}

/** A word is finished by a space, a new line or a punctuation mark. */
const FINISHED = /[\s\p{P}]/u;

/**
 * The fixes to make in `text` now: sure fixes of words typed in `span` and
 * finished before the caret, which the writer has not changed back before.
 * Last first, so earlier offsets stay valid as each one is made.
 */
export function fixesToMake(
  text: string,
  issues: Issue[],
  span: TypedSpan | null,
  caret: number | null,
  refused: ReadonlySet<string>,
): Issue[] {
  if (!span || caret === null) return [];
  return issues
    .filter((issue) => {
      const end = issue.offset + issue.length;
      const fix = issue.replacements[0];
      return (
        issue.autoFix &&
        fix !== undefined &&
        fix !== issue.original &&
        issue.offset >= span.from &&
        end < span.to &&
        end < caret &&
        FINISHED.test(text[end]) &&
        text.slice(issue.offset, end) === issue.original &&
        !refused.has(issue.original)
      );
    })
    .sort((a, b) => b.offset - a.offset);
}

/** A fix Dast made, offered back as a card until the text around it changes. */
export interface MadeFix {
  offset: number;
  /** What the writer typed. */
  original: string;
  /** What Dast wrote instead. */
  replacement: string;
}

/** Cards for the fixes still in place, so each can be changed back. */
export function madeFixCards(text: string, made: MadeFix[]): Issue[] {
  return made
    .filter(
      (fix) =>
        text.slice(fix.offset, fix.offset + fix.replacement.length) ===
        fix.replacement,
    )
    .map(madeFixCard);
}

/** The card for one fix: accepting it changes the word back. */
export function madeFixCard(fix: MadeFix): Issue {
  return {
    id: `fa-fixed:${fix.offset}:${fix.replacement}`,
    ruleId: "fa-fixed",
    offset: fix.offset,
    length: fix.replacement.length,
    original: fix.replacement,
    replacements: [fix.original],
    message: `«دست» «${fix.original}» را به «${fix.replacement}» تغییر داد. اگر همان «${fix.original}» درست بود، برش گردانید.`,
    shortMessage: "درست شد",
    category: "correctness",
    kind: "spelling",
  };
}
