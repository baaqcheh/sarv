/**
 * Underlines for the checker's findings. Drawn as decorations, so the
 * document text never changes until the writer accepts a suggestion, and
 * moved along with every edit made while a check is running.
 */
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Issue } from "../../src/engine";
import { textMap } from "./text-map";

export interface Located extends Issue {
  key: string;
  from: number;
  to: number;
}

interface IssueState {
  issues: Located[];
  active: string | null;
  decorations: DecorationSet;
}

export const issuesKey = new PluginKey<IssueState>("vira-issues");

function decorate(doc: PMNode, issues: Located[], active: string | null) {
  return DecorationSet.create(
    doc,
    issues.map((issue) =>
      Decoration.inline(
        issue.from,
        issue.to,
        {
          class: `vira-issue vira-${issue.category}${issue.key === active ? " is-active" : ""}`,
          "data-issue": issue.key,
        },
        { key: issue.key },
      ),
    ),
  );
}

/** Places checker results computed on `doc` into the current document. */
export function locate(
  doc: PMNode,
  issues: Issue[],
  mapping: Mapping,
  current: PMNode,
): Located[] {
  const map = textMap(doc);
  const located: Located[] = [];
  const seen = new Set<string>();
  for (const issue of issues) {
    const range = map.range(issue.offset, issue.length);
    if (!range) continue;
    const from = mapping.map(range.from, 1);
    const to = mapping.map(range.to, -1);
    if (to <= from) continue;
    // Skip findings whose words were edited while the check ran.
    if (current.textBetween(from, to) !== issue.original) continue;
    const key = `${issue.ruleId}:${from}:${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    located.push({ ...issue, key, from, to });
  }
  return located.sort((a, b) => a.from - b.from);
}

export function issueState(state: EditorState) {
  return issuesKey.getState(state)!;
}

export const Issues = Extension.create({
  name: "viraIssues",
  addProseMirrorPlugins() {
    return [
      new Plugin<IssueState>({
        key: issuesKey,
        state: {
          init: (_, state) => ({
            issues: [],
            active: null,
            decorations: DecorationSet.empty,
          }),
          apply(tr, value, _old, state) {
            const meta = tr.getMeta(issuesKey) as
              | { issues?: Located[]; active?: string | null }
              | undefined;
            let issues = value.issues;
            let active = value.active;
            if (tr.docChanged)
              issues = issues.flatMap((issue) => {
                const from = tr.mapping.map(issue.from, 1);
                const to = tr.mapping.map(issue.to, -1);
                // An edited underline disappears until the next check.
                if (
                  to <= from ||
                  state.doc.textBetween(from, to) !== issue.original
                )
                  return [];
                return [{ ...issue, from, to }];
              });
            if (meta?.issues) issues = meta.issues;
            if (meta && "active" in meta) active = meta.active ?? null;
            if (active && !issues.some((issue) => issue.key === active))
              active = null;
            if (!tr.docChanged && !meta) return value;
            return {
              issues,
              active,
              decorations: decorate(state.doc, issues, active),
            };
          },
        },
        props: {
          decorations: (state) => issuesKey.getState(state)?.decorations,
        },
      }),
    ];
  },
});
