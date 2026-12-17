/**
 * Sarv, the app: one code base for the website and the iOS and Android apps.
 * A Persian editor with Sarv's checker, rewriting, dictation and export.
 */
import { Editor, createDocument, type JSONContent } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder, CharacterCount } from "@tiptap/extensions";
import { Mapping } from "@tiptap/pm/transform";
import { getSettings, updateSettings, type Settings } from "../../src/shared";
import { setUiLanguage, t } from "../../src/i18n";
import { themeStyles, resolvedTheme } from "../../src/theme";
import { DEFAULT_FONT, FONTS, fontStack } from "../../src/fonts";
import { api, errorMessage, isNative, onSignedOut, type User } from "./api";
import { check } from "./checker";
import { Issues, issueState, issuesKey, locate, type Located } from "./issues";
import { FixAsTyped, fixCards, fixTransaction, refuse } from "./fix-as-typed";
import { closeHistory } from "@tiptap/pm/history";
import { textMap } from "./text-map";
import {
  createDoc,
  deleteDoc,
  exportAll,
  importAll,
  keepStorage,
  listDocs,
  loadDoc,
  saveDoc,
  titleOf,
} from "./docs";
import { fileName, saveFile, toDocx, toMarkdown, toText } from "./export";
import {
  modelOnServer,
  record,
  speech,
  type LiveTranscription,
  type Recording,
} from "./dictation";
import { dictationDraft } from "./dictation-draft";
import { BlockDirection } from "./direction";
import { MarkdownMarks, setShowMarkdown } from "./markdown-marks";
import { looksLikeMarkdown, parseMarkdown, pasteMarkdown } from "./markdown-io";
import { AiText, authorshipShare, insertAi, stripAi } from "./authorship";
import { AiInk, hueOf, stepFor } from "./ai-ink";
import { createPreview } from "./preview";
import { createSelectionBar, type SelectionBar } from "./selection-bar";
import { changedShare, wordDiff } from "./word-diff";
import { Focus, focusModeOf, type FocusMode } from "./focus";
import { Typewriter } from "./typewriter";
import { readingMinutes, wordCount } from "./reading-stats";
import { loginView } from "./login-view";
import { el, iconButton, ICONS, toast } from "./dom";
import { migrateLegacyStorage } from "../../src/legacy-storage";

// Documents and settings saved while Sarv was called Vira. Not on the static
// website: its origin (github.io) is shared with other sites.
if (!SARV_STATIC) migrateLegacyStorage();
setUiLanguage("fa");
document.documentElement.lang = "fa";
document.documentElement.dir = "rtl";
const themeStyle = el("style", {}, themeStyles);
document.head.append(themeStyle);

let settings: Settings;
let user: User | null = null;
let editor: Editor | null = null;
let currentId = "";
/** The document now in the editor; empty while one is being opened. */
let loadedId = "";
const ignored = new Set<string>();

const root = el("div", { id: "app" });
document.body.append(root);

function applyLook() {
  document.documentElement.dataset.theme = resolvedTheme(settings.theme);
  document.documentElement.style.setProperty(
    "--font",
    fontStack(settings.font),
  );
  // The text column reads in Vazirmatn, a quieter face for long Persian
  // text, unless the writer picked another face; Estedad stays the UI's.
  document.documentElement.style.setProperty(
    "--write-font",
    fontStack(settings.font === DEFAULT_FONT ? "vazirmatn" : settings.font),
  );
  root.classList.toggle("show-ai", settings.showAi);
  root.classList.toggle("ai-spectrum", settings.aiInk === "spectrum");
}

async function start() {
  settings = await getSettings();
  applyLook();
  matchMedia("(prefers-color-scheme: dark)").addEventListener(
    "change",
    applyLook,
  );
  keepStorage();
  // The static website has no server and no accounts. (An `else`, not an
  // early return, so the static build leaves the sign-in code out.)
  if (SARV_STATIC) showEditor();
  else {
    onSignedOut(() => showLogin());
    try {
      user = await api.me();
      showEditor();
    } catch {
      showLogin();
    }
  }
}

function showLogin() {
  cancelDictation();
  flushSave();
  loadedId = "";
  editor?.destroy();
  editor = null;
  user = null;
  root.replaceChildren(
    loginView((signedIn) => {
      user = signedIn;
      showEditor();
    }),
  );
}

// ---------- Layout ----------

const status = el("span", { className: "status", "aria-live": "polite" });
const docTitle = el("span", { className: "doc-title" });
const docList = el("nav", { className: "doc-list", "aria-label": "نوشته‌ها" });
const panel = el("aside", { className: "panel", "aria-label": "پیشنهادها" });
const sheet = el("div", { className: "sheet-layer", hidden: true });
/** Words, reading time and the writer's own share, under the column. */
const writeFooter = el("div", {
  className: "write-footer",
  "aria-live": "off",
});
const viewMenu = el("div", {
  className: "view-menu",
  role: "dialog",
  "aria-label": t("view.menu"),
  hidden: true,
});
const viewButton = iconButton("view", t("view.menu"), () => toggleViewMenu());
viewButton.setAttribute("aria-expanded", "false");
/** Opens .md and .txt files as new documents. */
const openFile = el("input", {
  type: "file",
  accept: ".md,.markdown,.txt,text/markdown,text/plain",
  hidden: true,
});
openFile.onchange = async () => {
  const file = openFile.files?.[0];
  openFile.value = "";
  if (file) await openTextFile(file);
};

/** The PDF preview, beside the text. */
const preview = createPreview({
  source: () => (editor?.view.dom as HTMLElement | undefined) ?? null,
  title: () =>
    editor ? titleOf(editor.getText({ blockSeparator: "\n" })) : "",
  settings: () => settings.print,
  save: (patch) => {
    settings = { ...settings, print: { ...settings.print, ...patch } };
    void saveSetting({ print: settings.print });
  },
  writeFont: () =>
    fontStack(settings.font === DEFAULT_FONT ? "vazirmatn" : settings.font),
  onClose: () => togglePreview(false),
});
// The app views have no print dialog: their preview only shows the pages.
if (isNative) preview.element.querySelector(".pv-print")?.remove();
const previewButton = iconButton("page", t("preview.open"), () =>
  togglePreview(),
);
previewButton.setAttribute("aria-pressed", "false");

function togglePreview(open = !preview.open) {
  // Focus mode is only the page; the preview leaves it.
  if (open && editor && focusModeOf(editor.state) !== "off")
    editor.commands.setFocusMode("off");
  root.classList.toggle("previewing", open);
  root.classList.remove("show-panel");
  previewButton.setAttribute("aria-pressed", String(open));
  if (open) preview.show();
  else {
    // Back to the button only from inside the pane; the writer typing
    // beside it keeps the keyboard.
    const inside = preview.element.contains(document.activeElement);
    preview.hide();
    if (inside) previewButton.focus({ preventScroll: true });
  }
}

function showEditor() {
  const sidebar = el(
    "div",
    { className: "sidebar" },
    el(
      "div",
      { className: "sidebar-head" },
      el("img", { src: "brand/logo.svg", alt: "", className: "brand" }),
      el("strong", {}, "سرو"),
      iconButton("open", t("file.openMarkdown"), () => openFile.click()),
      iconButton("plus", "نوشتهٔ تازه", () => openDoc(createDoc()), "icon"),
      openFile,
    ),
    docList,
  );
  const menu = iconButton("menu", "نوشته‌ها", () =>
    root.classList.toggle("show-docs"),
  );
  menu.classList.add("only-narrow");
  const mic = iconButton(
    "mic",
    "نوشتن با صدا",
    () => void dictate(),
    "icon mic",
  );
  const header = el(
    "header",
    { className: "topbar" },
    menu,
    el("div", { className: "title-group" }, docTitle, status),
    el(
      "div",
      { className: "actions" },
      mic,
      viewButton,
      previewButton,
      iconButton("sparkle", "بازنویسی و ترجمه", () => openRewrite()),
      iconButton("download", "خروجی", () => openExport()),
      iconButton("gear", "تنظیمات", () => openSettings()),
    ),
  );
  const toolbar = formatBar();
  const surface = el("div", { className: "surface" });
  const page = el("div", { className: "page" }, surface);
  const workspace = el("main", { className: "workspace" });
  selectionBar = makeSelectionBar(workspace, page);
  const suggestionsToggle = el(
    "button",
    { type: "button", className: "suggestions-toggle only-narrow" },
    "پیشنهادها",
  );
  suggestionsToggle.onclick = () => root.classList.toggle("show-panel");
  root.replaceChildren(
    sidebar,
    (workspace.append(
      header,
      toolbar,
      page,
      // Before the toggle: the footer's background would cover it.
      writeFooter,
      suggestionsToggle,
      // Outside the top bar, which focus mode dims.
      viewMenu,
      selectionBar.element,
    ),
    workspace),
    panel,
    preview.element,
    sheet,
  );
  root.onclick = (event) => {
    if ((event.target as HTMLElement).closest(".sidebar a"))
      root.classList.remove("show-docs");
  };
  // The footer comes back when the pointer moves.
  root.onmousemove = () => {
    if (!root.classList.contains("typing")) return;
    root.classList.remove("typing");
    renderStats();
    foldPanel();
  };
  const docs = listDocs();
  currentId = docs[0]?.id ?? createDoc();
  mountEditor(surface);
  if (settings.focusMode !== "off") onFocusChange(settings.focusMode, "off");
  openDoc(currentId);
}

// ---------- View: focus, typewriter, Markdown marks, AI text ----------

function toggleViewMenu(open = viewMenu.hidden) {
  viewMenu.hidden = !open;
  if (open) selectionBar?.hide();
  viewButton.setAttribute("aria-expanded", String(open));
  if (open) {
    renderViewMenu();
    viewMenu.querySelector<HTMLElement>("button, input")?.focus();
  }
}

const outsideViewMenu = (target: Node) =>
  !viewMenu.contains(target) && !viewButton.contains(target);

// A click anywhere else closes the view menu.
addEventListener("pointerdown", (event) => {
  if (!viewMenu.hidden && outsideViewMenu(event.target as Node))
    toggleViewMenu(false);
});
// So does Tab moving on past it: it is a popover, and must not stay open
// behind the keyboard. Only a real move elsewhere counts: redrawing the
// menu drops focus to nowhere for a moment.
viewMenu.addEventListener("focusout", (event) => {
  const next = event.relatedTarget as Node | null;
  if (next && outsideViewMenu(next)) toggleViewMenu(false);
});

function renderViewMenu() {
  if (!editor) return;
  const mode = focusModeOf(editor.state);
  const modes = el(
    "div",
    { className: "segmented", role: "group", "aria-label": t("view.focus") },
    ...(["off", "sentence", "paragraph"] as const).map((each) => {
      const button = el(
        "button",
        { type: "button", "aria-pressed": String(each === mode) },
        t(`view.focus.${each}`),
      );
      // Choosing a focus mode goes back to writing.
      button.onclick = () => {
        toggleViewMenu(false);
        editor?.chain().focus().setFocusMode(each).run();
      };
      return button;
    }),
  );
  const toggle = (
    label: string,
    hint: string,
    checked: boolean,
    change: (on: boolean) => void,
  ) => {
    const box = el("input", { type: "checkbox", checked });
    box.onchange = () => change(box.checked);
    return el(
      "label",
      { className: "view-toggle" },
      box,
      el("span", {}, el("span", {}, label), el("small", {}, hint)),
    );
  };
  const mod = /Mac|iP(hone|ad|od)/.test(navigator.platform) ? "⌘" : "Ctrl";
  // Keys read left to right, apart from the Persian around them.
  const key = (letter: string) =>
    el("kbd", { dir: "ltr" }, `${mod}+Shift+${letter}`);
  viewMenu.replaceChildren(
    el("h3", {}, t("view.focus")),
    modes,
    el("p", { className: "muted small" }, t("view.focus.hint")),
    toggle(
      t("view.typewriter"),
      t("view.typewriter.hint"),
      editor.storage.typewriter.scroller.enabled,
      (on) => editor?.commands.setTypewriter(on),
    ),
    toggle(
      t("view.showMarkdown"),
      t("view.showMarkdown.hint"),
      settings.showMarkdown,
      (on) => {
        if (editor) setShowMarkdown(editor.view, on);
        void saveSetting({ showMarkdown: on });
      },
    ),
    toggle(t("view.showAi"), t("view.showAi.hint"), settings.showAi, (on) => {
      root.classList.toggle("show-ai", on);
      void saveSetting({ showAi: on });
    }),
    inkChoice(),
    el("h3", {}, t("view.themeAndFont")),
    themeChoice(true),
    fontPicker(true),
    (() => {
      const all = el(
        "button",
        { type: "button", className: "view-all" },
        drawnIcon("gear"),
        t("settings.all"),
      );
      all.onclick = () => {
        toggleViewMenu(false);
        void openSettings();
      };
      return all;
    })(),
    // The apps' views have no keyboard shortcuts to speak of.
    ...(isNative
      ? []
      : [
          el(
            "p",
            { className: "muted small shortcuts" },
            `${t("view.focus")} `,
            key("F"),
            `${t("stats.separator")}${t("view.typewriter")} `,
            key("T"),
          ),
        ]),
  );
}

/** Spectrum or soft: how AI text is inked. */
function inkChoice() {
  return el(
    "div",
    { className: "view-ink" },
    el("span", {}, t("view.aiInk")),
    el(
      "div",
      { className: "segmented", role: "group", "aria-label": t("view.aiInk") },
      ...(["spectrum", "soft"] as const).map((ink) => {
        const button = el(
          "button",
          { type: "button", "aria-pressed": String(settings.aiInk === ink) },
          el("i", { className: `swatch swatch-${ink}`, "aria-hidden": "true" }),
          t(`view.aiInk.${ink}`),
        );
        button.onclick = () => {
          root.classList.toggle("ai-spectrum", ink === "spectrum");
          void saveSetting({ aiInk: ink });
          settings = { ...settings, aiInk: ink };
          renderViewMenu();
          viewMenu
            .querySelector<HTMLElement>(`.view-ink [aria-pressed="true"]`)
            ?.focus();
        };
        return button;
      }),
    ),
  );
}

/** Settings saved one after another: each save reads the last one's. */
let saving = Promise.resolve();
function saveSetting(patch: Partial<Settings>) {
  saving = saving.then(async () => {
    settings = await updateSettings(patch);
  });
  return saving;
}

/** Typewriter scrolling that focus mode turned on, not the writer; it goes
 * off again when focus ends, and is never saved. */
let typewriterByFocus = false;

function onFocusChange(mode: FocusMode, previous: FocusMode) {
  root.classList.toggle("focusing", mode !== "off");
  if (mode !== "off" && preview.open) togglePreview(false);
  root.classList.remove("show-docs", "show-panel");
  if (settings.focusMode !== mode) void saveSetting({ focusMode: mode });
  if (!viewMenu.hidden) renderViewMenu();
  if (!editor) return;
  if (
    previous === "off" &&
    settings.typewriterInFocus &&
    !editor.storage.typewriter.scroller.enabled
  ) {
    typewriterByFocus = true;
    editor.commands.setTypewriter(true, true);
  } else if (mode === "off" && typewriterByFocus) {
    typewriterByFocus = false;
    editor.commands.setTypewriter(false, true);
  }
}

/** The quiet footer: words and reading time, and the writer's own share
 * once some of the text came from AI. */
function renderStats() {
  if (!editor) return;
  const { doc } = editor.state;
  const words = wordCount(doc.textBetween(0, doc.content.size, "\n", "\n"));
  if (!words) {
    writeFooter.textContent = "";
    return;
  }
  const share = authorshipShare(doc);
  const parts: [string, string][] = [
    ["", t(words === 1 ? "stats.word" : "stats.words", { n: words })],
    [
      // Phones drop it to keep the footer on one line.
      "stat-time",
      // 200 words a minute, as reading-stats.ts counts.
      words < 200
        ? t("stats.underMinute")
        : t("stats.minutes", { n: readingMinutes(words) }),
    ],
  ];
  if (share.ai) parts.push(["", t("stats.own", { n: share.own })]);
  writeFooter.replaceChildren(
    ...parts.map(([className, text], index) =>
      el("span", { className }, index ? t("stats.separator") + text : text),
    ),
  );
}

function renderDocList() {
  const docs = listDocs();
  docList.replaceChildren(
    ...docs.map((doc) => {
      const link = el(
        "a",
        {
          href: "#",
          className: doc.id === currentId ? "current" : "",
          "aria-current": doc.id === currentId ? "page" : undefined,
        },
        el("span", {}, doc.title || "بی‌عنوان"),
        el("small", {}, new Date(doc.updated).toLocaleDateString("fa-IR")),
      );
      link.onclick = (event) => {
        event.preventDefault();
        openDoc(doc.id);
      };
      const remove = iconButton("trash", "پاک کردن", () => {
        if (!confirm(`«${doc.title || "بی‌عنوان"}» پاک شود؟ برگرداندنی نیست.`))
          return;
        if (doc.id === loadedId) loadedId = "";
        deleteDoc(doc.id);
        if (doc.id === currentId) openDoc(listDocs()[0]?.id ?? createDoc());
        else renderDocList();
      });
      return el("div", { className: "doc-item" }, link, remove);
    }),
  );
}

// The format buttons show what they do: «ب» set bold, «خ» set slanted, the
// word for a heading, and drawn marks for lists and quotes. Each one shows
// when the text at the caret already has its style.
const formatButtons: { node: HTMLButtonElement; active: () => boolean }[] = [];

// ---------- The selection bar ----------

let selectionBar: SelectionBar | null = null;

/** Rewrites one tap away; "more" opens the sheet with every tone. */
const BAR_TONES = ["improve", "concise", "formal"] as const;

function makeSelectionBar(container: HTMLElement, scroller: HTMLElement) {
  const chain = () => editor!.chain().focus();
  const is = (name: string, attrs?: Record<string, unknown>) => () =>
    editor?.isActive(name, attrs) ?? false;
  const drawn = (icon: keyof typeof ICONS) => {
    const span = el("span", { className: "drawn" });
    span.innerHTML = ICONS[icon];
    return span;
  };
  return createSelectionBar({
    editor: () => editor,
    container,
    scroller,
    blocked: () =>
      !sheet.hidden || !viewMenu.hidden || !!recording || starting,
    label: t("bar.label"),
    groups: [
      [
        {
          content: "ب",
          title: "پررنگ",
          run: () => chain().toggleBold().run(),
          active: is("bold"),
          className: "glyph bold",
        },
        {
          content: "خ",
          title: "کج",
          run: () => chain().toggleItalic().run(),
          active: is("italic"),
          className: "glyph italic",
        },
        {
          content: "عنوان",
          title: "عنوان",
          run: () => chain().toggleHeading({ level: 2 }).run(),
          active: is("heading", { level: 2 }),
          className: "word",
        },
        {
          content: drawn("quote"),
          title: "نقل‌قول",
          run: () => chain().toggleBlockquote().run(),
          active: is("blockquote"),
          className: "flip",
        },
      ],
      [
        ...BAR_TONES.map((style, index) => ({
          content: index
            ? t(`bar.${style}`)
            : el(
                "span",
                { className: "bar-ai" },
                drawn("sparkle"),
                t(`bar.${style}`),
              ),
          title: t(`rewrite.${style}` as any),
          run: () => openRewrite({ style }),
          className: "bar-tone",
        })),
        {
          content: t("bar.translate"),
          title: t("bar.translateTitle"),
          run: () => openRewrite({ target: "auto" }),
          className: "bar-tone",
        },
        {
          content: drawn("more"),
          title: t("bar.more"),
          run: () => openRewrite(),
          className: "bar-more",
        },
      ],
    ],
  });
}

function formatBar() {
  const button = (
    content: string | Node,
    title: string,
    run: () => void,
    active: () => boolean,
    className = "",
  ) => {
    const node = el(
      "button",
      {
        type: "button",
        title,
        "aria-label": title,
        "aria-pressed": "false",
        className,
      },
      content,
    ) as HTMLButtonElement;
    node.onmousedown = (event) => event.preventDefault();
    node.onclick = run;
    formatButtons.push({ node, active });
    return node;
  };
  const drawn = (icon: keyof typeof ICONS) => {
    const span = el("span", { className: "drawn" });
    span.innerHTML = ICONS[icon];
    return span;
  };
  const chain = () => editor!.chain().focus();
  const is = (name: string, attrs?: Record<string, unknown>) => () =>
    editor?.isActive(name, attrs) ?? false;
  const gap = () => el("span", { className: "gap", "aria-hidden": "true" });
  return el(
    "div",
    { className: "format-bar", role: "toolbar", "aria-label": "قالب‌بندی" },
    el(
      "div",
      { className: "format-row" },
      button(
        "ب",
        "پررنگ",
        () => chain().toggleBold().run(),
        is("bold"),
        "glyph bold",
      ),
      button(
        "خ",
        "کج",
        () => chain().toggleItalic().run(),
        is("italic"),
        "glyph italic",
      ),
      gap(),
      button(
        "عنوان",
        "عنوان",
        () => chain().toggleHeading({ level: 2 }).run(),
        is("heading", { level: 2 }),
        "word",
      ),
      gap(),
      button(
        drawn("list"),
        "فهرست",
        () => chain().toggleBulletList().run(),
        is("bulletList"),
        "flip",
      ),
      button(
        drawn("numbered"),
        "فهرست شماره‌دار",
        () => chain().toggleOrderedList().run(),
        is("orderedList"),
        "flip",
      ),
      button(
        drawn("quote"),
        "نقل‌قول",
        () => chain().toggleBlockquote().run(),
        is("blockquote"),
        "flip",
      ),
    ),
  );
}

function updateFormatButtons() {
  for (const { node, active } of formatButtons)
    node.setAttribute("aria-pressed", String(active()));
}

// ---------- Editor ----------

let checkTimer: ReturnType<typeof setTimeout> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let pendingMapping: Mapping | null = null;
let checkRun = 0;
let typingTimer: ReturnType<typeof setTimeout> | undefined;

function mountEditor(surface: HTMLElement) {
  editor = new Editor({
    element: surface,
    textDirection: "auto",
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      Placeholder.configure({ placeholder: "بنویسید یا بچسبانید…" }),
      CharacterCount,
      BlockDirection,
      MarkdownMarks.configure({ show: settings.showMarkdown }),
      AiText,
      AiInk,
      Issues,
      FixAsTyped,
      Focus.configure({
        mode: settings.focusMode,
        // Escape closes an open sheet or the view menu first.
        canLeave: () =>
          sheet.hidden && viewMenu.hidden && !selectionBar?.visible,
        onChange: (mode, previous) => onFocusChange(mode, previous),
      }),
      Typewriter.configure({
        enabled: settings.typewriter,
        // Only the writer's own changes; focus mode's are quiet.
        onChange: (on) => {
          typewriterByFocus = false;
          if (!viewMenu.hidden) renderViewMenu();
          void saveSetting({ typewriter: on });
        },
      }),
    ],
    editorProps: {
      attributes: {
        class: "editor",
        spellcheck: "false",
        autocorrect: "off",
        autocapitalize: "off",
        "aria-label": "متن",
      },
      handleClick(view, pos, event) {
        const target = (event.target as HTMLElement).closest<HTMLElement>(
          "[data-issue]",
        );
        setActive(target?.dataset.issue ?? null, !!target);
        return false;
      },
      // Plain text that reads as Markdown comes in formatted; rich paste
      // and other text paste as before.
      handlePaste: (view, event) => pasteMarkdown(view, event),
    },
    onUpdate: () => {
      scheduleCheck();
      scheduleSave();
      preview.changed();
      // The footer steps aside while the writer types.
      root.classList.add("typing");
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => {
        root.classList.remove("typing");
        renderStats();
        foldPanel();
      }, 1200);
    },
    onTransaction: ({ transaction }) => {
      if (pendingMapping && transaction.docChanged)
        pendingMapping.appendMapping(transaction.mapping);
      // Redraw cards only when the findings change; a new active card only
      // moves a class, so a card under the pointer is never replaced.
      const { issues, active } = issueState(editor!.state);
      if (issues !== shownIssues) renderPanel();
      else if (active !== shownActive) markActive(active);
      updateFormatButtons();
      selectionBar?.update(transaction.docChanged);
    },
  });
}

function openDoc(id: string) {
  if (!editor) return;
  flushSave();
  // Nothing is saved until this document is in the editor.
  loadedId = "";
  currentId = id;
  const content = loadDoc(id) ?? {
    type: "doc",
    content: [{ type: "paragraph" }],
  };
  // A fresh editor state: undo never reaches into another document.
  editor.view.updateState(
    EditorState.create({
      doc: createDocument(content, editor.schema),
      plugins: editor.state.plugins,
    }),
  );
  loadedId = id;
  dirty = false;
  ignored.clear();
  renderDocList();
  docTitle.textContent =
    listDocs().find((doc) => doc.id === id)?.title || "بی‌عنوان";
  root.classList.remove("show-docs");
  renderStats();
  preview.changed();
  void runCheck();
}

/** Unsaved edits in the open document. */
let dirty = false;

function scheduleSave() {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 500);
}

function flushSave() {
  clearTimeout(saveTimer);
  if (!editor || !loadedId || !dirty) return;
  dirty = false;
  const title = titleOf(editor.getText({ blockSeparator: "\n" }));
  try {
    saveDoc(loadedId, editor.getJSON(), title);
  } catch {
    toast(
      "جای ذخیره پر است. از نوشته‌ها پشتیبان بگیرید و چند نوشته را پاک کنید.",
    );
  }
  docTitle.textContent = title || "بی‌عنوان";
  renderDocList();
}
addEventListener("pagehide", flushSave);
// The apps can be closed from the background without a pagehide.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushSave();
});
// Another tab or window changed the documents.
addEventListener("storage", (event) => {
  if (!editor) return;
  if (event.key === "sarv.docs") renderDocList();
  if (!loadedId || event.key !== `sarv.doc.${loadedId}`) return;
  if (event.newValue === null) {
    loadedId = "";
    clearTimeout(saveTimer);
    toast("این نوشته در پنجرهٔ دیگری پاک شد.");
    openDoc(listDocs()[0]?.id ?? createDoc());
  } else if (!dirty) openDoc(loadedId);
  else
    toast(
      "این نوشته در پنجرهٔ دیگری هم تغییر کرد؛ نسخهٔ این پنجره ذخیره می‌شود.",
    );
});

/** Asks left while the context model is still scoring the document. */
let pendingTries = 10;

function scheduleCheck() {
  clearTimeout(checkTimer);
  pendingTries = 10;
  checkTimer = setTimeout(() => void runCheck(), 700);
}

async function runCheck() {
  if (!editor) return;
  const run = ++checkRun;
  const doc = editor.state.doc;
  const map = textMap(doc);
  pendingMapping = new Mapping();
  const mapping = pendingMapping;
  if (!map.text.trim()) {
    editor.view.dispatch(editor.state.tr.setMeta(issuesKey, { issues: [] }));
    status.textContent = "";
    return;
  }
  status.textContent = "در حال بررسی…";
  try {
    const { issues: found, pending } = await check(
      map.text,
      {
        dictionary: settings.dictionary,
        categories: settings.categories,
        persianRegister: settings.persianRegister,
        englishInLatin: settings.englishInLatin,
      },
      () => run === checkRun,
    );
    if (run !== checkRun || !editor) return;
    const located = locate(doc, found, mapping, editor.state.doc).filter(
      (issue) => !ignored.has(ignoreKey(issue)),
    );
    // Typos Sarv is sure of, in words just typed: fixed now, and checked again.
    const fixed =
      settings.fixAsYouType && editor.isFocused && !editor.view.composing
        ? fixTransaction(editor.state, located)
        : null;
    if (fixed) {
      editor.view.dispatch(fixed);
      // Typing that follows starts its own step in Undo, so Undo takes back
      // the fix alone.
      editor.view.dispatch(closeHistory(editor.state.tr));
      return;
    }
    editor.view.dispatch(
      editor.state.tr.setMeta(issuesKey, {
        issues: [
          ...located,
          ...fixCards(editor.state, located).filter(
            (card) => !ignored.has(ignoreKey(card)),
          ),
        ].sort((a, b) => a.from - b.from),
      }),
    );
    // The context model was still scoring: its cards come with a later check.
    // Editing schedules a fresh check and resets the count.
    if (pending && pendingTries-- > 0) {
      clearTimeout(checkTimer);
      checkTimer = setTimeout(() => void runCheck(), 1000);
    }
  } catch {
    if (run === checkRun) status.textContent = "بررسی متن شروع نشد.";
  } finally {
    if (pendingMapping === mapping) pendingMapping = null;
  }
}

const ignoreKey = (issue: Located) => `${issue.ruleId}|${issue.original}`;

// ---------- Suggestions ----------

let filter: string = "all";
/** The kinds of finding the checker gives. "engagement" is left out: no
 * rule of Sarv's finds any. */
const CATEGORIES = ["correctness", "clarity", "delivery"] as const;

function setActive(key: string | null, reveal = false) {
  if (!editor) return;
  editor.view.dispatch(editor.state.tr.setMeta(issuesKey, { active: key }));
  if (key && reveal) {
    root.classList.add("show-panel");
    panel
      .querySelector(`[data-key="${CSS.escape(key)}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

function apply(issue: Located, replacement: string) {
  if (!editor) return;
  const { state } = editor;
  if (state.doc.textBetween(issue.from, issue.to) !== issue.original) return;
  const tr = state.tr.insertText(replacement, issue.from, issue.to);
  // Changing a fix back: that word is not fixed again.
  editor.view.dispatch(
    issue.ruleId === "fa-fixed" ? refuse(tr, replacement) : tr,
  );
  editor.commands.focus();
}

let shownIssues: Located[] | null = null;
let shownActive: string | null = null;

function markActive(active: string | null) {
  shownActive = active;
  for (const card of panel.querySelectorAll<HTMLElement>(".card"))
    card.classList.toggle("active", card.dataset.key === active);
}

/** Folding the panel moves the text column, so it waits for a pause in
 * the typing. */
let panelQuiet = false;
function foldPanel(quiet = panelQuiet) {
  panelQuiet = quiet;
  if (!root.classList.contains("typing"))
    root.classList.toggle("panel-quiet", quiet);
}

function renderPanel() {
  if (!editor) return;
  const { issues, active } = issueState(editor.state);
  shownIssues = issues;
  shownActive = active;
  const counts: Record<string, number> = { all: issues.length };
  for (const issue of issues)
    counts[issue.category] = (counts[issue.category] ?? 0) + 1;
  const words = editor.storage.characterCount?.words?.() ?? 0;
  status.textContent = issues.length
    ? `${issues.length.toLocaleString("fa-IR")} پیشنهاد`
    : words
      ? "پیشنهادی نیست"
      : "";
  // Only kinds with findings get a filter, and the filters only show when
  // there are two kinds to choose between.
  const kinds = CATEGORIES.filter((category) => counts[category]);
  if (filter !== "all" && !counts[filter]) filter = "all";
  const tabs = el(
    "div",
    { className: "tabs", role: "tablist", hidden: kinds.length < 2 },
    ...["all", ...kinds].map(
      (category) => {
        const tab = el(
          "button",
          {
            type: "button",
            role: "tab",
            className: category === filter ? "on" : "",
            "aria-selected": String(category === filter),
          },
          t(`category.${category}` as any),
          counts[category]
            ? el("b", {}, counts[category].toLocaleString("fa-IR"))
            : "",
        );
        tab.onclick = () => {
          filter = category;
          renderPanel();
        };
        return tab;
      },
    ),
  );
  const shown = issues.filter(
    (issue) => filter === "all" || issue.category === filter,
  );
  const cards = shown.map((issue) => {
    const replacements = issue.replacements.slice(0, 4).map((replacement) => {
      const button = el(
        "button",
        { type: "button", className: "replacement" },
        replacement || "(پاک کردن)",
      );
      button.onclick = (event) => {
        event.stopPropagation();
        apply(issue, replacement);
      };
      return button;
    });
    const ignore = el(
      "button",
      { type: "button", className: "link" },
      "نادیده بگیر",
    );
    ignore.onclick = (event) => {
      event.stopPropagation();
      ignored.add(ignoreKey(issue));
      editor!.view.dispatch(
        editor!.state.tr.setMeta(issuesKey, {
          issues: issueState(editor!.state).issues.filter(
            (item) => ignoreKey(item) !== ignoreKey(issue),
          ),
        }),
      );
    };
    // A fix's card shows Sarv's word; the writer's own is learned by
    // changing it back.
    const learn =
      issue.kind === "spelling" && issue.ruleId !== "fa-fixed"
        ? el(
            "button",
            { type: "button", className: "link" },
            "افزودن به واژه‌نامه",
          )
        : null;
    if (learn)
      learn.onclick = async (event) => {
        event.stopPropagation();
        settings = await updateSettings({
          dictionary: [...new Set([...settings.dictionary, issue.original])],
        });
        void runCheck();
      };
    const card = el(
      "article",
      {
        className: `card sarv-${issue.category}${issue.key === active ? " active" : ""}`,
        tabIndex: 0,
        "data-key": issue.key,
      },
      el("p", { className: "card-title" }, issue.shortMessage || issue.message),
      issue.shortMessage && issue.message !== issue.shortMessage
        ? el("p", { className: "card-detail" }, issue.message)
        : null,
      el(
        "div",
        { className: "card-row" },
        el("span", { className: "original" }, issue.original),
        replacements.length ? el("span", { className: "arrow" }, "←") : null,
        ...replacements,
      ),
      el("div", { className: "card-actions" }, ignore, learn),
    );
    card.onmouseenter = () => {
      if (issueState(editor!.state).active !== issue.key) setActive(issue.key);
    };
    card.onclick = () => {
      editor!.commands.setTextSelection({ from: issue.from, to: issue.to });
      editor!.commands.scrollIntoView();
    };
    return card;
  });
  const close = iconButton("close", "بستن", () =>
    root.classList.remove("show-panel"),
  );
  close.classList.add("only-narrow");
  // Nothing to suggest: beside the page the panel folds to a slim strip,
  // and the text gets the room. (On phones it is a sheet, drawn in full.)
  const quiet = !issues.length;
  foldPanel(quiet);
  const nothing = words ? "متن شما پیشنهادی ندارد." : "پیشنهادها این‌جا می‌آیند.";
  const strip = el("div", {
    className: "panel-strip",
    title: nothing,
    "aria-label": nothing,
  });
  strip.append(drawnIcon(words ? "check" : "sparkle"));
  panel.replaceChildren(
    ...(quiet ? [strip] : []),
    el("div", { className: "panel-head" }, el("h2", {}, "پیشنهادها"), close),
    tabs,
    cards.length
      ? el("div", { className: "cards" }, ...cards)
      : el(
          "div",
          { className: "empty" },
          el("img", {
            src: "brand/logo.svg",
            alt: "",
            className: "empty-mark",
          }),
          el(
            "p",
            {},
            issues.length
              ? "در این دسته پیشنهادی نیست."
              : "متن شما پیشنهادی ندارد.",
          ),
        ),
  );
}

// ---------- Sheets ----------

function openSheet(title: string, ...content: (Node | null)[]) {
  const close = iconButton("close", "بستن", closeSheet);
  const box = el(
    "section",
    {
      className: "sheet",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": title,
    },
    el("div", { className: "sheet-head" }, el("h2", {}, title), close),
    ...content,
  );
  sheet.replaceChildren(box);
  sheet.hidden = false;
  selectionBar?.hide();
  sheet.onclick = (event) => {
    if (event.target === sheet) closeSheet();
  };
  box.querySelector<HTMLElement>("button, select, input")?.focus();
}

function closeSheet() {
  sheet.hidden = true;
  sheet.replaceChildren();
  sheetClosed?.();
  sheetClosed = undefined;
}
let sheetClosed: (() => void) | undefined;
// Escape closes a sheet, then the view menu, then the PDF preview, then
// leaves focus mode (the editor's own Escape does that when it has the
// keyboard).
addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !event.isTrusted) return;
  if (!sheet.hidden) closeSheet();
  else if (selectionBar?.visible) {
    selectionBar.hide();
    editor?.commands.focus();
  } else if (!viewMenu.hidden) {
    toggleViewMenu(false);
    viewButton.focus();
  } else if (
    preview.open &&
    !event.defaultPrevented &&
    preview.element.contains(document.activeElement)
  )
    togglePreview(false);
  else if (
    !event.defaultPrevented &&
    editor &&
    focusModeOf(editor.state) !== "off"
  )
    editor.commands.setFocusMode("off");
});

// ---------- Rewrite and translate ----------

const TONES = [
  "improve",
  "fix",
  "formal",
  "colloquial",
  "polite",
  "official",
  "friendly",
  "concise",
  "simple",
  "rephrase",
  "poetic",
];

function selectedRange() {
  const { state } = editor!;
  let { from, to } = state.selection;
  if (from === to) {
    // No selection: the paragraph around the cursor.
    const $from = state.selection.$from;
    from = $from.start();
    to = $from.end();
  }
  return { from, to, text: textOf(state.doc, from, to) };
}

/** Text of a range, with line breaks as "\n" (Tiptap gives them no text). */
function textOf(doc: EditorState["doc"], from: number, to: number) {
  return doc.textBetween(from, to, "\n", (node) =>
    node.type.name === "hardBreak" ? "\n" : "",
  );
}

/** A rewrite asked for in advance (from the selection bar): the sheet
 * opens with it already running. */
type Preset = { style: string } | { target: "en" | "fa" | "auto" };

function openRewrite(preset?: Preset) {
  if (!editor) return;
  // The import stays inside the literal check so other builds leave it out;
  // the server's path is a separate function so the website leaves it out.
  if (SARV_STATIC)
    void import("./byok").then(
      (byok) => openRewriteWithKey(byok, preset),
      () => toast(STALE),
    );
  else openRewriteOnServer(preset);
}

/** The server build: rewriting through the account's daily quota. */
function openRewriteOnServer(preset?: Preset) {
  if (!user) return;
  if (!user.ai) {
    openSheet(
      "بازنویسی و ترجمه",
      el(
        "p",
        { className: "note" },
        user.region === "iran"
          ? "سرویس‌های هوش مصنوعی استفاده از ایران را مجاز نمی‌دانند، پس بازنویسی و ترجمه برای این حساب خاموش است. بررسی متن، نوشتن با صدا و خروجی گرفتن کار می‌کنند."
          : "بازنویسی با هوش مصنوعی فعلاً روی این سرور روشن نیست.",
      ),
    );
    return;
  }
  rewriteSheet(async (request, signal) => {
    try {
      const reply = await api.ai(request, signal);
      return {
        text: reply.text,
        note: `${reply.aiLeft.toLocaleString("fa-IR")} درخواست دیگر تا فردا`,
      };
    } catch (error) {
      if ((error as Error).name === "AbortError") return null;
      throw new Error(errorMessage(error));
    }
  }, "AI", preset); // the server does not say which model it used
}

/** The static website, when a part of it no longer loads (a newer version
 * was published since this tab opened, or it is offline). */
const STALE =
  "این بخش باز نشد؛ شاید «سرو» به‌روز شده یا اینترنت قطع است. صفحه را دوباره باز کنید.";

/** The static website: the visitor's own key, straight to their provider. */
function openRewriteWithKey(
  byok: typeof import("./byok"),
  preset?: Preset,
) {
  if (!byok.ready(settings)) {
    const open = el(
      "button",
      { type: "button", className: "primary" },
      "تنظیم هوش مصنوعی",
    );
    open.onclick = () => void openSettings("ai-settings");
    openSheet(
      "بازنویسی و ترجمه",
      el(
        "p",
        { className: "note" },
        byok.hasKey(settings)
          ? `برای ${byok.providerLabel(settings)} یک مدل هم لازم است: در تنظیمات «فهرست مدل‌ها» را بزنید و یکی را انتخاب کنید.`
          : "بازنویسی و ترجمه با کلید API خودتان کار می‌کند: متن از مرورگر شما مستقیم به سرویس هوش مصنوعی‌ای می‌رود که انتخاب می‌کنید و «سرو» آن را نمی‌بیند. یک سرویس انتخاب کنید و کلیدش را بگذارید." +
              (byok.SHARED_URL ? ` ${t("sharedAi.orTurnOn")}` : ""),
      ),
      el("div", { className: "row" }, open),
    );
    return;
  }
  if (byok.usesShared(settings)) {
    openRewriteShared(byok, preset);
    return;
  }
  const label = byok.providerLabel(settings);
  rewriteSheet(async (request, signal) => {
    const text = await byok.run(
      settings,
      request as Parameters<typeof byok.run>[1],
      signal,
    );
    return text === null ? null : { text, note: `با ${label}، با کلید خودتان` };
  }, label, preset);
}

/** The static website without a key of the visitor's own: Sarv's shared
 * Claude, under one daily ceiling for everyone. The first time, it says
 * where the text goes before anything is sent. */
function openRewriteShared(byok: typeof import("./byok"), preset?: Preset) {
  const ownKey = el("button", { type: "button" }, t("sharedAi.useOwnKey"));
  ownKey.onclick = () => void openSettings("ai-settings");
  if (!byok.sharedIntroSeen()) {
    const go = el(
      "button",
      { type: "button", className: "primary" },
      t("sharedAi.continue"),
    );
    go.onclick = () => {
      byok.markSharedIntroSeen();
      closeSheet();
      openRewriteShared(byok, preset);
    };
    openSheet(
      t("sharedAi.introTitle"),
      el("p", { className: "note" }, t("sharedAi.optionHelp")),
      el("div", { className: "row" }, go, ownKey),
    );
    return;
  }
  const usedUp = byok.sharedUsedUp();
  if (usedUp) {
    openSheet(
      "بازنویسی و ترجمه",
      el("p", { className: "note" }, usedUp),
      el("div", { className: "row" }, ownKey),
    );
    return;
  }
  rewriteSheet(
    (request, signal) =>
      byok.runShared(
        settings,
        request as Parameters<typeof byok.runShared>[1],
        signal,
      ),
    "Claude (Sarv shared)",
    preset,
  );
}

type RewriteRequest = Parameters<typeof api.ai>[0] & {
  englishInLatin?: boolean;
};

/** The rewrite sheet; `send` gives null when the request was cancelled and
 * throws an Error whose message is shown. `by` names who wrote the text
 * (stored with the AI mark in the document, so not translated). */
function rewriteSheet(
  send: (
    request: RewriteRequest,
    signal: AbortSignal,
  ) => Promise<{ text: string; note: string } | null>,
  by: string,
  preset?: Preset,
) {
  const range = selectedRange();
  if (!range.text.trim()) {
    toast("متنی را انتخاب کنید یا مکان‌نما را در یک بند بگذارید.");
    return;
  }
  let controller: AbortController | undefined;
  let lastRequest: RewriteRequest | undefined;
  /** The text AI sent, as it will be put in. */
  let reply = "";
  let showChanges = true;
  const result = el("div", { className: "result", dir: "auto" });
  const changes = el("input", { type: "checkbox", checked: showChanges });
  const changed = el("span", { className: "muted small" });
  const changesRow = el(
    "div",
    { className: "result-tools", hidden: true },
    el("label", { className: "pv-check" }, changes, t("rewrite.showChanges")),
    changed,
  );
  changes.onchange = () => {
    showChanges = changes.checked;
    showReply(false);
  };
  /** The reply, written on word by word: new words in AI's ink, kept
   * words in plain ink and, with changes shown, the words it took out. */
  const showReply = (arrive: boolean) => {
    const diff = lastRequest?.operation !== "translate";
    const parts = diff
      ? wordDiff(range.text, reply)
      : [{ kind: "added" as const, text: reply }];
    changed.textContent = diff
      ? t("rewrite.changed", {
          n: Math.round(changedShare(parts) * 100).toLocaleString("fa-IR"),
        })
      : "";
    let index = 0;
    /** Each word in its own span, so the words can arrive one by one. */
    const spans: HTMLElement[] = [];
    const wordsOf = (text: string, added: boolean) =>
      (text.match(/\s+|\S+/gu) ?? []).map((word) => {
        if (!word.trim()) return word;
        const span = el("span", {}, word);
        if (added) {
          span.className = "ai-word";
          span.style.setProperty("--h", String(hueOf(index++)));
        }
        spans.push(span);
        return span;
      });
    const nodes: (Node | string)[] = [];
    for (const part of parts) {
      if (part.kind === "removed") {
        if (!(diff && showChanges)) continue;
        // One deletion for the run, read as one by screen readers.
        const gone = el("del", { className: "diff-removed" }, part.text);
        spans.push(gone);
        nodes.push(gone);
      } else if (part.kind === "added" && diff)
        nodes.push(
          el("ins", { className: "diff-added" }, ...wordsOf(part.text, true)),
        );
      else nodes.push(...wordsOf(part.text, part.kind === "added"));
    }
    if (arrive && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const step = stepFor(spans.length);
      spans.forEach((span, order) => {
        span.classList.add("ai-arrive");
        span.style.setProperty("--delay", `${Math.round(order * step)}ms`);
      });
    }
    result.classList.toggle("with-changes", diff && showChanges);
    result.replaceChildren(...nodes);
    changesRow.hidden = !diff;
  };
  const actions = el("div", { className: "result-actions", hidden: true });
  const left = el("p", { className: "muted small" });
  const run = async (request: RewriteRequest) => {
    controller?.abort();
    const current = (controller = new AbortController());
    lastRequest = request;
    actions.hidden = true;
    changesRow.hidden = true;
    result.className = "result busy";
    result.textContent =
      request.operation === "translate"
        ? t("rewrite.translating")
        : t("rewrite.rewriting");
    try {
      const answer = await send(request, current.signal);
      if (!answer || current !== controller) return;
      result.className = "result";
      reply = answer.text;
      // Changes help when a few words moved; a text written anew reads
      // better on its own.
      showChanges =
        request.operation !== "translate" &&
        changedShare(wordDiff(range.text, reply)) <= 0.6;
      changes.checked = showChanges;
      showReply(true);
      actions.hidden = false;
      left.textContent = answer.note;
    } catch (error) {
      if (current !== controller) return;
      result.className = "result error";
      result.textContent = (error as Error).message;
      changesRow.hidden = true;
      // The last success's note (such as uses left) no longer holds.
      left.textContent = "";
    }
  };
  /** Marks the chip asked for; the others go back. */
  const choose = (chip: HTMLElement) => {
    for (const other of chip
      .closest(".sheet")!
      .querySelectorAll(".chips .chip"))
      other.setAttribute("aria-pressed", String(other === chip));
    return true;
  };
  /** Chips by what they ask for, so a preset can press one. */
  const chipFor = new Map<string, HTMLElement>();
  const tones = el(
    "div",
    { className: "chips" },
    ...TONES.map((style) => {
      const chip = el(
        "button",
        { type: "button", className: "chip" },
        t(`rewrite.${style}` as any),
      );
      chip.onclick = () =>
        choose(chip) &&
        run({
          operation: "rewrite",
          text: range.text,
          style,
          register: settings.persianRegister,
          ...(settings.englishInLatin ? { englishInLatin: true } : {}),
        });
      chipFor.set(style, chip);
      return chip;
    }),
  );
  const translate = el(
    "div",
    { className: "chips" },
    ...(["en", "fa"] as const).map((target) => {
      const chip = el(
        "button",
        { type: "button", className: "chip" },
        target === "en" ? "ترجمه به انگلیسی" : "ترجمه به فارسی",
      );
      chip.onclick = () =>
        choose(chip) &&
        run({
          operation: "translate",
          text: range.text,
          targetLanguage: target,
        });
      chipFor.set(`to-${target}`, chip);
      return chip;
    }),
  );
  const use = el(
    "button",
    { type: "button", className: "primary" },
    "جایگزین کن",
  );
  use.onclick = () => {
    const { state } = editor!;
    if (textOf(state.doc, range.from, range.to) !== range.text) {
      toast("متن در این میان تغییر کرد. دوباره انتخاب کنید.");
      return;
    }
    const lines = reply.split("\n");
    const words = (line: string): JSONContent[] =>
      line ? [{ type: "text", text: line }] : [];
    // Within one paragraph, lines become line breaks; across paragraphs,
    // each line becomes its own paragraph, so blocks are not merged.
    const $from = state.doc.resolve(range.from);
    const oneBlock =
      $from.parent.isTextblock && $from.sameParent(state.doc.resolve(range.to));
    // Marked as AI's, in a softer ink until the writer changes it.
    insertAi(
      editor!,
      { from: range.from, to: range.to },
      oneBlock
        ? lines.flatMap((line, index) =>
            index ? [{ type: "hardBreak" }, ...words(line)] : words(line),
          )
        : lines.map((line) => ({ type: "paragraph", content: words(line) })),
      by,
    );
    closeSheet();
  };
  const again = el("button", { type: "button" }, t("rewrite.anotherVersion"));
  again.onclick = () => lastRequest && run(lastRequest);
  const copy = el("button", { type: "button" }, "رونوشت");
  copy.onclick = () =>
    void navigator.clipboard?.writeText(reply);
  actions.append(use, again, copy);
  sheetClosed = () => controller?.abort();
  openSheet(
    "بازنویسی و ترجمه",
    el("blockquote", { className: "source", dir: "auto" }, range.text),
    el("h3", {}, "لحن"),
    tones,
    el("h3", {}, "ترجمه"),
    translate,
    result,
    changesRow,
    actions,
    left,
  );
  if (preset) {
    const key =
      "style" in preset
        ? preset.style
        : `to-${preset.target === "auto" ? translationTarget(range.text) : preset.target}`;
    const chip = chipFor.get(key);
    chip?.click();
    chip?.focus();
  }
}

/** Persian goes to English, anything else to Persian. */
function translationTarget(text: string): "en" | "fa" {
  const persian = text.match(/[\u0600-\u06FF]/gu)?.length ?? 0;
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0;
  return persian >= latin ? "en" : "fa";
}

// ---------- Dictation ----------

let recording: Recording | null = null;

let starting = false;

async function dictate() {
  if (!editor) return;
  if (recording) return stopDictation();
  // A second tap while the microphone is starting does nothing.
  if (starting) return;
  starting = true;
  try {
    await startDictation(editor);
  } finally {
    starting = false;
  }
}

async function startDictation(target: Editor) {
  let state: { ready: boolean };
  try {
    state = await speech.status();
  } catch {
    toast("نوشتن با صدا در این مرورگر کار نمی‌کند.");
    return;
  }
  if (!state.ready) return offerModel();
  // Where the text goes: follows edits made while recording, and only in
  // the document that was open when recording started.
  const docId = loadedId;
  let { from, to } = target.state.selection;
  const follow = ({ transaction }: { transaction: Transaction }) => {
    from = transaction.mapping.map(from, -1);
    to = transaction.mapping.map(to, 1);
  };
  const meter = el(
    "span",
    { className: "meter" },
    ...Array.from({ length: 5 }, () => el("i")),
  );
  const clock = el("span", { className: "clock" }, "۰:۰۰");
  const stop = iconButton(
    "stop",
    "پایان و نوشتن",
    () => void stopDictation(),
    "icon stop",
  );
  const cancel = el("button", { type: "button", className: "link" }, "لغو");
  const pill = el(
    "div",
    { className: "dictation", role: "status" },
    el("span", { className: "dot" }),
    meter,
    clock,
    stop,
    cancel,
  );
  let tick: ReturnType<typeof setInterval> | undefined;
  // The words appear at the caret while the person speaks. Without live
  // transcription (the worker failed to start it), they appear at the end.
  let showDraft: ((stable: string, text: string) => void) | undefined;
  const live: LiveTranscription | undefined = await speech
    .live(settings.englishInLatin, ({ stable, text }) =>
      showDraft?.(stable, text),
    )
    .catch(() => undefined);
  let active: Recording;
  try {
    active = await record(
      (level) => {
        meter.querySelectorAll("i").forEach((bar, index) => {
          (bar as HTMLElement).style.transform =
            `scaleY(${Math.max(0.15, Math.min(1, level * (1.4 - Math.abs(index - 2) * 0.25)))})`;
        });
      },
      () => {
        toast("دو دقیقه شد؛ ضبط تمام شد.");
        void stopDictation();
      },
      (piece) => live?.push(piece),
    );
  } catch {
    live?.cancel();
    toast(
      "«سرو» به میکروفون دسترسی ندارد. دسترسی را در تنظیمات دستگاه یا مرورگر بدهید.",
    );
    return;
  }
  recording = active;
  target.on("transaction", follow);
  const draft = dictationDraft(target, from);
  showDraft = draft.update;
  const finish = () => {
    clearInterval(tick);
    target.off("transaction", follow);
    showDraft = undefined;
    live?.cancel();
    draft.remove();
    pill.remove();
    if (recording === active) recording = null;
    document.querySelector(".mic")?.classList.remove("on");
    stopDictation = async () => {};
    cancelDictation = () => {};
  };
  cancelDictation = () => {
    active.cancel();
    finish();
  };
  cancel.onclick = () => cancelDictation();
  const started = Date.now();
  tick = setInterval(() => {
    const seconds = Math.floor((Date.now() - started) / 1000);
    clock.textContent = `${Math.floor(seconds / 60).toLocaleString("fa-IR")}:${String(
      seconds % 60,
    )
      .padStart(2, "0")
      .replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d])}`;
  }, 250);
  document.querySelector(".mic")?.classList.add("on");
  document.body.append(pill);
  stopDictation = async () => {
    stopDictation = async () => {};
    pill.classList.add("busy");
    clock.textContent = "در حال نوشتن…";
    stop.disabled = true;
    const audio = await active.stop();
    try {
      if (audio.length < 16000 / 2) throw new Error("short");
      let text: string;
      try {
        if (!live) throw new Error("not live");
        text = await live.stop();
      } catch {
        // The same text, from the whole recording at once.
        ({ text } = await speech.transcribe(audio, settings.englishInLatin));
      }
      if (!text) toast("چیزی شنیده نشد.");
      else if (editor !== target || loadedId !== docId) {
        // The document changed: keep the words rather than misplace them.
        await navigator.clipboard?.writeText(text).catch(() => {});
        toast(`نوشته عوض شد؛ متن در حافظهٔ موقت است: ${text}`, 9000);
      } else {
        const size = target.state.doc.content.size;
        const at = { from: Math.min(from, size), to: Math.min(to, size) };
        const before = target.state.doc.textBetween(
          Math.max(0, at.from - 1),
          at.from,
        );
        const spaced = before && !/\s/.test(before) ? ` ${text}` : text;
        target.chain().focus().insertContentAt(at, spaced).run();
      }
    } catch (error) {
      toast(
        (error as Error).message === "short"
          ? "ضبط خیلی کوتاه بود."
          : "تبدیل صدا به متن انجام نشد.",
      );
    } finally {
      finish();
    }
  };
}
let stopDictation: () => Promise<void> = async () => {};
let cancelDictation: () => void = () => {};
// Leaving the page or the app ends a recording and frees the microphone.
addEventListener("pagehide", () => cancelDictation());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && recording) void stopDictation();
});

function offerModel() {
  const progress = el("progress", { max: 1, value: 0, hidden: true });
  const start = el(
    "button",
    { type: "button", className: "primary" },
    "دانلود مدل (۲۳۰ مگابایت)",
  );
  const note = el("p", { className: "muted small" });
  start.onclick = async () => {
    start.disabled = true;
    if (!SARV_STATIC && !(await modelOnServer())) {
      note.textContent =
        "مدل گفتار هنوز روی سرور «سرو» نیست. به مدیر آزمایش خبر بدهید.";
      start.disabled = false;
      return;
    }
    progress.hidden = false;
    try {
      await speech.download((loaded, total) => {
        progress.value = loaded / total;
        note.textContent = `${Math.round((100 * loaded) / total).toLocaleString("fa-IR")}٪`;
      });
      closeSheet();
      toast("مدل آماده است. دوباره روی میکروفون بزنید.");
    } catch {
      note.textContent =
        "دانلود کامل نشد. اتصال را بررسی کنید و دوباره امتحان کنید.";
      start.disabled = false;
    }
  };
  openSheet(
    "نوشتن با صدا",
    el(
      "p",
      {},
      SARV_STATIC
        ? "«سرو» گفتار فارسی را روی همین دستگاه به متن تبدیل می‌کند و صدا هرگز از دستگاه بیرون نمی‌رود. برای این کار یک بار مدل گفتار (شنوا کوچیک، حدود ۲۳۰ مگابایت) از Hugging Face دانلود می‌شود و از آن پس روی همین دستگاه می‌ماند."
        : "«سرو» گفتار فارسی را روی همین دستگاه به متن تبدیل می‌کند و صدا به هیچ‌جا فرستاده نمی‌شود. برای این کار یک بار باید مدل گفتار (شنوا کوچیک، ۲۳۰ مگابایت) دانلود شود.",
    ),
    start,
    progress,
    note,
  );
}

// ---------- Export ----------

function openExport() {
  if (!editor) return;
  // Exports carry the text only; who wrote what stays in Sarv (and in the
  // backup).
  const json = stripAi(editor.getJSON());
  const title = titleOf(editor.getText({ blockSeparator: "\n" }));
  const option = (
    label: string,
    hint: string,
    run: () => Promise<void> | void,
  ) => {
    const button = el(
      "button",
      { type: "button", className: "option" },
      el("strong", {}, label),
      el("small", {}, hint),
    );
    button.onclick = async () => {
      try {
        await run();
        closeSheet();
      } catch {
        toast("خروجی ساخته نشد.");
      }
    };
    return button;
  };
  openSheet(
    "خروجی",
    el(
      "div",
      { className: "options" },
      option("Word (.docx)", "برای Word و Google Docs", async () =>
        saveFile(await toDocx(json), fileName(title, "docx")),
      ),
      // The app views have no print dialog: PDF is made on the website.
      isNative
        ? null
        : option("PDF", "با پیش‌نمایش صفحه‌ها، قلم و حاشیه", () => {
            closeSheet();
            togglePreview(true);
          }),
      option("Markdown (.md)", "نیم‌فاصله‌ها حفظ می‌شوند", () =>
        saveFile(
          new Blob([toMarkdown(json)], { type: "text/markdown" }),
          fileName(title, "md"),
        ),
      ),
      option("متن ساده (.txt)", "", () =>
        saveFile(
          new Blob([toText(json)], { type: "text/plain" }),
          fileName(title, "txt"),
        ),
      ),
      option("رونوشت", "کل متن در حافظهٔ موقت", async () => {
        await navigator.clipboard.writeText(toText(json));
        toast("رونوشت شد.");
      }),
    ),
  );
}

// ---------- Settings ----------

/** One choice of a few, as a row of buttons; the pressed one holds. */
function segmented<T extends string>(
  label: string,
  value: T,
  options: [T, string, (keyof typeof ICONS)?][],
  change: (value: T) => void,
  /** Without its label on show, where a heading already says it. */
  bare = false,
) {
  const group = el("div", {
    className: "segmented",
    role: "group",
    "aria-label": label,
  });
  const draw = (current: T) =>
    group.replaceChildren(
      ...options.map(([key, text, icon]) => {
        const button = el(
          "button",
          { type: "button", "aria-pressed": String(key === current) },
          ...(icon ? [drawnIcon(icon)] : []),
          text,
        );
        button.onclick = () => {
          if (key === current) return;
          draw(key);
          group
            .querySelector<HTMLElement>(`[aria-pressed="true"]`)
            ?.focus();
          change(key);
        };
        return button;
      }),
    );
  draw(value);
  if (bare) return group;
  return el(
    "div",
    { className: "field" },
    el("span", {}, label),
    group,
  );
}

function drawnIcon(icon: keyof typeof ICONS) {
  const span = el("span", { className: "drawn", "aria-hidden": "true" });
  span.innerHTML = ICONS[icon];
  return span;
}

/** A setting that is on or off, with a line saying what it does. */
function settingToggle(
  label: string,
  checked: boolean,
  change: (on: boolean) => void,
  hint?: string,
) {
  const box = el("input", { type: "checkbox", checked, role: "switch" });
  box.onchange = () => change(box.checked);
  return el(
    "label",
    { className: "view-toggle" },
    box,
    el("span", {}, el("span", {}, label), hint ? el("small", {}, hint) : null),
  );
}

/** Saves a setting and shows it at once: the look, and the checker's
 * findings when they depend on it. */
async function applySetting(patch: Partial<Settings>, recheck = false) {
  settings = { ...settings, ...patch };
  applyLook();
  await saveSetting(patch);
  applyLook();
  if (recheck) void runCheck();
}

/** Every typeface, each named in its own letters; `compact` drops the
 * notes, for the view menu. */
function fontPicker(compact = false) {
  const list = el("div", {
    className: compact ? "font-list compact" : "font-list",
    role: "group",
    "aria-label": t("settings.font"),
  });
  const draw = () =>
    list.replaceChildren(
      ...FONTS.map((font) => {
        const button = el(
          "button",
          {
            type: "button",
            className: "font-choice",
            "aria-pressed": String(settings.font === font.id),
          },
          el(
            "span",
            { className: "font-name", style: `font-family:${fontStack(font.id)}` },
            t(`font.${font.id}` as any),
          ),
          compact ? null : el("small", {}, t(`font.${font.id}Note` as any)),
        );
        if (compact) button.title = t(`font.${font.id}Note` as any);
        button.onclick = () => {
          void applySetting({ font: font.id });
          draw();
          list
            .querySelector<HTMLElement>(`[aria-pressed="true"]`)
            ?.focus();
        };
        return button;
      }),
    );
  draw();
  if (compact) return list;
  return el(
    "div",
    { className: "field" },
    el("span", {}, t("settings.font")),
    list,
  );
}

/** `compact`: the view menu's, with shorter names and no label. */
function themeChoice(compact = false) {
  return segmented(
    t("settings.theme"),
    settings.theme,
    [
      [
        "system",
        t(compact ? "settings.theme.auto" : "settings.theme.system"),
        "device",
      ],
      ["light", t("settings.theme.light"), "sun"],
      ["dark", t("settings.theme.dark"), "moon"],
    ],
    (theme) => void applySetting({ theme }),
    compact,
  );
}

/** `section`: the id of a heading to scroll to. */
async function openSettings(section?: string) {
  if (!user && !SARV_STATIC) return;
  const categories = el(
    "div",
    {
      className: "chips",
      role: "group",
      "aria-label": t("settings.categories"),
    },
    ...CATEGORIES.map(
      (category) => {
        const chip = el(
          "button",
          {
            type: "button",
            className: "chip",
            "aria-pressed": String(settings.categories[category]),
          },
          t(`category.${category}` as any),
        );
        chip.onclick = () => {
          const on = chip.getAttribute("aria-pressed") !== "true";
          chip.setAttribute("aria-pressed", String(on));
          void applySetting(
            { categories: { ...settings.categories, [category]: on } },
            true,
          );
        };
        return chip;
      },
    ),
  );
  const dictionary = el("div", { className: "words" });
  const drawDictionary = () =>
    dictionary.replaceChildren(
      ...(settings.dictionary.length
        ? settings.dictionary.map((word) => {
            const remove = iconButton(
              "close",
              `برداشتن ${word}`,
              async () => {
                await applySetting(
                  {
                    dictionary: settings.dictionary.filter(
                      (item) => item !== word,
                    ),
                  },
                  true,
                );
                drawDictionary();
                dictionary.querySelector<HTMLElement>("button")?.focus();
              },
            );
            return el("span", { className: "word" }, word, remove);
          })
        : [
            el(
              "p",
              { className: "muted small" },
              "هنوز واژه‌ای نیفزوده‌اید.",
            ),
          ]),
    );
  drawDictionary();
  const speechState = el("p", { className: "muted small" }, "…");
  const speechButton = el("button", { type: "button" });
  const drawSpeech = () =>
    void speech
      .status()
      .then((state) => {
        speechState.textContent = state.ready
          ? "مدل گفتار روی این دستگاه است."
          : "مدل گفتار دانلود نشده است.";
        speechButton.textContent = state.ready
          ? "پاک کردن مدل (۲۳۰ مگابایت)"
          : "دانلود مدل";
        speechButton.onclick = async () => {
          if (state.ready) {
            await speech.remove();
            drawSpeech();
          } else offerModel();
        };
      })
      .catch(() => {
        speechState.textContent = "نوشتن با صدا در این مرورگر کار نمی‌کند.";
        speechButton.hidden = true;
      });
  drawSpeech();
  const backup = el("button", { type: "button" }, "پشتیبان از همهٔ نوشته‌ها");
  backup.onclick = () =>
    saveFile(
      new Blob([JSON.stringify(exportAll())], { type: "application/json" }),
      `sarv-backup-${new Date().toISOString().slice(0, 10)}.json`,
    );
  const restore = el("input", {
    type: "file",
    accept: ".json,.md,.txt",
    hidden: true,
  });
  const restoreButton = el("button", { type: "button" }, "آوردن فایل");
  restoreButton.onclick = () => restore.click();
  restore.onchange = async () => {
    const file = restore.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      if (file.name.endsWith(".json"))
        toast(
          `${importAll(JSON.parse(text)).toLocaleString("fa-IR")} نوشته آمد.`,
        );
      else {
        closeSheet();
        await openTextFile(file);
      }
      renderDocList();
    } catch {
      toast("این فایل خوانده نشد.");
    }
  };
  // The static website: the AI section with the visitor's own key. The
  // server's: the account.
  let account: Node[];
  if (SARV_STATIC) {
    let byok: typeof import("./byok");
    try {
      byok = await import("./byok");
    } catch {
      toast(STALE);
      return;
    }
    account = byok.aiSettings(
      settings,
      async (patch) => {
        await saveSetting(patch);
      },
      () => void openSettings("ai-settings"),
    );
  } else {
    const signedIn = user!;
    const signOut = el("button", { type: "button" }, "خروج از حساب");
    signOut.onclick = async () => {
      flushSave();
      await api.logout().catch(() => {});
      closeSheet();
      showLogin();
    };
    account = [
      el("h3", { id: "ai-settings" }, "حساب"),
      el(
        "p",
        { className: "muted small" },
        `${signedIn.username} · ${signedIn.ai ? `بازنویسی با هوش مصنوعی: ${signedIn.aiLeft.toLocaleString("fa-IR")} درخواست امروز` : "بازنویسی با هوش مصنوعی خاموش"}`,
      ),
      el("div", { className: "row" }, signOut),
    ];
  }
  /** The sections, in order, with the heading each tab scrolls to. */
  const sections: [id: string, label: string][] = [
    ["look-settings", t("settings.look")],
    ["check-settings", t("settings.check")],
    ["ai-settings", SARV_STATIC ? t("settings.ai") : "حساب"],
    ["voice-settings", t("settings.voice")],
    ["docs-settings", t("settings.docs")],
  ];
  const tabs = el("nav", {
    className: "settings-nav",
    "aria-label": t("settings.nav"),
  });
  const markTab = (id: string) => {
    for (const tab of tabs.querySelectorAll("button"))
      tab.setAttribute(
        "aria-current",
        String(tab.dataset.section === id),
      );
  };
  tabs.append(
    ...sections.map(([id, label]) => {
      const tab = el("button", { type: "button", className: "chip" }, label);
      tab.dataset.section = id;
      tab.onclick = () => {
        markTab(id);
        document
          .getElementById(id)
          ?.scrollIntoView({ block: "start", behavior: "smooth" });
      };
      return tab;
    }),
  );
  openSheet(
    "تنظیمات",
    tabs,
    el("h3", { id: "look-settings" }, t("settings.look")),
    fontPicker(),
    themeChoice(),
    settingToggle(
      t("settings.typewriterInFocus"),
      settings.typewriterInFocus,
      (on) => void applySetting({ typewriterInFocus: on }),
    ),
    el("h3", { id: "check-settings" }, t("settings.check")),
    segmented(
      t("settings.register"),
      settings.persianRegister,
      [
        ["auto", t("settings.register.auto")],
        ["formal", t("settings.register.formal")],
        ["casual", t("settings.register.casual")],
      ],
      (persianRegister) => void applySetting({ persianRegister }, true),
    ),
    settingToggle(
      "درست کردن غلط‌های تایپی هنگام نوشتن",
      settings.fixAsYouType,
      (on) => void applySetting({ fixAsYouType: on }, true),
      "هر اصلاح را می‌شود برگرداند.",
    ),
    settingToggle(
      "واژه‌های انگلیسیِ جانیفتاده با حروف انگلیسی",
      settings.englishInLatin,
      (on) => void applySetting({ englishInLatin: on }, true),
      "ریکامند ← recommend",
    ),
    el(
      "div",
      { className: "field" },
      el("span", {}, t("settings.categories")),
      categories,
    ),
    el("h3", {}, "واژه‌نامهٔ شما"),
    dictionary,
    ...account,
    el("h3", { id: "voice-settings" }, "نوشتن با صدا"),
    speechState,
    el("div", { className: "row" }, speechButton),
    el("h3", { id: "docs-settings" }, "نوشته‌ها"),
    el(
      "p",
      { className: "muted small" },
      SARV_STATIC
        ? "نوشته‌ها فقط در همین مرورگر ذخیره می‌شوند و به هیچ‌جا فرستاده نمی‌شوند. پاک کردن داده‌های این سایت در مرورگر آن‌ها را هم پاک می‌کند؛ گاهی پشتیبان بگیرید."
        : "نوشته‌ها فقط روی همین دستگاه ذخیره می‌شوند و به سرور فرستاده نمی‌شوند. گاهی پشتیبان بگیرید.",
    ),
    el("div", { className: "row" }, backup, restoreButton, restore),
    el(
      "p",
      { className: "muted small about" },
      "«سرو» نرم‌افزار آزاد است (GPL-3.0). ",
      el("a", { href: "source.txt", target: "_blank" }, "کد منبع"),
      " · ",
      el(
        "a",
        { href: "licenses/sarv-grammar.txt", target: "_blank" },
        "مدل‌ها و داده‌ها",
      ),
      " · ",
      el(
        "a",
        { href: "licenses/app-libraries.txt", target: "_blank" },
        "کتابخانه‌ها",
      ),
    ),
  );
  // The tab of the section in view lights up as the sheet scrolls.
  const box = sheet.querySelector<HTMLElement>(".sheet")!;
  const headings = sections
    .map(([id]) => document.getElementById(id))
    .filter((node): node is HTMLElement => !!node);
  const follow = () => {
    const top = box.getBoundingClientRect().top + 120;
    let current = sections[0][0];
    for (const heading of headings)
      if (heading.getBoundingClientRect().top <= top) current = heading.id;
    // The last section is short: at the bottom, it is the one read.
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - 4)
      current = headings.at(-1)?.id ?? current;
    markTab(current);
  };
  box.addEventListener("scroll", follow, { passive: true });
  if (section)
    document.getElementById(section)?.scrollIntoView({ block: "start" });
  follow();
}

/** A .md or .txt file as a new document: Markdown is read as formatting,
 * plain text keeps its lines. */
async function openTextFile(file: File) {
  try {
    const text = await file.text();
    const markdown =
      /\.(md|markdown)$/i.test(file.name) || looksLikeMarkdown(text);
    const content = markdown ? parseMarkdown(text) : textToDoc(text);
    // The title from the text, not its marks («# عنوان» is «عنوان»).
    const doc = createDocument(content, editor!.schema);
    const plain = doc.textBetween(0, doc.content.size, "\n");
    openDoc(createDoc(content, titleOf(plain)));
  } catch {
    toast("این فایل خوانده نشد.");
  }
}

function textToDoc(text: string): JSONContent {
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  return {
    type: "doc",
    content: blocks.map((block) => {
      const heading = /^(#{1,4})\s+(.*)$/.exec(block.trim());
      if (heading)
        return {
          type: "heading",
          attrs: { level: Math.min(heading[1].length, 3) },
          content: [{ type: "text", text: heading[2] }],
        };
      const lines = block.split("\n");
      return {
        type: "paragraph",
        content: lines.flatMap((line, index) =>
          index
            ? [
                { type: "hardBreak" },
                ...(line ? [{ type: "text", text: line }] : []),
              ]
            : line
              ? [{ type: "text", text: line }]
              : [],
        ),
      };
    }),
  };
}

void start();
