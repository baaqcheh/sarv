import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  colloquialEntry,
  detectPersianRegister,
  persianRegisterIssues,
  useDictionary,
} from "../src/persian-register";
import { persianIssues } from "../src/persian";
import {
  createPersianSpeller,
  persianSpellingIssues,
} from "../src/persian-spelling";

const ZWNJ = "‌";
const fixes = (text: string, mode: "auto" | "formal" | "casual") =>
  persianRegisterIssues(text, { persianRegister: mode }).map((issue) => [
    issue.original,
    issue.replacements[0],
  ]);

test("detects formal and colloquial Persian", () => {
  for (const text of [
    "می‌خوام برم خونه.",
    "اون دیگه نمیاد.",
    "آره، یه کم دیر شد.",
    "نمیدونم چیه.",
  ])
    assert.equal(detectPersianRegister(text), "casual", text);
  for (const text of [
    "می‌خواهم به خانه بروم.",
    "این کتاب بسیار خوب است.",
    "او دیگر نمی‌آید.",
    "سلام",
    "",
  ])
    assert.equal(detectPersianRegister(text), "formal", text);
});

test("formal mode offers the formal form of colloquial words", () => {
  assert.deepEqual(fixes("می‌خوام برم خونه", "formal"), [
    [`می${ZWNJ}خوام`, `می${ZWNJ}خواهم`],
    ["برم", "بروم"],
    ["خونه", "خانه"],
  ]);
  assert.deepEqual(fixes("نمیدونم چیه", "formal"), [
    ["نمیدونم", `نمی${ZWNJ}دانم`],
    ["چیه", "چیست"],
  ]);
  assert.deepEqual(fixes("اون فردا میاد", "formal"), [
    ["اون", "آن"],
    ["میاد", `می${ZWNJ}آید`],
  ]);
  // A می prefix written apart from its verb is one colloquial word.
  assert.deepEqual(fixes("من می خوام", "formal"), [
    ["می خوام", `می${ZWNJ}خواهم`],
  ]);
  const [issue] = persianRegisterIssues("خونه", { persianRegister: "formal" });
  assert.equal(issue.category, "delivery");
  assert.equal(issue.kind, "style");
});

test("casual mode accepts colloquial words and fixes only their spelling", () => {
  assert.deepEqual(fixes(`می${ZWNJ}خوام برم خونه`, "casual"), []);
  assert.deepEqual(fixes("اون دیگه میاد", "casual"), []);
  assert.deepEqual(fixes("میخوام", "casual"), [["میخوام", `می${ZWNJ}خوام`]]);
  assert.deepEqual(fixes("نمی دونم", "casual"), [
    ["نمی دونم", `نمی${ZWNJ}دونم`],
  ]);
});

test("automatic mode follows the text: casual text is left alone, stray casual words in formal text are flagged", () => {
  assert.deepEqual(fixes(`می${ZWNJ}خوام برم خونه`, "auto"), []);
  assert.deepEqual(
    fixes(`این گزارش آماده است و فردا به خونه می${ZWNJ}رود.`, "auto"),
    [["خونه", "خانه"]],
  );
  const [issue] = persianRegisterIssues(
    "این گزارش آماده است و فردا به خونه می‌رود.",
  );
  assert.match(issue.message, /بیشتر این متن رسمی است/);
});

test("formal words that look colloquial are never flagged", () => {
  for (const text of [
    "بره در دشت می‌چرخد.",
    "بیان این مطلب دشوار است.",
    "حرف نون",
    "در میان جمع",
    "او به برن رفت.",
    "می‌خواهم به خانه بروم.",
  ])
    assert.deepEqual(fixes(text, "formal"), [], text);
});

test("personal words and categories turn register suggestions off", () => {
  assert.deepEqual(
    persianRegisterIssues("خونه", {
      persianRegister: "formal",
      dictionary: ["خونه"],
    }),
    [],
  );
  assert.deepEqual(
    persianRegisterIssues("خونه", {
      persianRegister: "formal",
      categories: { delivery: false },
    }),
    [],
  );
});

test("colloquial words are not misspellings, and register wins over the half-space rule", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const text = `می${ZWNJ}خوام برم خونه`;
  const casual = persianIssues(
    text,
    [],
    { persianRegister: "casual" },
    persianSpellingIssues(text, speller, {}, "casual"),
  );
  assert.deepEqual(casual, []);
  const formal = persianIssues("من می خوام", [], { persianRegister: "formal" });
  assert.deepEqual(
    formal.map((issue) => [issue.ruleId, issue.replacements[0]]),
    [["fa-register-formal", `می${ZWNJ}خواهم`]],
  );
});

test("casual verbs from every stem, person and prefix are verbs, not typos", () => {
  for (const sentence of [
    "اگه بتونن حتماً میان.",
    "اگه بدونن ناراحت می‌شن.",
    "بذارش رو میز.",
    "بیارش اینجا.",
    "نذاشتم بره.",
    "مترو خیلی شلوغ بود، نتونستم بشینم.",
    "کلیدم کجاس؟",
    "مرسی که اومدی.",
    "این کتابو واسم بیار.",
    "نمی‌دونم چی بگم.",
  ])
    assert.deepEqual(fixes(sentence, "casual"), [], sentence);
  assert.deepEqual(fixes("باید زودتر آماده بشن.", "formal"), [
    ["بشن", "بشوند"],
  ]);
  assert.deepEqual(fixes("اگر بتونین زودتر بیایید.", "formal"), [
    ["بتونین", "بتوانید"],
  ]);
  assert.deepEqual(fixes("بره در دشت می‌چرخد.", "formal"), []);
});

test("casual «ون» verbs, میفت- and past participles (Dadmatech's verb list)", () => {
  for (const sentence of [
    "امشب همین‌جا می‌مونم.",
    "بذار برسونمت خونه.",
    "بچه رو نترسون.",
    "دیروز تا دیروقت موندیم.",
    "هنوز نیومده.",
    "اگه بیفته می‌شکنه.",
    "همیشه یه چیزی جا میفته.",
    "کلی خندوندمون.",
  ])
    assert.deepEqual(fixes(sentence, "casual"), [], sentence);
  assert.deepEqual(fixes("فردا میمونه.", "casual"), [
    ["میمونه", `می${ZWNJ}مونه`],
  ]);
  for (const [sentence, casual, formal] of [
    ["او هنوز نیومده است.", "نیومده", "نیامده"],
    ["او کتاب را خونده است.", "خونده", "خوانده"],
    ["باید اینجا بمونه.", "بمونه", "بماند"],
    ["نامه را به او رسوندم.", "رسوندم", "رساندم"],
    ["ممکن است از دستش میفته.", "میفته", `می${ZWNJ}افتد`],
    ["این خبر همه را ترسوند.", "ترسوند", "ترساند"],
  ])
    assert.deepEqual(fixes(sentence, "formal"), [[casual, formal]], sentence);
  // A past stem + «ن» is mostly the infinitive: موندن → ماندن.
  assert.deepEqual(fixes("موندن در خانه سخت است.", "formal"), [
    ["موندن", "ماندن"],
  ]);
  assert.deepEqual(fixes("از موندنش خوشحال شدم.", "formal"), [
    ["موندنش", "ماندنش"],
  ]);
  // «نمونه» is "sample", «نمونش» and «نمونه‌ش» its sample, «برون» "outside".
  for (const sentence of [
    "این یک نمونه است.",
    "نمونش را دیدم.",
    `نمونه${ZWNJ}ش را دیدم.`,
    "نمونشون را دیدم.",
    "نمونمون را فرستادیم.",
    "از برون به درون نگاه کرد.",
    "روند کار خوب است.",
  ])
    assert.deepEqual(fixes(sentence, "formal"), [], sentence);
});

test("casual «است», contractions and pronoun forms are accepted in casual text", () => {
  for (const sentence of [
    "هر جا باشین، میایم دنبالتون.",
    "بهمون خبر بده وقتی رسیدی.",
    "نمی‌دونم چرا اینترنت انقدر کنده امروز.",
    "تو که می‌دونی من چقدر کار دارم.",
    "رئیسم گفت جلسه رو بندازیم برای شنبه.",
  ])
    assert.deepEqual(fixes(sentence, "auto"), [], sentence);
});

test("formal verbs and names are not read as casual forms", () => {
  // «می‌آیم» is the formal "I come", not a spelling of «میایم» "we come".
  assert.deepEqual(fixes("من فردا به دانشگاه می‌آیم.", "formal"), []);
  assert.deepEqual(fixes(`ما فردا میایم.`, "formal"), [
    ["میایم", `می${ZWNJ}آییم`],
  ]);
  // The second person plural with the formal ending is still casual.
  for (const sentence of ["بذارید یه چیزی بگم.", "شما می‌دونید کجا رفتن؟"])
    assert.deepEqual(fixes(sentence, "casual"), [], sentence);
  assert.deepEqual(fixes("لطفاً بذارید من صحبت کنم.", "formal"), [
    ["بذارید", "بگذارید"],
  ]);
  // Before a vowel letter «می» stays joined: no card, no می‌ومد.
  for (const sentence of [
    "هر روز میومد خونه.",
    "میارمش فردا.",
    "کتابو میارید؟",
  ])
    assert.deepEqual(fixes(sentence, "casual"), [], sentence);
  // دیدن is no casual دادن: می‌دید، نمی‌دید.
  assert.deepEqual(fixes("او دریا را می‌دید و چیزی نمی‌دید.", "formal"), []);
});

test("names that look like casual ون/وم words get no formal card", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const cards = (text: string) =>
    persianSpellingIssues(text, speller, {}, "formal").map((issue) => [
      issue.ruleId,
      issue.original,
      issue.replacements[0],
    ]);
  for (const text of [
    "شلدون کوپر شخصیت اصلی این مجموعه است.",
    "برندون در این شهر زندگی می‌کند.",
    `او پوم${ZWNJ}پوم را به دست گرفت.`,
    "فرقه نصیریه در سوریه است.",
    `این بیست${ZWNJ}ودوم نشست سازمان است.`,
  ])
    assert.deepEqual(cards(text), [], text);
  // Casual words built on a listed word keep their formal card.
  assert.deepEqual(cards("مهمون داریم و بارون می‌بارد."), [
    ["fa-register-formal", "مهمون", "مهمان"],
    ["fa-register-formal", "بارون", "باران"],
  ]);
  assert.deepEqual(cards("دندونم درد گرفت."), [
    ["fa-register-formal", "دندونم", "دندانم"],
  ]);
  assert.deepEqual(cards("باید زود بزنه."), [
    ["fa-register-formal", "بزنه", "بزند"],
  ]);
});

test("typos that look like casual ون/وم words still get a card", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const cards = (text: string, register: "formal" | "casual") =>
    persianSpellingIssues(text, speller, {}, register).map((issue) => [
      issue.ruleId,
      issue.original,
      issue.replacements,
      issue.autoFix ?? false,
    ]);
  // A word one slip away, or a listed word with a letter more or less, is
  // likelier than a name: a card in both registers, never fixed as you type.
  for (const [wrong, right] of [
    ["مفهموم", "مفهوم"],
    ["هچون", "همچون"],
    ["متنون", "متون"],
    ["ذرون", "درون"],
    ["یدون", "بدون"],
    ["پرامون", "پیرامون"],
    ["تریلون", "تریلیون"],
    ["آبوم", "آلبوم"],
    ["ددوم", "دوم"],
    ["موسسوم", "موسوم"],
    ["اوانیوم", "اورانیوم"],
  ])
    for (const register of ["formal", "casual"] as const) {
      const found = cards(`این ${wrong} تازه است.`, register);
      assert.equal(found.length, 1, `${wrong} ${register}`);
      const [rule, original, replacements, autoFix] = found[0];
      assert.equal(rule, "fa-spelling", `${wrong} ${register}`);
      assert.equal(original, wrong);
      assert.ok((replacements as string[]).includes(right), wrong);
      assert.equal(autoFix, false, wrong);
    }
  // A casual «و» added to a listed word is that word: silent in casual
  // text, the word itself in formal text.
  for (const [casual, formal] of [
    ["خانوم", "خانم"],
    ["مردوم", "مردم"],
    ["چهاروم", "چهارم"],
  ]) {
    assert.deepEqual(cards(`این ${casual} اومد.`, "casual"), [], casual);
    assert.deepEqual(
      cards(`این ${casual} آمد.`, "formal"),
      [["fa-register-formal", casual, [formal], false]],
      casual,
    );
  }
  // No «است» after a verb ending: «نماید است» is no Persian, so this is a
  // typo, not a casual word.
  for (const [wrong, right] of [["نماینه", "نماینده"]])
    for (const register of ["formal", "casual"] as const) {
      const found = cards(`این ${wrong} تازه است.`, register);
      assert.deepEqual(
        found.map(([rule]) => rule),
        ["fa-spelling"],
        `${wrong} ${register}`,
      );
      assert.ok((found[0][2] as string[]).includes(right), wrong);
    }
  // Casual verbs and «ـه» after a word stay casual.
  for (const text of ["باید زود بزنه.", "این خیلی قشنگه.", "کار سختیه."])
    assert.deepEqual(cards(text, "casual"), [], text);
});

test("common casual words, endings and spellings are silent in casual text and formal in formal text", () => {
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  const cards = (text: string, register: "formal" | "casual") =>
    persianIssues(
      text,
      [],
      { persianRegister: register },
      persianSpellingIssues(text, speller, {}, register),
      register,
    ).map((issue) => [issue.ruleId, issue.original, issue.replacements[0]]);
  // Synthetic sentences in the casual patterns SynPerForm shows most often.
  for (const sentence of [
    "آخه اونا برا چی اینجا هستن؟",
    "دوس دارم یبار دیگه ببینمش.",
    "مثلن واقعن نمی‌دونم چی بگم.",
    "دیروز کجا رفتین و چی گفتین؟",
    "خانوادم خیلی حساسن و منتظرن.",
    "هزارتا کار دارم، دوتا کتاب هم باید بخونم.",
    "کسیو ندیدم ولی دنیارو گشتم.",
    "هرچی بگید قبول دارم.",
    "هروقت خواستی بیا، هرکاری بگی می‌کنم.",
    "اشتباهه، ازین راه نرو.",
    "بچه‌ها هر روز میوفتن و باز پا می‌شن.",
    "بعضیا زود میگیرن و دیر میبینن.",
    "یه کوچیک‌ترشو بخام بهتره.",
    "این هزینش خیلی زیاده، تومن تومن خرج داره.",
  ])
    assert.deepEqual(cards(sentence, "casual"), [], sentence);
  // The same words in formal text get their formal form, never a misspelling.
  for (const [sentence, original, formal] of [
    ["آن‌ها اینجا هستن.", "هستن", "هستند"],
    ["این روش مثلن ساده است.", "مثلن", "مثلاً"],
    ["شما این کار را کردین.", "کردین", "کردید"],
    ["خانوادم موافق است.", "خانوادم", `خانواده${ZWNJ}ام`],
    ["آن‌ها این خبر را میگیرن.", "میگیرن", `می${ZWNJ}گیرند`],
    ["دوتا کتاب خریدم.", "دوتا", "دو"],
    ["بعضیا موافق نیستند.", "بعضیا", `بعضی${ZWNJ}ها`],
    ["من کسیو ندیدم.", "کسیو", "کسی را"],
    ["او فردا میوفته.", "میوفته", `می${ZWNJ}افتد`],
    ["این قیمت به تومن است.", "تومن", "تومان"],
    ["شما چه می‌گید؟", `می${ZWNJ}گید`, `می${ZWNJ}گویید`],
  ])
    assert.deepEqual(
      cards(sentence, "formal").filter(([, word]) => word === original),
      [["fa-register-formal", original, formal]],
      sentence,
    );
  // Near misses are still typos, and a missing madda is not a casual word.
  for (const [sentence, original, fix] of [
    ["اشتباحه کردم.", "اشتباحه", "اشتباه"],
    ["خانوادح من اینجاست.", "خانوادح", "خانواده"],
    ["من اماده‌ام و اماده هستم.", "اماده", "آماده"],
    ["اقا کجا رفت؟", "اقا", "آقا"],
  ])
    for (const register of ["casual", "formal"] as const)
      assert.deepEqual(
        cards(sentence, register).find(([, word]) => word === original),
        ["fa-spelling", original, fix],
        `${sentence} (${register})`,
      );
  // A number joined to what it counts is a missing space, not a casual word.
  assert.deepEqual(cards("چندسال گذشت.", "casual"), [
    ["fa-joined-word", "چندسال", "چند سال"],
  ]);
  // Solid forms the dictionary reads as compounds stay silent, as before.
  assert.deepEqual(cards("چندبار گفتم و هزاربار شنیدم.", "casual"), []);
  // Words written solid that need no half-space in casual writing: only
  // «می» and «نمی» do.
  assert.deepEqual(cards("یهبار همهمون سهتا سیب خریدیم.", "casual"), []);
  // «چی‌کار» keeps its half-space card, which HEAD gave too.
  assert.deepEqual(cards("چیکار کنم؟", "casual"), [
    ["fa-register-casual", "چیکار", `چی${ZWNJ}کار`],
  ]);
  // Words the dictionary lists stay words: «یکتا» ("unique"), «چندتا».
  assert.deepEqual(cards("خداوند یکتا است و چندتا راه هست.", "formal"), []);
});

test("everyday formal forms of casual words are not evidence of formal text", () => {
  for (const text of [
    "دوتا کتاب کوچیک خریدم.",
    "دوس دارم برا تو هم بخرم.",
    "خانوادم میگن تومن تومن خرج داره.",
    // The everyday formal forms (دو، مثل، برای، دوست) sit beside a single
    // casual word: without the exclusion they would outvote it.
    "آخه دو تا کتاب مثل اون خریدم برای دوستم.",
  ])
    assert.equal(detectPersianRegister(text), "casual", text);
  assert.equal(
    detectPersianRegister("دو کتاب کوچک برای دوستم خریدم و دادم."),
    "formal",
  );
});

test("casual forms that collide with typos or other readings stay out of the way", () => {
  // خواستن without «و» takes only its persons: its third plural is بخوان
  // mistyped, and with a pronoun or as an imperative it would read typos of
  // نجات and نهایت as verbs.
  for (const word of [
    "بخان",
    "بخانم",
    "میخان",
    "نخات",
    "نخایت",
    "بخا",
    "بخامش",
  ])
    assert.equal(colloquialEntry(word), undefined, word);
  for (const word of ["بخام", "بخاد", "میخام", "نمیخاد"])
    assert.ok(colloquialEntry(word), word);
  // The participle of «ذاشت» is داشته and نداشته with «ذ», the key beside
  // «د»: left to the speller. The other new participles stay casual words.
  for (const word of ["ذاشته", "نذاشته"])
    assert.equal(colloquialEntry(word), undefined, word);
  for (const word of ["مونده", "نیومده", "خونده", "تونسته", "رسونده"])
    assert.ok(colloquialEntry(word), word);
  // Formal spellings casual writers use too are no evidence of formal text.
  for (const text of [
    "ماشاءالله پسرت بزرگ شده، نمیدونی چقدر.",
    "بچه‌ام و خانواده‌ام همه نمیدونن.",
    "هیچ‌کس بازی‌ها رو دوس نداره.",
  ])
    assert.equal(detectPersianRegister(text), "casual", text);
  // A counter loses «تا» in formal text only before the noun it counts.
  const formal = (text: string) =>
    persianRegisterIssues(text, { persianRegister: "formal" })
      .filter((issue) => issue.original.endsWith("تا"))
      .map((issue) => [issue.original, issue.replacements[0]]);
  assert.deepEqual(formal("سه‌تا از همکاران دیروز رفتند."), []);
  assert.deepEqual(formal("از آن سیب‌ها دوتا."), []);
  assert.deepEqual(formal("چنتا از آن‌ها ماندند."), []);
  assert.deepEqual(formal("دوتا میز خریدیم."), [["دوتا", "دو"]]);
  // With the dictionary, a verb right after is no counted noun.
  const speller = createPersianSpeller({
    aff: readFileSync("node_modules/dictionary-fa/index.aff", "utf8"),
    dic: readFileSync("node_modules/dictionary-fa/index.dic", "utf8"),
  });
  useDictionary((word) => speller.known(word));
  assert.deepEqual(formal("ما دوتا خریدیم."), []);
  assert.deepEqual(formal("دوتا میز خریدیم."), [["دوتا", "دو"]]);
  // «میخوانم» joined is خواندن (I read), not «می‌خوان» (they want) + «م».
  for (const word of ["میخوانم", "نمیخوانم", "بخوانم"])
    assert.equal(colloquialEntry(word), undefined, word);
  for (const word of ["میخوان", "میخوام", "نمیدونم", "میرن"])
    assert.ok(colloquialEntry(word), word);
  // ...so the speller still offers داشته and نداشته for them.
  for (const [text, typo, fix] of [
    ["اون خیلی پول ذاشته.", "ذاشته", "داشته"],
    ["هیچ وقت ماشین نذاشته.", "نذاشته", "نداشته"],
  ] as const)
    for (const register of ["casual", "formal"] as const)
      assert.deepEqual(
        persianSpellingIssues(text, speller, {}, register)
          .filter((issue) => issue.original === typo)
          .map((issue) => issue.replacements[0]),
        [fix],
        `${text} (${register})`,
      );
});

test("each sentence votes: a few colloquial words do not make formal text casual", () => {
  // Two formal sentences and one with three colloquial words: formal, so
  // those words get their formal forms.
  const text =
    "این گزارش نتایج پژوهش را نشان می‌دهد. داده‌ها از سه دانشگاه گردآوری شده است. ما اونجا یه نمونه دیگه هم داشتیم.";
  assert.equal(detectPersianRegister(text), "formal");
  assert.deepEqual(fixes(text, "auto"), [
    ["اونجا", "آنجا"],
    ["یه", "یک"],
    ["دیگه", "دیگر"],
  ]);
  // Mostly colloquial stays colloquial.
  assert.equal(
    detectPersianRegister("می‌خوام برم خونه. اون دیگه نمیاد. این کتاب خوب است."),
    "casual",
  );
  assert.deepEqual(fixes("این کتاب‌ها خیلی گرون بودند.", "formal"), [
    ["گرون", "گران"],
  ]);
});
