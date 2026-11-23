// Downloads the benchmark's public data into bench/data (not committed):
//   FAspell (CC BY 4.0): 5,050 real Persian misspellings and their corrections,
//     from schoolchildren and professional typists.
//   A fixed sample of Persian Wikipedia article introductions (CC BY-SA 4.0),
//     correct formal text for counting false alarms.
//
//   node bench/fetch.mjs
import { mkdir, writeFile, access } from "node:fs/promises";

const DATA = new URL("./data/", import.meta.url);
await mkdir(DATA, { recursive: true });
const exists = (name) =>
  access(new URL(name, DATA)).then(
    () => true,
    () => false,
  );
const headers = {
  "User-Agent": "vira-benchmark/0.1 (spell-checker evaluation)",
};

if (!(await exists("faspell_main.csv"))) {
  const response = await fetch(
    "https://huggingface.co/datasets/AlirezaF138/FAspell/resolve/main/faspell_main.csv",
    { headers },
  );
  if (!response.ok) throw new Error(`FAspell: ${response.status}`);
  await writeFile(new URL("faspell_main.csv", DATA), await response.text());
  console.log("saved bench/data/faspell_main.csv");
}

// Wikipedia introductions are saved once, so every run scores the same text.
const TARGET_WORDS = 25000;
if (!(await exists("wikipedia-fa.txt"))) {
  const seen = new Set();
  const paragraphs = [];
  let words = 0;
  while (words < TARGET_WORDS) {
    const url =
      "https://fa.wikipedia.org/w/api.php?action=query&format=json&generator=random" +
      "&grnnamespace=0&grnlimit=20&prop=extracts&exintro=1&explaintext=1&exlimit=20";
    const response = await fetch(url, { headers });
    if (!response.ok) throw new Error(`Wikipedia: ${response.status}`);
    const pages = Object.values((await response.json()).query?.pages ?? {});
    for (const page of pages) {
      const text = String(page.extract ?? "").trim();
      // Stubs are mostly lists of names and dates.
      if (seen.has(page.pageid) || text.split(/\s+/).length < 40) continue;
      seen.add(page.pageid);
      paragraphs.push(text.replace(/\n+/g, "\n"));
      words += text.split(/\s+/).length;
    }
  }
  await writeFile(
    new URL("wikipedia-fa.txt", DATA),
    paragraphs.join("\n\n") + "\n",
  );
  console.log(`saved bench/data/wikipedia-fa.txt (${words} words)`);
}
