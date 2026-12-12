/**
 * The PDF, before it is made: a pane beside the text that lays the document
 * out on real pages (size, margins, face, size, leading, alignment, running
 * title and page numbers), and prints exactly that. The browser's own print
 * makes the PDF; the pane and the print share one stylesheet (.pv-doc in
 * app.css), so what the pane shows is what is saved.
 *
 * Pages in the pane are columns: the text flows into columns one page's
 * text box tall, and each page shows one column of a copy of that flow.
 */
import { el, iconButton } from "./dom";
import { fontStack, FONTS, type FontId } from "../../src/fonts";
import { t } from "../../src/i18n";
import type { PrintSettings } from "../../src/shared";

/** CSS pixels in a millimetre. */
const MM = 96 / 25.4;

export const PAGES: Record<PrintSettings["page"], [number, number]> = {
  A4: [210, 297],
  A5: [148, 210],
  Letter: [215.9, 279.4],
};
export const MARGINS: Record<PrintSettings["margin"], number> = {
  narrow: 14,
  normal: 22,
  wide: 30,
};

/** A page and its text box, in CSS pixels. */
export function pageGeometry(settings: PrintSettings) {
  const [w, h] = PAGES[settings.page];
  const margin = MARGINS[settings.margin] * MM;
  const width = w * MM;
  const height = h * MM;
  return {
    width,
    height,
    margin,
    textWidth: width - 2 * margin,
    textHeight: height - 2 * margin,
  };
}

/** How many pages a flow of `scrollWidth` px fills, columns `textWidth`
 * wide with `gap` between them. */
export function pageCount(scrollWidth: number, textWidth: number, gap: number) {
  return Math.max(1, Math.round((scrollWidth + gap) / (textWidth + gap)));
}

const PERSIAN = "۰۱۲۳۴۵۶۷۸۹";
export const persianDigits = (n: number) =>
  String(n).replace(/\d/g, (d) => PERSIAN[+d]);

/** A CSS string for `text`: quotes and backslashes escaped, one line. */
export function cssString(text: string) {
  return `"${text.replace(/[\\"]/g, "\\$&").replace(/[\n\r\f]/g, " ")}"`;
}

/** The type of the printed text, as CSS custom properties. */
export function printVars(settings: PrintSettings, writeFont: string) {
  return {
    "--pv-font":
      settings.font === "same" ? writeFont : fontStack(settings.font),
    "--pv-size": `${settings.size}pt`,
    "--pv-leading": String(settings.leading),
    "--pv-align": settings.justify ? "justify" : "start",
  };
}

/** Whether the browser prints @page margin boxes (a running title, page
 * numbers): Chromium does; Safari and Firefox print neither, so the pane
 * does not offer them there. */
export const marginBoxes = () => "CSSMarginRule" in globalThis;

/** @page rules for the browser's print, matching the pane. `font` is the
 * printed text's font-family: the page's margins inherit nothing from the
 * document, custom properties included. */
export function pageRules(
  settings: PrintSettings,
  title: string,
  font: string,
  boxes = true,
) {
  const [w, h] = PAGES[settings.page];
  const margin = MARGINS[settings.margin];
  const box = (where: string, content: string) =>
    `@${where}{content:${content};font-family:${font};font-size:9pt;color:#777}`;
  return [
    `@page{size:${w}mm ${h}mm;margin:${margin}mm;`,
    boxes && settings.header && title
      ? box("top-center", cssString(title))
      : "",
    boxes && settings.numbers
      ? box("bottom-center", "counter(page, persian)")
      : "",
    "}",
    "@page:first{@top-center{content:none}}",
  ].join("");
}

/** A copy of the editor's text for paper: no editing, no marks, no
 * decorations that mean something only on screen. */
export function paperCopy(source: HTMLElement) {
  const copy = source.cloneNode(true) as HTMLElement;
  copy.removeAttribute("contenteditable");
  copy.removeAttribute("role");
  copy.removeAttribute("aria-label");
  copy.removeAttribute("tabindex");
  copy.className = "pv-doc";
  copy
    .querySelectorAll(".md-mark, .ProseMirror-widget, [data-dictation]")
    .forEach((node) => node.remove());
  copy.querySelectorAll("[data-md]").forEach((node) => {
    node.removeAttribute("data-md");
  });
  copy
    .querySelectorAll("[contenteditable]")
    .forEach((node) => node.removeAttribute("contenteditable"));
  // The checker's findings belong to the editor: no copies of them.
  copy.querySelectorAll("[data-issue]").forEach((node) => {
    node.removeAttribute("data-issue");
    node.classList.remove("sarv-issue", "is-active");
  });
  return copy;
}

export interface PreviewHost {
  /** The editor's element, or null when there is none. */
  source(): HTMLElement | null;
  title(): string;
  settings(): PrintSettings;
  save(patch: Partial<PrintSettings>): void;
  /** The writing face's CSS font-family. */
  writeFont(): string;
  onClose(): void;
}

export function createPreview(host: PreviewHost) {
  const desk = el("div", { className: "pv-desk" });
  const count = el("span", { className: "pv-count", "aria-live": "polite" });
  const printButton = el(
    "button",
    { type: "button", className: "primary pv-print" },
    t("preview.save"),
  );
  printButton.onclick = () => printNow();
  const tune = el(
    "button",
    {
      type: "button",
      className: "pv-tune",
      "aria-expanded": "false",
    },
    t("preview.page"),
  );
  const form = el("div", { className: "pv-form", hidden: true });
  tune.onclick = () => {
    form.hidden = !form.hidden;
    tune.setAttribute("aria-expanded", String(!form.hidden));
    if (!form.hidden) renderForm();
  };
  const element = el(
    "aside",
    { className: "preview", "aria-label": t("preview.title"), hidden: true },
    el(
      "div",
      { className: "pv-head" },
      el(
        "div",
        { className: "pv-heading" },
        el("strong", {}, t("preview.title")),
        count,
      ),
      tune,
      printButton,
      iconButton("close", t("preview.close"), () => host.onClose()),
    ),
    form,
    desk,
  );

  const save = (patch: Partial<PrintSettings>) => {
    host.save(patch);
    renderForm();
    render();
  };

  function renderForm() {
    const s = host.settings();
    const choice = <K extends keyof PrintSettings>(
      key: K,
      label: string,
      options: [PrintSettings[K], string][],
    ) =>
      el(
        "div",
        { className: "pv-field" },
        el("span", {}, label),
        el(
          "div",
          { className: "segmented", role: "group", "aria-label": label },
          ...options.map(([value, text]) => {
            const button = el(
              "button",
              { type: "button", "aria-pressed": String(s[key] === value) },
              text,
            );
            button.onclick = () =>
              save({ [key]: value } as Partial<PrintSettings>);
            return button;
          }),
        ),
      );
    const range = (
      key: "size" | "leading",
      label: string,
      min: number,
      max: number,
      step: number,
      show: (n: number) => string,
    ) => {
      const input = el("input", {
        type: "range",
        min,
        max,
        step,
        value: s[key],
      });
      const out = el("output", {}, show(s[key]));
      input.oninput = () => {
        out.textContent = show(+input.value);
        host.save({ [key]: +input.value });
        scheduleRender(60);
      };
      return el(
        "label",
        { className: "pv-field" },
        el("span", {}, label, " ", out),
        input,
      );
    };
    const faces = el(
      "select",
      { "aria-label": t("preview.font") },
      el(
        "option",
        { value: "same", selected: s.font === "same" },
        t("preview.font.same"),
      ),
      ...FONTS.filter((font) => font.id !== "system").map((font) =>
        el(
          "option",
          { value: font.id, selected: s.font === font.id },
          t(`font.${font.id}` as any),
        ),
      ),
    );
    faces.onchange = () => save({ font: faces.value as FontId | "same" });
    const check = (
      key: "justify" | "header" | "numbers",
      label: string,
    ) => {
      const box = el("input", { type: "checkbox", checked: s[key] });
      box.onchange = () => save({ [key]: box.checked });
      return el("label", { className: "pv-check" }, box, label);
    };
    // The control in use keeps the keyboard through the redraw.
    const controls = () =>
      [...form.querySelectorAll<HTMLElement>("button, input, select")];
    const focused = controls().indexOf(document.activeElement as HTMLElement);
    form.replaceChildren(
      choice("page", t("preview.size"), [
        ["A4", "A4"],
        ["A5", "A5"],
        ["Letter", "Letter"],
      ]),
      choice("margin", t("preview.margin"), [
        ["narrow", t("preview.margin.narrow")],
        ["normal", t("preview.margin.normal")],
        ["wide", t("preview.margin.wide")],
      ]),
      el(
        "label",
        { className: "pv-field" },
        el("span", {}, t("preview.font")),
        faces,
      ),
      el(
        "div",
        { className: "pv-pair" },
        range("size", t("preview.textSize"), 9, 16, 0.5, (n) =>
          t("preview.points", { n: persianDigits(n).replace(".", "٫") }),
        ),
        range("leading", t("preview.leading"), 1.4, 2.4, 0.1, (n) =>
          persianDigits(+n.toFixed(1)).replace(".", "٫"),
        ),
      ),
      el(
        "div",
        { className: "pv-checks" },
        check("justify", t("preview.justify")),
        marginBoxes() ? check("header", t("preview.header")) : null,
        marginBoxes() ? check("numbers", t("preview.numbers")) : null,
      ),
    );
    if (focused >= 0) controls()[focused]?.focus({ preventScroll: true });
  }

  /** Puts the text into pages as they come near the view. */
  let fillers = new Map<Element, () => void>();
  const seen = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        fillers.get(entry.target)?.();
        fillers.delete(entry.target);
        seen.unobserve(entry.target);
      }
    },
    { root: desk, rootMargin: "1200px 0px" },
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  function scheduleRender(ms = 280) {
    if (element.hidden) return;
    clearTimeout(timer);
    timer = setTimeout(render, ms);
  }

  /** Lays the document out on pages, scaled to the pane. */
  function render() {
    clearTimeout(timer);
    const source = host.source();
    if (element.hidden || !source) return;
    const s = host.settings();
    const g = pageGeometry(s);
    const gap = 2 * g.margin;
    const vars = printVars(s, host.writeFont());
    const flow = () => {
      const node = el("div", { className: "pv-flow", dir: "rtl" });
      node.style.width = `${g.textWidth}px`;
      node.style.height = `${g.textHeight}px`;
      node.style.columnWidth = `${g.textWidth}px`;
      node.style.columnGap = `${gap}px`;
      for (const [name, value] of Object.entries(vars))
        node.style.setProperty(name, value);
      node.append(paperCopy(source));
      return node;
    };
    // Measured off screen, then shown one column a page.
    const measure = flow();
    measure.classList.add("pv-measure");
    document.body.append(measure);
    const pages = pageCount(measure.scrollWidth, g.textWidth, gap);
    measure.remove();
    const room = Math.max(160, desk.clientWidth - 48);
    const scale = Math.min(1, room / g.width);
    const title = host.title();
    const boxes = marginBoxes();
    const scroll = desk.scrollTop;
    // Each page holds a whole copy of the text, so only pages near the
    // view get one; the rest fill in as they scroll near.
    seen.disconnect();
    const fill = new Map<Element, () => void>();
    fillers = fill;
    desk.replaceChildren(
      ...Array.from({ length: pages }, (_, index) => {
        const text = el("div", { className: "pv-text" });
        fill.set(text, () => {
          const page = flow();
          // Right to left: later columns lie to the left.
          page.style.transform = `translateX(${index * (g.textWidth + gap)}px)`;
          text.append(page);
        });
        seen.observe(text);
        const sheet = el(
          "div",
          { className: "pv-sheet" },
          text,
          boxes && s.header && title && index
            ? el("div", { className: "pv-running" }, title)
            : null,
          boxes && s.numbers
            ? el("div", { className: "pv-number" }, persianDigits(index + 1))
            : null,
        );
        sheet.style.width = `${g.width}px`;
        sheet.style.height = `${g.height}px`;
        sheet.style.setProperty("--pv-margin", `${g.margin}px`);
        for (const [name, value] of Object.entries(vars))
          sheet.style.setProperty(name, value);
        sheet.style.transform = `scale(${scale})`;
        return el(
          "div",
          {
            className: "pv-slot",
            "aria-label": t("preview.pageOf", {
              n: persianDigits(index + 1),
              total: persianDigits(pages),
            }),
            role: "img",
          },
          sheet,
        );
      }),
    );
    desk.style.setProperty("--pv-w", `${g.width * scale}px`);
    desk.style.setProperty("--pv-h", `${g.height * scale}px`);
    desk.scrollTop = scroll;
    count.textContent = t("preview.pages", { n: persianDigits(pages) });
  }

  /** Builds the printed copy and opens the browser's print dialog. */
  function printNow() {
    preparePrint();
    setTimeout(() => print(), 30);
  }

  /** The copy the browser prints, and its @page rules. Run before every
   * print, the browser's own menu included. */
  function preparePrint() {
    const source = host.source();
    if (!source) return;
    const s = host.settings();
    const vars = printVars(s, host.writeFont());
    let root = document.getElementById("print-root");
    if (!root) {
      root = el("div", { id: "print-root", dir: "rtl" });
      document.body.append(root);
    }
    for (const [name, value] of Object.entries(vars))
      root.style.setProperty(name, value);
    root.replaceChildren(paperCopy(source));
    let rules = document.getElementById("print-page") as HTMLStyleElement;
    if (!rules) {
      rules = el("style", { id: "print-page" });
      document.head.append(rules);
    }
    rules.textContent = `@media print{${pageRules(
      s,
      host.title(),
      vars["--pv-font"],
      marginBoxes(),
    )}}`;
  }

  // The browser's own Print menu prints the same pages.
  addEventListener("beforeprint", preparePrint);
  // A wider or narrower pane rescales the pages.
  new ResizeObserver(() => scheduleRender(120)).observe(desk);

  return {
    element,
    get open() {
      return !element.hidden;
    },
    show() {
      element.hidden = false;
      render();
      printButton.focus({ preventScroll: true });
    },
    hide() {
      element.hidden = true;
      seen.disconnect();
      fillers.clear();
      desk.replaceChildren();
    },
    /** After the text changes. */
    changed: () => scheduleRender(),
    render,
    print: printNow,
  };
}
