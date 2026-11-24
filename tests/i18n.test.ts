import assert from "node:assert/strict";
import test from "node:test";
import { assistant } from "../src/locales/assistant";
import { help } from "../src/locales/help";
import { pages } from "../src/locales/pages";
import { formatNumber, resolveUiLanguage, setUiLanguage, t } from "../src/i18n";

const areas = { assistant, pages, help };

test("every message exists in both languages and keys are unique across areas", () => {
  const seen = new Map<string, string>();
  for (const [area, { en, fa }] of Object.entries(areas)) {
    assert.deepEqual(Object.keys(fa).sort(), Object.keys(en).sort(), area);
    for (const key of Object.keys(en)) {
      assert(
        !seen.has(key),
        `${key} is defined in ${seen.get(key)} and ${area}`,
      );
      seen.set(key, area);
    }
  }
});

test("Persian messages use Persian letters, keep placeholders and are translated", () => {
  for (const { en, fa } of Object.values(areas))
    for (const [key, english] of Object.entries(en)) {
      const persian = (fa as Record<string, string>)[key];
      // Only the names of the Arabic letters themselves may show them.
      if (!/^letter\.arabic(?:Yeh|Kaf)$/.test(key))
        assert(!/[يك]/.test(persian), `${key} uses Arabic ي or ك: ${persian}`);
      const placeholders = (text: string) =>
        (text.match(/\{\w+\}/g) ?? []).sort().join();
      assert.equal(placeholders(persian), placeholders(english), key);
      // A Persian string identical to a long English one was probably missed.
      if (/[A-Za-z]{4,}\s+[A-Za-z]{4,}/.test(english) && english !== "")
        assert.notEqual(persian, english, `${key} is untranslated`);
    }
});

test("language preference, placeholders and Persian digits", () => {
  assert.equal(resolveUiLanguage("fa"), "fa");
  assert.equal(resolveUiLanguage("en"), "en");
  setUiLanguage("en");
  assert.equal(t("category.all"), "All");
  assert.equal(formatNumber(12), "12");
  assert.equal(setUiLanguage("fa"), true);
  assert.equal(t("category.all"), "همه");
  assert.equal(formatNumber(12), "۱۲");
  assert.equal(setUiLanguage("fa"), false);
  setUiLanguage("en");
});
