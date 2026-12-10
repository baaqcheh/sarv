// Reads words (one per line) on stdin and prints those Barg's Persian dictionary accepts.
// Run from the repository root: node tinyfix-fa/scripts/hunspell-valid.mjs < words.txt
import { readFileSync } from "node:fs";
import nspell from "nspell";

const speller = nspell({
  aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
  dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
});
const words = readFileSync(0, "utf8").split("\n").filter(Boolean);
const valid = (word) => speller.correct(word) || speller.correct(word.replace(/‌/g, ""));
process.stdout.write(words.filter(valid).join("\n") + "\n");
