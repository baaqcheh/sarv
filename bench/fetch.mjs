// Downloads the benchmark's public data into bench/data (not committed):
//   FAspell (CC BY 4.0): 5,050 real Persian misspellings and their corrections,
//     from schoolchildren and professional typists.
//   PerSpellData (MIT; Oji et al., NSURL 2021): Persian sentences with
//     spelling mistakes and their corrections, formal and informal. Its test
//     set, and 200 sentences from each of its real-word sets (to/joined به,
//     گذار/گزار, Arabic plurals, tanvin, هیچ, common spelling variants).
//   A fixed sample of Persian Wikipedia article introductions (CC BY-SA 4.0),
//     correct formal text for counting false alarms.
//   Persian Wikipedia Spelling Corrections (CC BY-SA 4.0; Phazel on Hugging
//     Face, pinned revision): fixes Wikipedia editors made, as word pairs and
//     with their sentences, for scripts/bench-wiki-spelling.ts.
//   UD_Persian-PerDT (CC BY-SA 4.0; Rasooli et al. 2020, pinned commit): the
//     Persian dependency treebank, gold orthography for
//     scripts/bench-ud-orthography.ts.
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
  "User-Agent": "barg-benchmark/0.1 (spell-checker evaluation)",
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

// Real prose from several fields, for false alarms by domain: the
// introductions of Persian Wikipedia articles (CC BY-SA 4.0) and the preface
// of Saadi's Golestan from Wikisource (public domain; classical spelling).
const DOMAINS = new URL("./data/domains/", import.meta.url);
await mkdir(DOMAINS, { recursive: true });
const ARTICLES = {
  medicine: ["دیابت", "فشار خون بالا"],
  law: ["حقوق مدنی", "قرارداد"],
  science: ["سیاه‌چاله", "فتوسنتز"],
  technology: ["یادگیری ماشین", "اینترنت"],
  economy: ["تورم", "بازار بورس"],
  sport: ["فوتبال", "والیبال"],
  literature: ["حافظ", "شاهنامه"],
  food: ["قورمه‌سبزی", "آشپزی ایرانی"],
  history: ["هخامنشیان", "جاده ابریشم"],
  music: ["موسیقی سنتی ایرانی", "سه‌تار"],
};
const domainFile = (name) => new URL(`wiki-${name}.txt`, DOMAINS);
for (const [domain, titles] of Object.entries(ARTICLES)) {
  if (await access(domainFile(domain)).then(() => true, () => false)) continue;
  const parts = [];
  for (const title of titles) {
    const url = new URL("https://fa.wikipedia.org/w/api.php");
    for (const [k, v] of Object.entries({
      action: "query",
      format: "json",
      prop: "extracts",
      explaintext: "1",
      exintro: "1",
      redirects: "1",
      titles: title,
    }))
      url.searchParams.set(k, v);
    let response;
    // Wikipedia asks automated clients to go slowly; wait and retry on 429.
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 3000 * 2 ** attempt));
      response = await fetch(url, { headers });
      if (response.status !== 429) break;
    }
    if (!response.ok) throw new Error(`Wikipedia ${title}: ${response.status}`);
    const page = Object.values((await response.json()).query?.pages ?? {})[0];
    if (page?.extract) parts.push(page.extract.trim());
  }
  await writeFile(domainFile(domain), parts.join("\n\n") + "\n");
  console.log(`saved bench/data/domains/wiki-${domain}.txt`);
}
const golestan = new URL("classical-golestan.txt", DOMAINS);
if (!(await access(golestan).then(() => true, () => false))) {
  const url = new URL("https://fa.wikisource.org/w/api.php");
  url.searchParams.set("action", "parse");
  url.searchParams.set("format", "json");
  url.searchParams.set("prop", "text");
  url.searchParams.set("page", "کلیات سعدی/گلستان/دیباچه");
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`Wikisource: ${response.status}`);
  const html = (await response.json()).parse.text["*"];
  const text = html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/g, "")
    .replace(/<sup[^>]*>[\s\S]*?<\/sup>/g, "")
    .replace(/<br\s*\/?>|<\/p>|<\/div>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((line) => line.trim())
    // Keep the text itself, not navigation and editor notes.
    .filter((line) => line.split(/\s+/).length >= 4 && !/[←→]|مصحح/.test(line))
    .join("\n");
  await writeFile(golestan, text + "\n");
  console.log("saved bench/data/domains/classical-golestan.txt");
}

// Wikipedia editors' spelling fixes, at a pinned revision so every run scores
// the same rows. The .gz files are saved as they are.
const WIKI_SPELLING = new URL("./data/wiki-spelling/", import.meta.url);
const WIKI_SPELLING_URL =
  "https://huggingface.co/datasets/Phazel/persian-wikipedia-spelling-corrections/resolve/64513e3879444f66dc8c526ab7d62329ced43dc8/";
for (const name of [
  "README.md",
  "LICENSE-DATA",
  "stats.json",
  "validation_sample.tsv",
  "pairs/test.tsv",
  "pairs/train.tsv",
  "edits/test.tsv.gz",
  "edits/train.tsv.gz",
]) {
  const file = new URL(name, WIKI_SPELLING);
  if (await access(file).then(() => true, () => false)) continue;
  await mkdir(new URL(".", file), { recursive: true });
  const response = await fetch(WIKI_SPELLING_URL + name, { headers });
  if (!response.ok) throw new Error(`wiki-spelling ${name}: ${response.status}`);
  await writeFile(file, Buffer.from(await response.arrayBuffer()));
  console.log(`saved bench/data/wiki-spelling/${name}`);
}

// The Persian Universal Dependencies treebank (UD_Persian-PerDT, CC BY-SA
// 4.0; Rasooli et al. 2020): edited prose whose half-spaces, written ezafe
// and tanvin are gold orthography for scripts/bench-ud-orthography.ts.
// Pinned to one commit, so every run scores the same text.
const PERDT_COMMIT = "c64afd049f719f017892b1885fcec93633e2dbe7";
const PERDT = new URL("./data/ud-perdt/", import.meta.url);
await mkdir(PERDT, { recursive: true });
for (const name of [
  "fa_perdt-ud-train.conllu",
  "fa_perdt-ud-dev.conllu",
  "fa_perdt-ud-test.conllu",
  "LICENSE.txt",
  "README.md",
]) {
  if (await access(new URL(name, PERDT)).then(() => true, () => false)) continue;
  const url = `https://raw.githubusercontent.com/UniversalDependencies/UD_Persian-PerDT/${PERDT_COMMIT}/${name}`;
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`UD_Persian-PerDT ${name}: ${response.status}`);
  await writeFile(new URL(name, PERDT), await response.text());
  console.log(`saved bench/data/ud-perdt/${name}`);
}
await writeFile(new URL("REVISION", PERDT), `UD ${PERDT_COMMIT}\n`);
