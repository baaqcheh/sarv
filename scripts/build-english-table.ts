// Builds public/tinyfix/english.tsv: English words written in Persian letters
// that Persian has not adopted, with their English spelling. Input is the table
// from tinyfix-fa (python -m tinyfix_fa.english), which counts how often each
// spelling appears in Persian web text.
//
//   npx tsx scripts/build-english-table.ts tinyfix-fa/artifacts/english.tsv
//
// A spelling stays Persian when the Persian dictionary has it, or when Persian
// writers use it often (ADOPTED_USES in 220M words of HPLT text): کامپیوتر,
// میتینگ and کنسل are Persian now; اینفورمیشن and ریکامند are not.
import { readFileSync, writeFileSync } from "node:fs";
import nspell from "nspell";

const ADOPTED_USES = 150;
const [input = "tinyfix-fa/artifacts/english.tsv"] = process.argv.slice(2);
const speller = nspell({
  aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
  dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
});
const rows = readFileSync(input, "utf8").split("\n").filter(Boolean).map((line) => line.split("\t"));
const kept: string[] = [];
let known = 0;
let adopted = 0;
for (const [persian, english, uses] of rows) {
  if (Number(uses) >= ADOPTED_USES) adopted++;
  else if (speller.correct(persian)) known++;
  else kept.push(`${persian}\t${english}`);
}
writeFileSync("public/tinyfix/english.tsv", kept.join("\n") + "\n");
console.log({ spellings: rows.length, adopted, inDictionary: known, kept: kept.length });
