// Scores earlier versions of Vira with today's benchmark, for a before/after.
//
//   node scripts/bench-compare.mjs ea8c97b HEAD     # any commits, tags or branches
//   node scripts/bench-compare.mjs --baseline HEAD  # include bare Hunspell
//
// Each commit is checked out in a temporary worktree that borrows this
// checkout's node_modules; the benchmark data and sentences come from here.
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, symlink, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const refs = process.argv.slice(2);
const run = (args) =>
  execFileSync("npx", ["tsx", "scripts/bench.ts", "--quiet", ...args], {
    stdio: "inherit",
  });
const labels = [];
for (const ref of refs) {
  if (ref === "--baseline") {
    run(["--baseline"]);
    labels.push("hunspell");
    continue;
  }
  const sha = execFileSync("git", ["rev-parse", "--short", ref])
    .toString()
    .trim();
  const dir = await mkdtemp(path.join(tmpdir(), `vira-bench-${sha}-`));
  try {
    execFileSync("git", ["worktree", "add", "--detach", dir, sha], {
      stdio: "ignore",
    });
    await symlink(path.resolve("node_modules"), path.join(dir, "node_modules"));
    run(["--src", dir, "--label", sha]);
    labels.push(sha);
  } finally {
    execFileSync("git", ["worktree", "remove", "--force", dir], {
      stdio: "ignore",
    });
    await rm(dir, { recursive: true, force: true });
  }
}

// One table of the headline numbers.
const rows = [];
for (const label of labels) {
  const r = JSON.parse(await readFile(`bench/results/${label}.json`, "utf8"));
  rows.push({
    version: label,
    "FAspell caught %": r.faspell?.recall,
    "FAspell right fix %": r.faspell?.top1,
    "correct words flagged %": r.faspell?.correctWordsFlagged,
    "sentences precision %": r.sentences.precision,
    "sentences caught %": r.sentences.recall,
    "sentences right fix %": r.sentences.top1,
    "PerSpell precision %": r.perspell?.precision,
    "PerSpell caught %": r.perspell?.recall,
    "PerSpell right fix %": r.perspell?.top1,
    "false alarms /1k words": r.clean.per1000,
    "ms /1k words": r.clean.msPer1000Words,
  });
}
console.table(rows);
