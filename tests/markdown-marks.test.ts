// Visible Markdown: where the quiet marks are drawn, that they leave the
// checker's text alone, Backspace on a block mark, «۱. » lists, and Markdown
// in (paste and open) round-tripping with the exporter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createChainableState, getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { joinBackward } from "@tiptap/pm/commands";
import { textMap } from "../app/src/text-map";
import { toMarkdown } from "../app/src/export";
import {
  looksLikeMarkdown,
  markdownSlice,
  parseMarkdown,
  pastesAsMarkdown,
} from "../app/src/markdown-io";
import {
  PERSIAN_ORDERED_LIST,
  backspaceMarkdown,
  markdownMarksKey,
  markdownMarksPlugin,
  markdownWidgets,
  persianOrderedListRule,
} from "../app/src/markdown-marks";

const schema = getSchema([StarterKit]);
const doc = (json: object) => schema.nodeFromJSON(json);
const text = (value: string, marks?: string[]) => ({
  type: "text",
  text: value,
  ...(marks ? { marks: marks.map((type) => ({ type })) } : {}),
});
const para = (...content: object[]) =>
  content.length ? { type: "paragraph", content } : { type: "paragraph" };
const heading = (level: number, ...content: object[]) => ({
  type: "heading",
  attrs: { level },
  content,
});
const item = (...content: object[]) => ({ type: "listItem", content });
const ZWNJ = "‌";

const shown = (node: ReturnType<typeof doc>) =>
  markdownWidgets(node, "rtl").map(({ pos, text, side, hang }) => [
    pos,
    text,
    side,
    hang,
  ]);

test("a heading's hashes hang at its start, Persian or English", () => {
  const sample = doc({
    type: "doc",
    content: [heading(2, text("عنوان")), heading(3, text("Title"))],
  });
  // Heading 1 is 0..7 («عنوان» is 5 letters), heading 2 starts at 7.
  assert.deepEqual(shown(sample), [
    [1, "##", -1, true],
    [8, "###", -1, true],
  ]);
});

test("list items: a dash, or Persian numbers in a Persian list", () => {
  const sample = doc({
    type: "doc",
    content: [
      { type: "bulletList", content: [item(para(text("یک")))] },
      {
        type: "orderedList",
        attrs: { start: 3 },
        content: [item(para(text("سه"))), item(para(text("چهار")))],
      },
      {
        type: "orderedList",
        content: [item(para(text("one"))), item(para(text("two")))],
      },
    ],
  });
  const marks = markdownWidgets(sample, "rtl");
  assert.deepEqual(
    marks.map((m) => m.text),
    ["-", "۳.", "۴.", "1.", "2."],
  );
  assert.ok(marks.every((m) => m.hang && m.side < 0));
  // Each mark sits where its item's text starts.
  for (const mark of marks)
    assert.ok(sample.resolve(mark.pos).parent.type.name === "paragraph");
  assert.equal(sample.resolve(marks[0].pos).parentOffset, 0);
});

test("an empty line in a Persian list continues the direction before it", () => {
  const sample = doc({
    type: "doc",
    content: [
      para(text("English first")),
      { type: "orderedList", content: [item(para()), item(para(text("دو")))] },
    ],
  });
  // The empty item has no letters, so it follows the English line.
  assert.deepEqual(
    markdownWidgets(sample, "rtl").map((m) => m.text),
    ["1.", "۲."],
  );
});

test("quotes and nested quotes; a heading in a quote shows both", () => {
  const sample = doc({
    type: "doc",
    content: [
      {
        type: "blockquote",
        content: [
          para(text("نقل")),
          { type: "blockquote", content: [para(text("تو"))] },
          heading(2, text("سر")),
        ],
      },
    ],
  });
  assert.deepEqual(
    markdownWidgets(sample, "rtl").map((m) => m.text),
    [">", "> >", "> ##"],
  );
});

test("a list inside a quote keeps the quote's mark", () => {
  const sample = doc({
    type: "doc",
    content: [
      {
        type: "blockquote",
        content: [
          {
            type: "orderedList",
            content: [item(para(text("یک")), para(text("ادامه")))],
          },
          { type: "bulletList", content: [item(para(text("مورد")))] },
        ],
      },
    ],
  });
  assert.deepEqual(
    markdownWidgets(sample, "rtl").map((m) => m.text),
    ["> ۱.", ">", "> -"],
  );
});

test("inline marks wrap the run, and the caret side follows typing", () => {
  const sample = doc({
    type: "doc",
    content: [
      para(
        text("این "),
        text("کتاب", ["bold"]),
        text(" و "),
        text("کد", ["code"]),
        text(" "),
        text("کج", ["italic"]),
        text("وپر", ["italic", "bold"]),
      ),
      para(text("پررنگ", ["bold"]), text(" ~", ["strike"])),
    ],
  });
  // Para 1 content starts at 1: «این » 1..5, bold 5..9, « و » 9..12,
  // code 12..14, « » 14..15, italic 15..20 with bold 17..20.
  assert.deepEqual(shown(sample).slice(0, 8), [
    [5, "**", 1, false],
    [9, "**", 1, false],
    [12, "`", 1, false],
    // Code stretches too in TipTap (inclusive), so the caret is inside.
    [14, "`", 1, false],
    [15, "*", 1, false],
    [17, "**", 1, false],
    // Bold (inner) closes before italic (outer).
    [20, "**", 1, false],
    [20, "*", 1, false],
  ]);
  // Bold at the very start of a line is typed into: the caret is inside.
  // Para 2 starts at 21; its content at 22.
  assert.deepEqual(shown(sample).slice(8), [
    [22, "**", -1, false],
    [27, "**", 1, false],
    [27, "~~", 1, false],
    [29, "~~", 1, false],
  ]);
});

test("code blocks show no marks inside", () => {
  const sample = doc({
    type: "doc",
    content: [{ type: "codeBlock", content: [text("**x**")] }],
  });
  assert.deepEqual(markdownWidgets(sample, "rtl"), []);
});

test("the marks are not text: the checker's text map is unchanged", () => {
  const sample = doc({
    type: "doc",
    content: [
      heading(2, text("عنوان")),
      para(text("می" + ZWNJ + "روم "), text("کتاب", ["bold"])),
      {
        type: "orderedList",
        content: [item(para(text("یک"))), item(para(text("دو", ["italic"])))],
      },
      { type: "blockquote", content: [para(text("نقل"))] },
    ],
  });
  const plain = EditorState.create({ schema, doc: sample });
  const marked = EditorState.create({
    schema,
    doc: sample,
    plugins: [markdownMarksPlugin()],
  });
  assert.ok(markdownMarksKey.getState(marked)!.set.find().length > 0);
  const before = textMap(plain.doc);
  const after = textMap(marked.doc);
  assert.equal(after.text, before.text);
  for (let offset = 0; offset <= before.text.length; offset++)
    assert.equal(after.toPos(offset), before.toPos(offset));
  assert.ok(after.text.includes("می" + ZWNJ + "روم"));
});

test("the plugin can be switched off and keeps decorations in step", () => {
  const sample = doc({ type: "doc", content: [heading(1, text("سر"))] });
  let state = EditorState.create({
    schema,
    doc: sample,
    plugins: [markdownMarksPlugin()],
  });
  const plugin = state.plugins[0];
  assert.ok(plugin.props.decorations!.call(plugin, state));
  state = state.apply(state.tr.setMeta(markdownMarksKey, false));
  assert.equal(plugin.props.decorations!.call(plugin, state), null);
  assert.deepEqual(
    (plugin.props.attributes as (s: EditorState) => object).call(plugin, state),
    {},
  );
  state = state.apply(state.tr.setMeta(markdownMarksKey, true));
  state = state.apply(state.tr.insertText("x", 2));
  const found = markdownMarksKey.getState(state)!.set.find();
  // The heading itself carries its mark, from its start (0).
  assert.deepEqual(
    found.map((d) => [d.from, d.spec.markdown]),
    [[0, "#"]],
  );
});

function at(json: object, pos: number) {
  const state = EditorState.create({ schema, doc: doc(json) });
  return state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, pos)),
  );
}

test("Backspace at a heading's start makes it a paragraph", () => {
  const json = {
    type: "doc",
    content: [para(text("یک")), heading(2, text("دو"))],
  };
  const state = at(json, 5);
  // Without it, ProseMirror joins the heading into the line before.
  let joined: EditorState | undefined;
  joinBackward(state, (tr) => (joined = state.apply(tr)));
  assert.equal(joined!.doc.childCount, 1);
  let next: EditorState | undefined;
  assert.ok(backspaceMarkdown(state, (tr) => (next = state.apply(tr))));
  assert.deepEqual(next!.doc.toJSON(), {
    type: "doc",
    content: [para(text("یک")), para(text("دو"))],
  });
});

test("Backspace at a quote's start lifts the line out", () => {
  const json = {
    type: "doc",
    content: [
      para(text("یک")),
      { type: "blockquote", content: [para(text("دو")), para(text("سه"))] },
    ],
  };
  // «دو» starts at 4 + 1 (blockquote) + 1 (paragraph) = 6.
  const state = at(json, 6);
  let next: EditorState | undefined;
  assert.ok(backspaceMarkdown(state, (tr) => (next = state.apply(tr))));
  assert.deepEqual(next!.doc.toJSON(), {
    type: "doc",
    content: [
      para(text("یک")),
      para(text("دو")),
      { type: "blockquote", content: [para(text("سه"))] },
    ],
  });
  // Right after another quote, ProseMirror would merge the two quotes.
  const twoQuotes = {
    type: "doc",
    content: [
      { type: "blockquote", content: [para(text("یک"))] },
      { type: "blockquote", content: [para(text("دو"))] },
    ],
  };
  const quoted = at(twoQuotes, 8);
  let merged: EditorState | undefined;
  joinBackward(quoted, (tr) => (merged = quoted.apply(tr)));
  assert.equal(merged!.doc.childCount, 1);
  let lifted: EditorState | undefined;
  assert.ok(backspaceMarkdown(quoted, (tr) => (lifted = quoted.apply(tr))));
  assert.deepEqual(lifted!.doc.toJSON(), {
    type: "doc",
    content: [
      { type: "blockquote", content: [para(text("یک"))] },
      para(text("دو")),
    ],
  });
  // Not at the start, or in a plain paragraph: left to the usual keys.
  assert.equal(backspaceMarkdown(at(json, 7)), false);
  assert.equal(backspaceMarkdown(at(json, 1)), false);
});

test("«۱. » and «۳. » start a numbered list", () => {
  assert.ok(PERSIAN_ORDERED_LIST.test("۱. "));
  assert.ok(PERSIAN_ORDERED_LIST.test("١٢. "));
  assert.ok(!PERSIAN_ORDERED_LIST.test("۱."));
  assert.ok(!PERSIAN_ORDERED_LIST.test("الف ۱. "));
  assert.ok(!PERSIAN_ORDERED_LIST.test("1. ")); // StarterKit's own rule

  const rule = persianOrderedListRule(schema.nodes.orderedList);
  // As the input rule plugin runs it: «۳.» typed, then a space.
  const state = EditorState.create({
    schema,
    doc: doc({ type: "doc", content: [para(text("۳."))] }),
  });
  const tr = state.tr;
  const chainable = createChainableState({ state, transaction: tr });
  const match = PERSIAN_ORDERED_LIST.exec("۳. ")!;
  rule.handler({
    state: chainable,
    range: { from: 1, to: 3 },
    match: Object.assign(match, { data: undefined }) as any,
    commands: {} as any,
    chain: (() => ({ run: () => true })) as any,
    can: (() => ({})) as any,
  });
  const after = JSON.parse(JSON.stringify(state.apply(tr).doc.toJSON()));
  assert.deepEqual(after, {
    type: "doc",
    content: [
      {
        type: "orderedList",
        attrs: { start: 3, type: null },
        content: [item(para())],
      },
    ],
  });
});

// ---------- Markdown in ----------

const normal = (json: object) => doc(json).toJSON();

const sampleDoc = {
  type: "doc",
  content: [
    heading(1, text("سرو و Markdown")),
    para(
      text("این یک "),
      text("کتاب" + ZWNJ + "ها", ["bold"]),
      text(" است که می" + ZWNJ + "خوانم، با "),
      text("کج", ["italic"]),
      text("، "),
      text("خط خورده", ["strike"]),
      text(" و "),
      text("a*b", ["code"]),
      text(". English "),
      text("words", ["bold", "italic"]),
      text(" and a "),
      {
        type: "text",
        text: "link",
        marks: [{ type: "link", attrs: { href: "https://example.com/a" } }],
      },
      text(" with # and _ and [x]."),
    ),
    para(text("خط اول"), { type: "hardBreak" }, text("خط دوم")),
    heading(2, text("فهرست")),
    {
      type: "bulletList",
      content: [
        item(para(text("یک"))),
        item(para(text("دو")), {
          type: "bulletList",
          content: [item(para(text("دو و نیم")))],
        }),
      ],
    },
    para(text("1. not a list, and - not either")),
    {
      type: "orderedList",
      attrs: { start: 3 },
      content: [item(para(text("سه"))), item(para(text("چهار")))],
    },
    {
      type: "blockquote",
      content: [para(text("نقل" + ZWNJ + "قول")), para(text("دوم"))],
    },
    { type: "codeBlock", content: [text("const x = `y`;\n**not bold**")] },
    { type: "horizontalRule" },
    para(text("پایان.")),
  ],
};

test("Markdown out and back in gives the same document", () => {
  const md = toMarkdown(normal(sampleDoc));
  const parsed = parseMarkdown(md);
  doc(parsed).check();
  assert.deepEqual(normal(parsed), normal(sampleDoc));
  assert.ok(md.includes("**کتاب" + ZWNJ + "ها**"));
  // And again, from the parsed copy.
  assert.equal(toMarkdown(normal(parsed)), md);
});

test("pasted Markdown: Persian numbers, soft lines, plain addresses", () => {
  const parsed = normal(
    parseMarkdown(
      "## سلام\n\n۱. یک\n۲. دو\n\nسطر یک\nسطر دو https://example.com\n\n| a | b |\n|---|---|\n| 1 | 2 |",
    ),
  );
  assert.deepEqual(
    parsed,
    normal({
      type: "doc",
      content: [
        heading(2, text("سلام")),
        {
          type: "orderedList",
          content: [item(para(text("یک"))), item(para(text("دو")))],
        },
        para(
          text("سطر یک"),
          { type: "hardBreak" },
          text("سطر دو https://example.com"),
        ),
        // A table is kept as its text, not lost.
        para(
          text("| a | b |"),
          { type: "hardBreak" },
          text("|---|---|"),
          { type: "hardBreak" },
          text("| 1 | 2 |"),
        ),
      ],
    }),
  );
  // A script address loses its link, not its words.
  assert.deepEqual(
    normal(parseMarkdown("[بزن](javascript:alert(1)) و [این](https://a.ir)")),
    normal({
      type: "doc",
      content: [
        para(text("بزن و "), {
          type: "text",
          text: "این",
          marks: [{ type: "link", attrs: { href: "https://a.ir" } }],
        }),
      ],
    }),
  );
  assert.deepEqual(
    normal(parseMarkdown("")),
    normal({ type: "doc", content: [para()] }),
  );
});

test("only clear Markdown is read as Markdown", () => {
  for (const yes of [
    "# عنوان\nمتن",
    "* یک\n* دو",
    "# عنوان\n- یک\n- دو",
    "۱. یک\n۲. دو",
    "متن\n> نقل",
    "```\ncode\n```",
    "**یک** و **دو**",
    "ببینید [این](https://example.com) را",
  ])
    assert.equal(looksLikeMarkdown(yes), true, yes);
  for (const no of [
    "سلام دنیا",
    "- گفت: بیا.",
    // Persian dialogue, however long, is not a list.
    "- سلام، حالت خوب است؟\n- بله، ممنون.\n- کجا می‌روی؟",
    "#هشتگ و #دیگری",
    "یک **پررنگ** فقط",
    "قیمت ۵ * ۳ است",
    "2. تنها",
    "> فقط یک خط",
  ])
    assert.equal(looksLikeMarkdown(no), false, no);
});

test("Sarv's own clipboard and rich HTML are never re-read as Markdown", () => {
  const md = "۱) اول این‌که\n\n۲) دوم آن‌که";
  assert.equal(pastesAsMarkdown(md, ""), true);
  // Copied in Sarv: ProseMirror's HTML, AI marks and all.
  const copied =
    '<p data-pm-slice="1 0 []"><span data-ai="Claude" class="ai-text">' +
    "۱) اول این‌که</span></p><p>۲) دوم آن‌که</p>";
  assert.equal(pastesAsMarkdown(md, copied), false);
  assert.equal(pastesAsMarkdown("# سر\nمتن", "<h1>سر</h1><p>متن</p>"), false);
  assert.equal(pastesAsMarkdown("# سر\nمتن", "<pre># سر\nمتن</pre>"), true);
});

test("a paragraph starting with Persian digits stays a paragraph", () => {
  for (const content of [
    [para(text("۱. اول این‌که باید رفت."))],
    [para(text("۲) دوم"))],
    [para(text("12. twelve"))],
    [
      para(
        text("فهرست:"),
        { type: "hardBreak" },
        text("۱. اول"),
        { type: "hardBreak" },
        text("۲. دوم"),
      ),
    ],
  ]) {
    const json = { type: "doc", content };
    const md = toMarkdown(json);
    assert.deepEqual(normal(parseMarkdown(md)), normal(json), md);
  }
});

test("pasted Markdown fits where it lands", () => {
  // A list on an empty line: no empty line left behind.
  let state = at({ type: "doc", content: [para()] }, 1);
  state = state.apply(
    state.tr.replaceSelection(markdownSlice(schema, "- یک\n- دو")),
  );
  assert.deepEqual(state.doc.toJSON(), {
    type: "doc",
    content: [
      {
        type: "bulletList",
        content: [item(para(text("یک"))), item(para(text("دو")))],
      },
    ],
  });
  // A bold phrase mid-line joins the line.
  state = at({ type: "doc", content: [para(text("آغاز پایان"))] }, 6);
  state = state.apply(
    state.tr.replaceSelection(markdownSlice(schema, "**می" + ZWNJ + "رود** ")),
  );
  assert.deepEqual(state.doc.toJSON(), {
    type: "doc",
    content: [
      para(text("آغاز "), text("می" + ZWNJ + "رود", ["bold"]), text(" پایان")),
    ],
  });
});

test("inline marks are widgets that leave the caret alone; block marks are the block's attribute", () => {
  const state = EditorState.create({
    schema,
    doc: doc({
      type: "doc",
      content: [heading(2, text("سر ")), para(text("می" + ZWNJ, ["bold"]))],
    }),
    plugins: [markdownMarksPlugin()],
  });
  const found = markdownMarksKey.getState(state)!.set.find();
  assert.ok(found.length === 3);
  // No widget where the heading's text starts: phone keyboards composing
  // a word there would keep only its first letter.
  const [block] = found;
  assert.deepEqual([block.from, block.to, block.spec.markdown], [0, 5, "##"]);
  assert.deepEqual(
    (block as unknown as { type: { attrs: object } }).type.attrs,
    { "data-md": "##" },
  );
  for (const deco of found.slice(1)) {
    assert.equal(deco.from, deco.to);
    assert.equal(deco.spec.ignoreSelection, true);
    assert.deepEqual(deco.spec.marks, []);
    assert.equal(typeof deco.spec.key, "string");
    assert.equal(typeof deco.spec.side, "number");
  }
  // A bold run ending in a zero-width non-joiner keeps it inside the marks.
  assert.deepEqual(
    found.slice(1).map((d) => [d.from, d.spec.markdown, d.spec.side]),
    [
      [6, "**", -1],
      [9, "**", 1],
    ],
  );
});
