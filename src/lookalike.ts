/**
 * Some fixes change letters that look the same on screen: Arabic «ي» and
 * Persian «ی» are identical in the middle of a word, and a half-space looks
 * like no space. The card names those letters, or the fix looks like nothing.
 */
export type LetterKey =
  | "arabicYeh"
  | "persianYeh"
  | "alefMaksura"
  | "arabicKaf"
  | "persianKaf"
  | "tehMarbuta"
  | "hehHamza"
  | "heh"
  | "zwnj"
  | "space"
  | "arabicDigit"
  | "persianDigit";
const LETTERS: Record<string, LetterKey> = {
  ي: "arabicYeh",
  ی: "persianYeh",
  ى: "alefMaksura",
  ك: "arabicKaf",
  ک: "persianKaf",
  ة: "tehMarbuta",
  ۀ: "hehHamza",
  ه: "heh",
  "‌": "zwnj",
  " ": "space",
};
function letterName(char: string): LetterKey | undefined {
  if (/[٠-٩]/.test(char)) return "arabicDigit";
  if (/[۰-۹]/.test(char)) return "persianDigit";
  return LETTERS[char];
}

/** The look-alike letters a fix swaps, as letter-name keys, or null. */
export function lookalikeChange(
  original: string,
  replacement: string,
): { from: LetterKey[]; to: LetterKey[] } | null {
  const a = Array.from(original),
    b = Array.from(replacement);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const removed = a.slice(start, a.length - end);
  const added = b.slice(start, b.length - end);
  if (!removed.length || !added.length) return null;
  const names = (chars: string[]) => {
    const found = chars.map(letterName);
    return found.every(Boolean) ? [...new Set(found as LetterKey[])] : null;
  };
  const from = names(removed),
    to = names(added);
  return from && to ? { from, to } : null;
}
