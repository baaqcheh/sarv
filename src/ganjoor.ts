import type { Verse } from "../native/prompts.mjs";

/**
 * Real couplets from Ganjoor (ganjoor.net), the open library of classical
 * Persian poetry, for the poetic rewrite tone. Models misquote poems and
 * credit made-up lines to Hafez or Saadi; with real couplets in the prompt
 * they can quote one exactly or none. Only a few key words of the text are
 * sent to Ganjoor, and only when the user asks for a poetic rewrite.
 */
const API = "https://api.ganjoor.net/api/ganjoor/poems/search";

/** Words too common to find a fitting poem. */
const STOPWORDS = new Set(
  `این آن که را با از به در بر برای تا هم یا اما اگر چون چه چرا کجا وقتی
  من تو او ما شما آنها ایشان خود همه هر هیچ یک دو بسیار خیلی بیشتر کمی
  است هست نیست بود بودم شد شده شود کرد کرده کند کنم کنیم داشت دارد دارم
  باید شاید هنوز دیگر دیگه همین همان چیز کار روز امروز فردا دیروز حالا
  خواهم خواهد بعد قبل پیش پس سلام ممنون لطفاً لطفا`.split(/\s+/),
);

/** The content words most worth searching for: long, not verbs, not common. */
export function keywords(text: string, count = 3): string[] {
  const words = (text.match(/[؀-ۿ‌]+/g) ?? [])
    .map((word) =>
      word
        .replace(/^‌+|‌+$/g, "")
        // Plural and possessive endings: گل‌ها → گل، دلم → دل is too risky.
        .replace(/‌(?:ها|های|هایی|ای|ی)$/, ""),
    )
    .filter(
      (word) =>
        Array.from(word).length >= 3 &&
        !STOPWORDS.has(word) &&
        // Continuous verbs (می‌روم، نمی‌دانم) rarely find a fitting poem.
        !/^ن?می/.test(word) &&
        !word.includes("‌"),
    );
  return [...new Set(words)]
    .sort((a, b) => Array.from(b).length - Array.from(a).length)
    .slice(0, count);
}

interface Poem {
  fullTitle?: string;
  fullUrl?: string;
  plainText?: string;
}

/** The couplet (two half-lines) of a poem that contains the word. */
export function coupletWith(poem: Poem, word: string): Verse | null {
  const lines = String(poem.plainText ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const index = lines.findIndex((line) => line.includes(word));
  if (index < 0) return null;
  const start = index - (index % 2);
  const text = lines.slice(start, start + 2).join(" / ");
  if (!text || text.length > 220) return null;
  const [poet, ...rest] = String(poem.fullTitle ?? "").split(" » ");
  return {
    text,
    poet: poet.trim(),
    source: rest.join(" » ").trim(),
    url: poem.fullUrl ? `https://ganjoor.net${poem.fullUrl}` : "",
  };
}

/** Poets readers know best (Ganjoor ids): Hafez, Saadi, Rumi, Parvin
 * E'tesami. Searching all poets returns the earliest first, mostly Rudaki. */
const POETS = [2, 7, 5, 8];

/** Up to six couplets that share a key word with the text; none on any failure. */
export async function findVerses(
  text: string,
  signal?: AbortSignal,
): Promise<Verse[]> {
  const searches = keywords(text, 2).flatMap((word) =>
    POETS.map((poet) => ({ word, poet })),
  );
  const found = await Promise.all(
    searches.map(async ({ word, poet }) => {
      try {
        const url = `${API}?term=${encodeURIComponent(word)}&poetId=${poet}&PageNumber=1&PageSize=2`;
        const response = await fetch(url, {
          signal: AbortSignal.any([
            AbortSignal.timeout(5000),
            ...(signal ? [signal] : []),
          ]),
          credentials: "omit",
        });
        if (!response.ok) return null;
        const poems = (await response.json()) as Poem[];
        for (const poem of poems) {
          const verse = coupletWith(poem, word);
          if (verse) return verse;
        }
        return null;
      } catch {
        return null;
      }
    }),
  );
  const seen = new Set<string>();
  return found
    .filter(
      (verse): verse is Verse =>
        !!verse && !seen.has(verse.text) && !!seen.add(verse.text),
    )
    .slice(0, 6);
}
