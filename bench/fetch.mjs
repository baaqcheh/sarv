// Downloads the benchmark's public data into bench/data (not committed):
//   FAspell (CC BY 4.0): 5,050 real Persian misspellings and their corrections,
//     from schoolchildren and professional typists.
//   PerSpellData (MIT; Oji et al., NSURL 2021): Persian sentences with
//     spelling mistakes and their corrections, formal and informal. Its test
//     set, and 200 sentences from each of its real-word sets (to/joined به,
//     گذار/گزار, Arabic plurals, tanvin, هیچ, common spelling variants).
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

// PerSpellData: the wrong and correct files drift out of line in places, so
// each wrong sentence is paired with the most similar nearby correct one.
const PERSPELL =
  "https://raw.githubusercontent.com/rominaoji/PerSpellData/main/DataSet/";
const text = async (url) => {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return (await response.text()).split("\n").map((line) => line.trim());
};
const similarity = (a, b) => {
  const x = new Set(a.split(/\s+/)),
    y = new Set(b.split(/\s+/));
  const shared = [...x].filter((word) => y.has(word)).length;
  return shared / Math.max(x.size, y.size, 1);
};
function align(wrong, correct, limit = Infinity) {
  const rows = [];
  let next = 0;
  for (const line of wrong) {
    if (!line) continue;
    let best = -1,
      score = 0;
    for (
      let j = Math.max(0, next - 3);
      j < Math.min(correct.length, next + 4);
      j++
    ) {
      const s = similarity(line, correct[j]);
      if (s > score) [best, score] = [j, s];
    }
    // At least half the words in common, and a real difference.
    if (best < 0 || score < 0.5 || correct[best] === line) continue;
    // Some lines carry a stray hamza from an encoding slip (بیندیشیءد).
    if (/[یو]ء[^\sا\u200c]/.test(line + " " + correct[best])) continue;
    rows.push([line, correct[best]]);
    next = best + 1;
    if (rows.length >= limit) break;
  }
  return rows;
}
if (!(await exists("perspell.tsv"))) {
  const rows = align(
    await text(`${PERSPELL}test-set/wrong.txt`),
    await text(`${PERSPELL}test-set/correct.txt`),
  ).map(([wrong, correct]) => ["test-set", wrong, correct]);
  for (const set of ["be", "gozar", "plural", "tanvin", "hich", "common"])
    for (const [wrong, correct] of align(
      await text(`${PERSPELL}real-word/${set}/wrong_${set}.txt`),
      await text(`${PERSPELL}real-word/${set}/correct_${set}.txt`),
      200,
    ))
      rows.push([`real-word: ${set}`, wrong, correct]);
  await writeFile(
    new URL("perspell.tsv", DATA),
    rows.map((row) => row.join("\t")).join("\n") + "\n",
  );
  console.log(`saved bench/data/perspell.tsv (${rows.length} sentences)`);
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
