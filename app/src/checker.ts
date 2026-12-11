/** Runs Dast's Persian checker (the extension's own worker) on the page. */
import type { EngineOptions, Issue } from "../../src/engine";

const LIMIT = 18000;
let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<
  number,
  {
    resolve: (result: { issues: Issue[]; pending: boolean }) => void;
    reject: (error: Error) => void;
  }
>();

function getWorker() {
  if (worker) return worker;
  worker = new Worker("grammar-worker.js");
  worker.onmessage = ({ data }) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if (data.ok)
      request.resolve({ issues: data.issues, pending: data.pending === true });
    else request.reject(new Error(data.error));
  };
  worker.onerror = () => {
    for (const request of pending.values())
      request.reject(new Error("checker"));
    pending.clear();
    worker?.terminate();
    worker = undefined;
  };
  return worker;
}

function checkPart(text: string, options: EngineOptions) {
  return new Promise<{ issues: Issue[]; pending: boolean }>((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, text, language: "fa", options });
  });
}

/**
 * Long documents go in parts that end at line breaks, or else at a space,
 * never inside a word. A check that is no longer current stops early.
 * `pending`: the context model was still scoring a part; check again soon
 * for its cards.
 */
export async function check(
  text: string,
  options: EngineOptions,
  isCurrent: () => boolean = () => true,
) {
  const issues: Issue[] = [];
  let pending = false;
  let start = 0;
  while (start < text.length) {
    if (!isCurrent()) return { issues, pending };
    let end = Math.min(text.length, start + LIMIT);
    if (end < text.length) {
      const lineEnd = text.lastIndexOf("\n", end);
      if (lineEnd > start) end = lineEnd + 1;
      else {
        const space = text.lastIndexOf(" ", end);
        if (space > start) end = space + 1;
        else if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      }
    }
    const part = text.slice(start, end);
    if (part.trim()) {
      const result = await checkPart(part, options);
      pending ||= result.pending;
      for (const issue of result.issues)
        issues.push({ ...issue, offset: issue.offset + start });
    }
    start = end;
  }
  return { issues, pending };
}
