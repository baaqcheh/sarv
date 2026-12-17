import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  normalizePersian,
  persianIssues,
  persianRuleIssues,
} from "../src/persian";
import {
  colloquialWordCount,
  createPersianSpeller,
  persianSpellingIssues,
} from "../src/persian-spelling";

const ZWNJ = "‌";
const apply = (
  text: string,
  issue: { offset: number; length: number; replacements: string[] },
) =>
  text.slice(0, issue.offset) +
  issue.replacements[0] +
  text.slice(issue.offset + issue.length);

test("normalization replaces Arabic letters without moving any span", () => {
  const text = "😀 اين كتاب و حتى خيلي";
  const normalized = normalizePersian(text);
  assert.equal(normalized, "😀 این کتاب و حتی خیلی");
  assert.equal(normalized.length, text.length);
  assert.equal(
    Buffer.byteLength(normalized, "utf8"),
    Buffer.byteLength(text, "utf8"),
  );
});

test("Arabic letters are reported per word, honoring personal words and categories", () => {
  const text = "😀 اين كتاب";
  const issues = persianRuleIssues(text);
  assert.deepEqual(
    issues.map((issue) => [
      issue.original,
      issue.replacements[0],
      issue.offset,
    ]),
    [
      ["اين", "این", 3],
      ["كتاب", "کتاب", 7],
    ],
  );
  assert.deepEqual(
    persianRuleIssues(text, { dictionary: ["اين", "كتاب"] }),
    [],
  );
  assert.deepEqual(
    persianRuleIssues(text, { categories: { correctness: false } }),
    [],
  );
});

test("continuous prefix and plural suffixes take a half-space", () => {
  for (const [text, fixed] of [
    ["من می خواهم بروم", `من می${ZWNJ}خواهم بروم`],
    ["او نمی داند", `او نمی${ZWNJ}داند`],
    ["کتاب ها را آوردم", `کتاب${ZWNJ}ها را آوردم`],
    ["دوستان های من", `دوستان${ZWNJ}های من`],
    ["بزرگ ترین شهر", `بزرگ${ZWNJ}ترین شهر`],
  ]) {
    const issues = persianRuleIssues(text);
    assert.equal(issues.length, 1, text);
    assert.equal(apply(text, issues[0]), fixed);
  }
});

test("correct Persian, code and look-alike words are left alone", () => {
  for (const text of [
    `من می${ZWNJ}خواهم بروم.`,
    `کتاب${ZWNJ}ها را آوردم.`,
    "میز و میوه و میدان",
    "هامون و هادی آمدند",
    "لباس تر شد",
    "۱۰ ها",
    "کتاب، ها",
    "`می خواهم` در کد",
    "Hello world",
  ])
    assert.deepEqual(persianRuleIssues(text), [], text);
});

test("rules win over overlapping engine matches and keep exact spans", () => {
  const text = "من می خواهم";
  const raw = [
    {
      offset: 2,
      length: 2,
      message: "engine",
      rule: { id: "SOME_RULE" },
      replacements: [{ value: "x" }],
    },
  ];
  const issues = persianIssues(text, raw);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, "fa-zwnj-mi");
});

test("dictionary spelling finds typos, accepts half-space compounds and personal words", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const text = "😀 من دیروز به بازارر رفتم و کتاب‌ها را خریدم.";
  const issues = persianSpellingIssues(text, speller);
  assert.deepEqual(
    issues.map((issue) => issue.original),
    ["بازارر"],
  );
  assert.equal(issues[0].replacements[0], "بازار");
  assert.equal(apply(text, issues[0]), text.replace("بازارر", "بازار"));
  assert.deepEqual(
    persianSpellingIssues(text, speller, { dictionary: ["بازارر"] }),
    [],
  );
  // Arabic letters are left to the dedicated rule.
  assert.deepEqual(persianSpellingIssues("خيلي خوب", speller), []);
  // Short vowels and tatweel stay inside the word they decorate.
  assert.deepEqual(persianSpellingIssues("کِتاب", speller), []);
  assert.deepEqual(persianSpellingIssues("کتـاب", speller), []);
  // A word written with vowel marks inside is deliberate; leave it alone.
  assert.deepEqual(persianSpellingIssues("کِتابب خوب", speller), []);
  const typo = persianSpellingIssues("کتابب خوب", speller);
  assert.deepEqual(
    typo.map((issue) => [issue.original, issue.offset]),
    [["کتابب", 0]],
  );
  assert.equal(typo[0].replacements[0], "کتاب");
});

test("valid Persian forms the dictionary does not list are accepted", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  for (const word of [
    `میلیون${ZWNJ}ها`,
    "مردمانش",
    `اساسی${ZWNJ}ترین`,
    "کدنویسی",
    `بزرگ${ZWNJ}رایانه${ZWNJ}ها`,
    "یکدیگرند",
    "نتیجۀ",
    `ضرب${ZWNJ}المثل${ZWNJ}ها`,
    "میزها",
    // A standard word dictionary-fa lacks, a hamza it drops, an ending on
    // a half-spaced word it lists whole, and common loanwords.
    "فرا",
    "متأسفم",
    `تأسف${ZWNJ}برانگیز`,
    `جست${ZWNJ}وجوی`,
    `گفت${ZWNJ}وگوها`,
    "کرونا",
    "هشتگ",
    `هشتگ${ZWNJ}ها`,
    "استیکر",
    "استیکری",
  ])
    assert.equal(speller.analyze(word).kind, "known", word);
});

test("common Persian mistakes get the right first suggestion", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const first = (word: string) => {
    const analysis = speller.analyze(word);
    return analysis.kind === "typo"
      ? analysis.suggestions[0]
      : analysis.kind === "half-space" || analysis.kind === "space"
        ? analysis.fix
        : analysis.kind;
  };
  for (const [wrong, right] of [
    ["میخواهم", `می${ZWNJ}خواهم`],
    ["نمیداند", `نمی${ZWNJ}داند`],
    ["درمورد", "در مورد"],
    ["براساس", "بر اساس"],
    ["ویا", "و یا"],
    ["کتاپ", "کتاب"],
    ["بزرک", "بزرگ"],
    ["تهرن", "تهران"],
    ["امرز", "امروز"],
    ["خانواد", "خانواده"],
    ["کامپیتر", "کامپیوتر"],
    ["مدرسع", "مدرسه"],
    ["کتابب", "کتاب"],
    // A missing madda goes before a vowel letter added: اخر is آخر, not اخیر.
    ["اخر", "آخر"],
    ["ایا", "آیا"],
    ["اقا", "آقا"],
    ["یاداوری", "یادآوری"],
    // The casual tanvin, past and joined «می» forms are colloquial words.
    ["مثلن", "colloquial"],
    ["گفتین", "colloquial"],
    ["نمیرسه", "colloquial"],
    ["چندروز", "چند روز"],
  ])
    assert.equal(first(wrong), right, wrong);
  // The past «ـین» is read only on verbs: an Arabic plural such as مطرودین
  // («ـید» and «ـند» fit adjectives too) is no casual verb.
  for (const word of ["کردین", "دیدین", "رفتین", "گذاشتین", "رسیدین"])
    assert.equal(first(word), "colloquial", word);
  assert.notEqual(first("مطرودین"), "colloquial");
  // Nouns and adjectives take the same affixes (ملت: نملت، ملتید) but have
  // no infinitive, and rare two-letter or bookish stems (هد، خست) would hide
  // typos of همین and نخستین: none of these is a casual verb.
  for (const word of ["ملتین", "سردین", "جدیدین", "تستین", "هدین", "خستین"])
    assert.notEqual(first(word), "colloquial", word);
  // Interjections and short loanwords are whole words, never parts the
  // speller builds a longer word from, so typos of common words that
  // contain them are still typos.
  for (const [wrong, right] of [
    ["برناوه", "برنامه"],
    ["روزناوه", "روزنامه"],
    ["تتواند", "تواند"],
    ["نزدفیک", "نزدیک"],
    ["اروریستی", "تروریستی"],
    ["باشیلد", "باشید"],
    // A joined «می» reads as a verb only when the verb's other person is
    // known too: میپیون is میلیون mistyped, not می‌پیوند.
    ["میپیون", "میلیون"],
    ["میالنه", "میانه"],
    // A tanvin reading yields to a listed word with «ان»: مسلمان.
    ["مسلمن", "مسلمان"],
  ])
    assert.equal(first(wrong), right, wrong);
  assert.equal(speller.analyze("شاپید").kind, "typo");
  for (const word of [
    "اوه",
    "آها",
    "تتو",
    "شاپ‌ها",
    `استیکر${ZWNJ}ها`,
    "استیکرش",
  ])
    assert.equal(speller.analyze(word).kind, "known", word);
  // Short ones take only the plural: فیکم is more likely فیلم mistyped.
  assert.equal(speller.analyze("فیکم").kind, "typo");
  // After an adjective «ن» may be the casual «ـند» (جدیدند): only a guess.
  for (const word of ["جدیدن", "مطمئنن"]) {
    const analysis = speller.analyze(word);
    assert.ok(analysis.kind !== "colloquial" || analysis.weak, word);
  }
});

test("names and quoted forms stay quiet; colloquial words need casual text", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const flags = (text: string, register: "formal" | "casual" = "formal") =>
    persianSpellingIssues(text, speller, {}, register).map((i) => i.original);
  // A repeated unknown word is a name; so is one followed by its Latin spelling.
  assert.deepEqual(flags("ساکر محبوب است. ساکر در آمریکا بازی می‌شود."), []);
  assert.deepEqual(flags("شبکهٔ آرپانت (ARPANET) نخستین شبکه بود."), []);
  // Vowel-marked words, spelled-out letters and suffixes after a tatweel.
  assert.deepEqual(flags("لِسانُ الغیب و اف‌تی‌پی و پسوند ـیگ"), []);
  // Colloquial forms: accepted in casual text, formal fix in formal text,
  // and weak guesses (attached و) never flagged in formal text.
  assert.deepEqual(flags("اگه بارون بیاد", "casual"), []);
  assert.deepEqual(flags("فردا بارون می‌آید."), ["بارون"]);
  assert.deepEqual(flags("در شهر لکنو جشن می‌گیرند."), []);
});

test("engine rules that misfire on Persian are dropped", () => {
  const text = `معنی شبکه شبکه${ZWNJ}ها است.`;
  const start = text.indexOf("شبکه");
  assert.deepEqual(
    persianIssues(text, [
      {
        offset: start,
        length: 9,
        rule: { id: "PERSIAN_WORD_REPEAT_RULE" },
        replacements: [{ value: "شبکه" }],
      },
      {
        offset: 0,
        length: 4,
        rule: { id: "PERSIAN_WORD_REPEAT_BEGINNING_RULE" },
        replacements: [{ value: "" }],
      },
      // The ezafe suggestion (شبکۀ شبکه‌ها) is another rule's, not checked here.
    ]).filter((issue) => issue.ruleId !== "fa-ezafe"),
    [],
  );
});

test("English sentences and English words keep the engine's hands off", () => {
  const raw = (text: string, value: string, id: string) => {
    const offset = text.indexOf(value);
    return {
      offset,
      length: value.length,
      rule: { id },
      replacements: [{ value: "؟" }],
    };
  };
  const english = "Is this really necessary? Or not";
  assert.deepEqual(
    persianIssues(english, [raw(english, "?", "ReplaceEnglishMarks")]),
    [],
  );
  const repeated = "I had had enough.";
  assert.deepEqual(
    persianIssues(repeated, [
      raw(repeated, "had had", "PERSIAN_WORD_REPEAT_RULE"),
    ]),
    [],
  );
  // A Persian question still gets its Persian question mark.
  const persian = "حالت خوبه ?";
  assert.equal(
    persianIssues(persian, [raw(persian, "?", "ReplaceEnglishMarks")])[0]
      .replacements[0],
    "؟",
  );
});

test("cards name look-alike letters a fix swaps", async () => {
  const { lookalikeChange } = await import("../src/lookalike");
  assert.deepEqual(lookalikeChange("اين", "این"), {
    from: ["arabicYeh"],
    to: ["persianYeh"],
  });
  assert.deepEqual(lookalikeChange("می خواستم", "می‌خواستم"), {
    from: ["space"],
    to: ["zwnj"],
  });
  assert.equal(lookalikeChange("اسلا", "اصلا"), null);
});

test("casual readings never hide a typo of a common word", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const first = (word: string) => {
    const analysis = speller.analyze(word);
    return analysis.kind === "typo" ? analysis.suggestions[0] : analysis.kind;
  };
  const cards = (text: string, register: "formal" | "casual") =>
    persianSpellingIssues(text, speller, {}, register).map((issue) => [
      issue.ruleId,
      issue.original,
      issue.replacements,
    ]);
  // The hamza the dictionary drops is read on the word as written only, so
  // typos of words with «أ» keep their fix and the checker builds no word
  // from a swapped «أ».
  for (const [wrong, right] of [
    ["متأسفاند", "متأسفانه"],
    ["متأفسانه", "متأسفانه"],
    ["تأمیت", "تأمین"],
    ["تأخر", "تأخیر"],
    ["رأن", "رأی"],
    ["وتأمین", "تأمین"],
    ["هیأن", "هیأت"],
    ["نأمین", "تأمین"],
    ["رأیس", "رأس"],
  ])
    assert.equal(first(wrong), right, wrong);
  for (const word of ["متأسفم", "متأسفیم", `تأسف${ZWNJ}برانگیز`])
    assert.equal(speller.analyze(word).kind, "known", word);
  for (const word of ["مستأجر", "جرأت", "مأیوس"])
    assert.equal(speller.analyze(word).kind, "known", word);
  // A stray «أ» for «ا» where no word has a hamza stays a typo of the «ا»
  // word, in both registers.
  for (const [wrong, right] of [
    ["خأنواده", "خانواده"],
    ["کتأبخانه", "کتابخانه"],
    ["دأستان", "داستان"],
    ["مسأفرت", "مسافرت"],
    ["دأنشگاه", "دانشگاه"],
  ]) {
    assert.equal(first(wrong), right, wrong);
    for (const register of ["formal", "casual"] as const)
      assert.deepEqual(
        cards(`دیروز ${wrong} را دیدم.`, register).map(([rule]) => rule),
        ["fa-spelling"],
        `${wrong} ${register}`,
      );
  }
  for (const word of ["کأر", "خأنه", "کتأب"])
    assert.notEqual(speller.analyze(word).kind, "known", word);
  // A stray «أ» stays a typo even where a word with «أ» starts the same way
  // (تأکید، تأبین، تأخیر، تأثیر): only a word with «أ», alone or with one
  // ending, drops its hamza.
  for (const [wrong, right] of [
    ["تأکنون", "تاکنون"],
    ["تأبناک", "تابناک"],
    ["تأخورده", "تاخورده"],
    ["تأباندن", "تاباندن"],
  ]) {
    assert.equal(first(wrong), right, wrong);
    for (const register of ["formal", "casual"] as const)
      assert.deepEqual(
        cards(`دیروز ${wrong} را دیدم.`, register).map(([rule]) => rule),
        ["fa-spelling"],
        `${wrong} ${register}`,
      );
  }
  for (const word of [
    "مسأله",
    `مسأله${ZWNJ}ها`,
    "مستأجری",
    "مأیوسم",
    "متأسفند",
  ])
    assert.equal(speller.analyze(word).kind, "known", word);
  // A stray «أ» for «ا» reads no verb, and no fix keeps it.
  assert.deepEqual(cards("مسئله نأمین مالی است.", "formal"), [
    ["fa-spelling", "نأمین", ["تأمین"]],
  ]);
  for (const word of ["خأنوده", "بأزر"]) {
    const analysis = speller.analyze(word);
    assert.ok(
      analysis.kind !== "typo" ||
        analysis.suggestions.every((other) => !other.includes("أ")),
      word,
    );
  }
  // Formal words with «أ» are not casual verbs, and those ending in «أ»
  // get no made-up «…أی» fix.
  for (const word of ["تأبین", "نشأه", "ملجأ", "ملأ", "نبأ", "سبأ", "کأس"])
    assert.ok(
      !["colloquial", "typo"].includes(speller.analyze(word).kind),
      word,
    );
  assert.deepEqual(
    cards("پیکر او پس از مراسم تأبین در ملجأ کوچکی آرام گرفت.", "formal"),
    [],
  );
  // «فرا» and «کرونا» are whole words only: typos of فراوان stay typos.
  for (const word of ["فراون", "فراان"]) {
    const analysis = speller.analyze(word);
    assert.ok(
      analysis.kind === "typo" && analysis.suggestions.includes("فراوان"),
      word,
    );
  }
  // A doubled final «ن» is as likely as a casual tanvin: both readings go on
  // the card and nothing is fixed as you type. Other tanvin guesses stay.
  for (const word of ["قانونن", "مطمئنن", "عینن"]) {
    const analysis = speller.analyze(word);
    assert.ok(analysis.kind === "typo", word);
    assert.equal(analysis.suggestions[0], word.slice(0, -1), word);
    assert.ok(analysis.suggestions.includes(`${word.slice(0, -1)}اً`), word);
    assert.equal(analysis.sure, false, word);
  }
  assert.equal(speller.analyze("کاملن").kind, "colloquial");
  // A casual tanvin guess is wrong in formal text either way, so formal text
  // gets a card listing it; casual text accepts it.
  assert.deepEqual(cards("ما منطقن باید برویم.", "casual"), []);
  const formal = cards("ما منطقن باید برویم.", "formal");
  assert.equal(formal.length, 1);
  assert.equal(formal[0][0], "fa-spelling");
  assert.equal((formal[0][2] as string[])[0], "منطقاً");
  // The past «ـین» needs a real verb, one with a past continuous (می‌کرد):
  // سختین is سختی mistyped.
  assert.notEqual(speller.analyze("سختین").kind, "colloquial");
  assert.equal(speller.analyze("کردین").kind, "colloquial");
  // A joined «می» yields to a word one slip away without «می».
  for (const [wrong, right] of [
    ["میدرن", "مدرن"],
    ["میروه", "مروه"],
    ["میشوه", "مشوه"],
  ])
    assert.equal(first(wrong), right, wrong);
  assert.equal(speller.analyze("میگیرن").kind, "colloquial");
  // When the slip keeps the «می» and adds a vowel letter (میزاین: میزان),
  // the verb stays and the word goes on the formal card as a second choice.
  // A look-alike letter (میگرون: میکرون) is a typo in both registers.
  for (const [word, other] of [
    ["میزاین", "میزان"],
    ["میگرون", "میکرون"],
  ]) {
    const card = cards(`اندازه آن یک ${word} بود.`, "formal").find(
      ([, original]) => original === word,
    );
    assert.ok(card && (card[2] as string[]).includes(other), word);
  }
  for (const text of ["ضخامت آن یک میگرون است.", "ضخامت لایه دو میگرون بود."]) {
    const card = cards(text, "casual").find(
      ([, original]) => original === "میگرون",
    );
    assert.ok(
      card &&
        card[0] === "fa-spelling" &&
        (card[2] as string[]).includes("میکرون"),
      text,
    );
  }
  // A missing madda goes first only for listed words likely to be meant:
  // the commonest words win the tie, and no word is made up.
  for (const [wrong, right] of [
    ["اسا", "است"],
    ["اموز", "امور"],
    ["ازاده", "اراده"],
    ["اسفید", "اسفند"],
    ["اسشان", "ایشان"],
    ["اسند", "اسناد"],
    ["اخر", "آخر"],
    ["یاداوری", "یادآوری"],
    // With an ending too, but a casual «ه» is no ending: آزاده stays second.
    ["اوردم", "آوردم"],
    ["اخرش", "آخرش"],
  ])
    assert.equal(first(wrong), right, wrong);
  // Endings go on half-spaced nouns, never on half-spaced verbs.
  assert.equal(first(`آراسته${ZWNJ}اندم`), `آراسته${ZWNJ}اند`);
  for (const word of [
    `آزرده${ZWNJ}اندید`,
    `آراسته${ZWNJ}اندند`,
    `رفته${ZWNJ}اندتر`,
  ])
    assert.notEqual(speller.analyze(word).kind, "known", word);
  for (const word of [`جست${ZWNJ}وجوی`, `گفت${ZWNJ}وگوها`])
    assert.equal(speller.analyze(word).kind, "known", word);
  // A casual plural on such a word stays casual: formal text gets the fix.
  assert.deepEqual(cards(`جست${ZWNJ}وجوهامون نتیجه نداد.`, "formal"), [
    ["fa-register-formal", `جست${ZWNJ}وجوهامون`, [`جست${ZWNJ}وجوهامان`]],
  ]);
  assert.deepEqual(cards(`جست${ZWNJ}وجوهامون نتیجه نداد.`, "casual"), []);
  // «اشتباهه» is «اشتباه است» at the end of a clause and the casual
  // definite inside one: formal text gets the fix that fits, casual none.
  assert.deepEqual(cards("آن اشتباهه را دیروز دیدم.", "formal"), [
    ["fa-spelling", "اشتباهه", ["اشتباه"]],
  ]);
  assert.deepEqual(cards("به نظرم کاملاً اشتباهه.", "formal"), [
    ["fa-register-formal", "اشتباهه", ["اشتباه است"]],
  ]);
  assert.deepEqual(cards("دانشگاهه دیروز تعطیل شد.", "formal"), [
    ["fa-spelling", "دانشگاهه", ["دانشگاه"]],
  ]);
  for (const text of ["آن اشتباهه را دیدم.", "دانشگاهه بسته بود.", "یکیه آمد."])
    assert.deepEqual(cards(text, "casual"), [], text);
  // They still count as casual words when the register is detected.
  assert.equal(colloquialWordCount("این که یکیه.", speller), 1);
});

test("commas between Persian words are the Persian «،», with one space after", () => {
  const fixed = (text: string) =>
    persianRuleIssues(text)
      .filter((issue) => issue.ruleId === "fa-comma")
      .reduceRight((out, issue) => apply(out, issue), text);
  assert.equal(fixed("به کتابخانه بروم ,ولی"), "به کتابخانه بروم، ولی");
  assert.equal(fixed("گران بودند ، اما"), "گران بودند، اما");
  assert.equal(fixed("سیب،موز"), "سیب، موز");
  assert.equal(fixed("ما; شما"), "ما؛ شما");
  for (const text of ["سیب، موز", "قیمت 1,000 تومان", "Hello, world", "x,y"])
    assert.deepEqual(
      persianRuleIssues(text).filter((issue) => issue.ruleId === "fa-comma"),
      [],
      text,
    );
});
