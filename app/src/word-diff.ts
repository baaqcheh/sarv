/**
 * What a rewrite changed, word by word: the words it kept, the ones it took
 * out and the ones it put in, in reading order. For the rewrite sheet,
 * which shows the change before it is put in place.
 */
export type DiffPart = { kind: "same" | "added" | "removed"; text: string };

/** Above this many words on either side, the diff is not worth its cost:
 * the whole text shows as new. */
const LIMIT = 1500;

/** Words with the space after each, so joining them gives the text back. */
function tokens(text: string) {
  return text.match(/\s*\S+\s*|\s+/gu) ?? [];
}

const bare = (token: string) => token.trim();

export function wordDiff(before: string, after: string): DiffPart[] {
  const a = tokens(before);
  const b = tokens(after);
  if (a.length > LIMIT || b.length > LIMIT || !a.length)
    return after ? [{ kind: "added", text: after }] : [];
  // Longest common subsequence of the words, spaces aside.
  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = new Uint16Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i * cols + j] =
        bare(a[i]) === bare(b[j])
          ? table[(i + 1) * cols + j + 1] + 1
          : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
  const parts: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = parts[parts.length - 1];
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (bare(a[i]) === bare(b[j])) {
      // The new text's spacing wins: it is what will be put in.
      push("same", b[j]);
      i++;
      j++;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1])
      push("removed", a[i++]);
    else push("added", b[j++]);
  }
  while (i < a.length) push("removed", a[i++]);
  while (j < b.length) push("added", b[j++]);
  return parts;
}

/** How much of the new text is new, 0–1: a rough measure for the sheet. */
export function changedShare(parts: DiffPart[]) {
  let added = 0;
  let all = 0;
  for (const part of parts) {
    if (part.kind === "removed") continue;
    const words = part.text.trim() ? part.text.trim().split(/\s+/u).length : 0;
    all += words;
    if (part.kind === "added") added += words;
  }
  return all ? added / all : 0;
}
