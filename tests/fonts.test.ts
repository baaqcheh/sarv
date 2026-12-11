import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { FONTS, DEFAULT_FONT, fontFaces, fontStack } from "../src/fonts";

test("every typeface ships its files, its licence and its @font-face", () => {
  const css = readFileSync("public/fonts.css", "utf8");
  for (const rule of fontFaces().split("\n"))
    assert(css.includes(rule), `fonts.css is out of date: ${rule}`);
  for (const font of FONTS)
    for (const [file] of font.files)
      assert(existsSync(`public/fonts/${file}`), file);
  for (const licence of [
    "estedad",
    "vazirmatn",
    "ibmplexsansarabic",
    "dastkhat",
    "shabnam",
    "parastoo",
    "notonaskharabic",
  ])
    assert(
      existsSync(`public/licenses/${licence}-OFL-1.1.txt`),
      `licence for ${licence}`,
    );
  assert.equal(DEFAULT_FONT, "estedad");
  assert.match(fontStack("missing"), /^"Dast Estedad"/);
  assert.match(fontStack("system"), /^system-ui/);
});
