// Publishes the built website (app/web) to a GitHub Pages repository.
//
//   npm run build:web
//   node scripts/deploy-web.mjs OWNER/REPO   (Sarv: baaqcheh/baaqcheh.github.io)
//
// The target repository holds only the built files, one commit per deploy,
// on its `main` branch. Pages there serves `main` from the root folder. Use a
// repository named OWNER.github.io so the site gets its own address
// (https://OWNER.github.io/) and shares browser storage with nothing else.
// Nothing secret is in app/web: the site has no key of its own.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const target = process.argv[2];
if (!target || !/^[\w.-]+\/[\w.-]+$/.test(target))
  throw new Error("Usage: node scripts/deploy-web.mjs OWNER/REPO");
const site = path.resolve("app/web");
if (!existsSync(path.join(site, "write.html")))
  throw new Error("app/web is missing. Run `npm run build:web` first.");

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
const commit = run("git", ["rev-parse", "--short", "HEAD"]);
const dirty = run("git", ["status", "--porcelain", "--untracked-files=no"]);

const dir = mkdtempSync(path.join(tmpdir(), "sarv-deploy-"));
try {
  cpSync(site, dir, { recursive: true });
  run("git", ["init", "-q", "-b", "main"], dir);
  run("git", ["add", "-A"], dir);
  run(
    "git",
    [
      "commit",
      "-q",
      "-m",
      `Site built from ${commit}${dirty ? " (with uncommitted changes)" : ""}`,
    ],
    dir,
  );
  // One commit per deploy: old builds are not kept in the history.
  run(
    "git",
    ["push", "-q", "--force", `https://github.com/${target}.git`, "main"],
    dir,
  );
  console.log(`Pushed the site to ${target} (main).`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
