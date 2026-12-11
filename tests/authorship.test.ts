// AI authorship: text from AI keeps the mark until the writer rewrites it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Editor, getSchema, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { history, undo, redo } from "@tiptap/pm/history";
import { Slice } from "@tiptap/pm/model";
import {
  AiText,
  AI_META,
  aiContent,
  authorshipPlugin,
  authorshipShare,
  insertAi,
  safeBy,
  stripAi,
} from "../app/src/authorship";
import { toMarkdown } from "../app/src/export";
import { FixAsTyped, fixTransaction } from "../app/src/fix-as-typed";
import type { Located } from "../app/src/issues";

const schema = getSchema([StarterKit, AiText]);
const type = schema.marks.aiText;
const ai = (text: string, by = "Claude"): JSONContent => ({
  type: "text",
  text,
  marks: [{ type: "aiText", attrs: { by } }],
});
const plain = (text: string): JSONContent => ({ type: "text", text });
const para = (...content: JSONContent[]): JSONContent => ({
  type: "paragraph",
  content,
});

function stateOf(...content: JSONContent[]) {
  return EditorState.create({
    doc: schema.nodeFromJSON({ type: "doc", content }),
    plugins: [history(), authorshipPlugin(type)],
  });
}

/** The paragraph's text with AI letters in [brackets]. */
function show(state: EditorState) {
  let out = "";
  state.doc.descendants((node) => {
    if (!node.isText) return true;
    out += node.marks.some((mark) => mark.type.name === "aiText")
      ? `[${node.text}]`
      : node.text;
    return false;
  });
  return out;
}

/** Types `text` at `pos` the way the view does: with the marks there. */
function type_(state: EditorState, pos: number, text: string) {
  const $pos = state.doc.resolve(pos);
  const tr = state.tr.setSelection(TextSelection.create(state.doc, pos));
  tr.replaceWith(pos, pos, schema.text(text, $pos.marks()));
  return state.apply(tr);
}

test("the mark round-trips through JSON and HTML attributes", () => {
  const json = { type: "doc", content: [para(ai("سلام", "Claude"))] };
  const doc = schema.nodeFromJSON(json);
  assert.deepEqual(JSON.parse(JSON.stringify(doc.toJSON())), json);
  const spec = type.spec.toDOM!(doc.firstChild!.firstChild!.marks[0], true);
  assert.deepEqual(spec, [
    "span",
    { "data-ai": "Claude", class: "ai-text" },
    0,
  ]);
  const rule = type.spec.parseDOM![0];
  // Only Sarv's own markup, and only a provider's name in it.
  assert.equal(rule.tag, "span.ai-text[data-ai]");
  assert.equal(safeBy("Anthropic (Claude)"), "Anthropic (Claude)");
  assert.equal(safeBy("Claude (Sarv shared)"), "Claude (Sarv shared)");
  assert.equal(safeBy("evil.example/track?id=123"), "");
  assert.equal(safeBy("x".repeat(41)), "");
  assert.equal(safeBy(null), "");
});

test("typing inside an AI word makes only the typed letters human", () => {
  // «کتاب» at 1..5; type «ها» after «کت».
  const state = type_(stateOf(para(ai("کتاب"))), 3, "ها");
  assert.equal(show(state), "[کت]ها[اب]");
});

test("typing right after AI text is human", () => {
  let state = stateOf(para(ai("سلام")));
  state = type_(state, 5, " دنیا");
  assert.equal(show(state), "[سلام] دنیا");
});

test("a replacement keeps unchanged letters AI (a phone keyboard's word)", () => {
  // The keyboard rewrites «کتاب» as «کتاب‌ها» (with a half-space).
  const state = stateOf(para(ai("کتاب")));
  const tr = state.tr.replaceWith(
    1,
    5,
    schema.text("کتاب‌ها", [type.create({ by: "Claude" })]),
  );
  assert.equal(show(state.apply(tr)), "[کتاب]‌ها");
});

test("a fix or suggestion replacing AI letters is human", () => {
  const state = stateOf(para(ai("این کتاپ خوب است")));
  // «کتاپ» is at 5..9; fix to «کتاب».
  const tr = state.tr.replaceWith(
    5,
    9,
    schema.text("کتاب", [type.create({ by: "Claude" })]),
  );
  assert.equal(show(state.apply(tr)), "[این کتا]ب[ خوب است]");
});

test("a transaction tagged as AI keeps the mark", () => {
  const state = stateOf(para(plain("متن ")));
  const tr = state.tr
    .insert(5, schema.text("تازه", [type.create({ by: "Claude" })]))
    .setMeta(AI_META, true);
  assert.equal(show(state.apply(tr)), "متن [تازه]");
});

test("undoing a deletion of AI text brings it back as AI", () => {
  let state = stateOf(para(plain("من "), ai("و هوش")));
  state = state.apply(state.tr.delete(4, 9));
  assert.equal(show(state), "من ");
  undo(state, (tr) => (state = state.apply(tr)));
  assert.equal(show(state), "من [و هوش]");
  redo(state, (tr) => (state = state.apply(tr)));
  assert.equal(show(state), "من ");
});

test("undoing typing in AI text restores it whole", () => {
  let state = type_(stateOf(para(ai("کتاب"))), 3, "ها");
  undo(state, (tr) => (state = state.apply(tr)));
  assert.equal(show(state), "[کتاب]");
});

test("pasting or dropping a marked slice keeps it AI", () => {
  for (const event of ["paste", "drop"]) {
    const state = stateOf(para(plain("متن ")));
    const copied = schema.nodeFromJSON({
      type: "doc",
      content: [para(ai("نقل"))],
    });
    const slice = new Slice(copied.content, 1, 1);
    const tr = state.tr.replace(5, 5, slice).setMeta("uiEvent", event);
    assert.equal(show(state.apply(tr)), "متن [نقل]", event);
  }
});

test("aiContent marks every text node, deep and keeps other marks", () => {
  const out = aiContent(
    [
      para(plain("یک"), { type: "hardBreak" }),
      { type: "text", text: "دو", marks: [{ type: "bold" }] },
    ],
    "Groq",
  );
  assert.deepEqual(out, [
    para(ai("یک", "Groq"), { type: "hardBreak" }),
    {
      type: "text",
      text: "دو",
      marks: [{ type: "bold" }, { type: "aiText", attrs: { by: "Groq" } }],
    },
  ]);
  // Valid for the schema.
  schema.nodeFromJSON({ type: "doc", content: [out[0]] }).check();
});

test("share counts letters without whitespace; the half-space counts", () => {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: [para(plain("من "), ai("می‌روم")), para(plain("خانه"))],
  });
  // «من» 2, «می‌روم» 6 (with the half-space), «خانه» 4.
  assert.deepEqual(authorshipShare(doc), { ai: 6, total: 12, own: 50 });
  assert.deepEqual(
    authorshipShare(schema.nodeFromJSON({ type: "doc", content: [para()] })),
    {
      ai: 0,
      total: 0,
      own: 100,
    },
  );
});

test("stripAi removes only the AI mark", () => {
  const json: JSONContent = {
    type: "doc",
    content: [
      para(
        ai("هوش"),
        {
          type: "text",
          text: "پررنگ",
          marks: [{ type: "bold" }, { type: "aiText", attrs: { by: "x" } }],
        },
        plain(" خودم"),
      ),
    ],
  };
  assert.deepEqual(stripAi(json), {
    type: "doc",
    content: [
      para(
        plain("هوش"),
        { type: "text", text: "پررنگ", marks: [{ type: "bold" }] },
        plain(" خودم"),
      ),
    ],
  });
});

test("a changed emoji in AI text becomes human whole", () => {
  const state = stateOf(para(ai("خوب 😀")));
  // «😀» is two code units at 5..7; 😁 shares its high surrogate.
  const tr = state.tr.replaceWith(
    5,
    7,
    schema.text("😁", [type.create({ by: "Claude" })]),
  );
  assert.equal(show(state.apply(tr)), "[خوب ]😁");
});

test("insertAi puts rewrite results in as AI, in one block or across blocks", () => {
  const editor = new Editor({
    element: null,
    extensions: [StarterKit, AiText],
    content: { type: "doc", content: [para(plain("یک دو سه"))] },
  });
  // Within one paragraph: lines become line breaks (as main.ts builds them).
  insertAi(
    editor,
    { from: 4, to: 6 },
    [plain("چهار"), { type: "hardBreak" }, plain("پنج")],
    "Claude",
  );
  const block: JSONContent[] = editor.getJSON().content![0].content!;
  assert.deepEqual(
    block.map((node) => [node.type, node.text, node.marks?.[0]?.attrs?.by]),
    [
      ["text", "یک ", undefined],
      ["text", "چهار", "Claude"],
      ["hardBreak", undefined, undefined],
      ["text", "پنج", "Claude"],
      ["text", " سه", undefined],
    ],
  );
  // Across blocks: each line its own paragraph.
  const size = editor.state.doc.content.size;
  insertAi(
    editor,
    { from: 0, to: size },
    [para(plain("الف")), para(plain("ب"))],
    "Groq",
  );
  assert.equal(show(editor.state), "[الف][ب]");
  assert.equal(editor.state.doc.childCount, 2);
  editor.destroy();
});

/** Pastes `slice` at `pos` as the view does: the clipboard is read first
 * (`read` names the hook that ran), then the paste is dispatched. */
function paste(
  state: EditorState,
  read: "text" | "html" | "html-pm" | "drag",
  apply: (tr: ReturnType<EditorState["tr"]["setMeta"]>) => void,
) {
  const plugin = state.plugins.find((p) => p.props.transformPasted)!;
  const { props } = plugin;
  const view = {} as never;
  if (read === "text")
    props.transformPastedText!.call(plugin, "x", false, view);
  if (read === "html")
    props.transformPastedHTML!.call(plugin, "<p>x</p>", view);
  if (read === "html-pm")
    props.transformPastedHTML!.call(
      plugin,
      '<p data-pm-slice="1 1 []">x</p>',
      view,
    );
  props.transformPasted!.call(plugin, Slice.empty, view, read === "text");
  const tr = state.tr.setMeta("uiEvent", read === "drag" ? "drop" : "paste");
  apply(tr);
  return state.apply(tr);
}

test("plain text pasted inside AI text is the writer's", () => {
  const state = stateOf(para(ai("آغاز پایان")));
  // ProseMirror gives plain text the marks where it lands.
  const marks = state.doc.resolve(5).marks();
  const after = paste(state, "text", (tr) =>
    tr.replaceWith(5, 5, schema.text(" خودم", marks)),
  );
  assert.equal(show(after), "[آغاز] خودم[ پایان]");
});

test("pasted HTML is AI's only when it was copied in Sarv", () => {
  const copied = schema.nodeFromJSON({
    type: "doc",
    content: [para(ai("نقل"))],
  });
  const slice = new Slice(copied.content, 1, 1);
  for (const [read, expected] of [
    ["html", "متن نقل"],
    ["html-pm", "متن [نقل]"],
    ["drag", "متن [نقل]"],
  ] as const) {
    const state = stateOf(para(plain("متن ")));
    const after = paste(state, read, (tr) => tr.replace(5, 5, slice));
    assert.equal(show(after), expected, read);
  }
});

test("a letter typed over a selected AI word is the writer's", () => {
  // Even when the old word began or ended with it (a shared prefix).
  for (const letter of ["خ", "ب", "ز"]) {
    let state = stateOf(para(ai("کتاب خوب است")));
    state = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, 6, 9)),
    );
    state = state.apply(state.tr.insertText(letter));
    assert.equal(show(state), `[کتاب ]${letter}[ است]`, letter);
  }
});

test("the own share never rounds to 100% or 0% while both wrote", () => {
  const share = (aiText: string, own: string) =>
    authorshipShare(
      schema.nodeFromJSON({
        type: "doc",
        content: [para(ai(aiText), plain(own))],
      }),
    ).own;
  assert.equal(share("ب", "الف".repeat(100)), 99);
  assert.equal(share("الف".repeat(100), "ب"), 1);
  assert.equal(share("ب", "الف"), 75);
});

test("stripAi joins text that only authorship kept apart", () => {
  const bold = { type: "bold" };
  const json: JSONContent = {
    type: "doc",
    content: [
      para(
        { type: "text", text: "می‌رو", marks: [bold] },
        {
          type: "text",
          text: "م",
          marks: [bold, { type: "aiText", attrs: { by: "x" } }],
        },
        ai(" خانه"),
      ),
    ],
  };
  const stripped = stripAi(json);
  assert.deepEqual(stripped.content![0].content, [
    { type: "text", text: "می‌روم", marks: [bold] },
    plain(" خانه"),
  ]);
  assert.equal(toMarkdown(stripped).trim(), "**می‌روم** خانه");
});

test("fix-as-you-type still fixes a word typed inside AI text", () => {
  for (const marked of [false, true]) {
    const editor = new Editor({
      element: null,
      extensions: [StarterKit, AiText, FixAsTyped],
      content: { type: "doc", content: [para()] },
    });
    const s = editor.schema;
    const marks = marked ? [s.marks.aiText.create({ by: "C" })] : [];
    const doc = s.node("doc", null, [
      s.node("paragraph", null, [s.text("آغاز پایان", marks)]),
    ]);
    let state = EditorState.create({
      doc,
      plugins: editor.extensionManager.plugins,
    });
    state = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, 6)),
    );
    // Letter by letter, as the view types: each takes the marks there, and
    // authorship then takes the AI mark off in a transaction of its own.
    for (const char of "کتاپ ") {
      const pos = state.selection.from;
      const tr = state.tr.replaceWith(
        pos,
        pos,
        s.text(char, state.doc.resolve(pos).marks()),
      );
      state = state.applyTransaction(tr).state;
    }
    const issue = {
      from: 6,
      to: 10,
      original: "کتاپ",
      replacements: ["کتاب"],
      autoFix: true,
    } as unknown as Located;
    const fix = fixTransaction(state, [issue]);
    assert.ok(fix, `a fix is made (AI text: ${marked})`);
    assert.ok(state.apply(fix).doc.textContent.startsWith("آغاز کتاب "));
    editor.destroy();
  }
});
