// Publishes the built website (app/web) into a folder of a GitHub Pages
// repository.
//
//   npm run build:web
//   node scripts/deploy-web.mjs OWNER/REPO [FOLDER]
//   (Sarv: baaqcheh/baaqcheh.github.io sarv → https://baaqcheh.github.io/sarv/)
//
// The target repository is the baaqcheh home page; Sarv lives in its own
// folder there (default "sarv"). The script clones the repository, replaces
// only that folder with the new build, commits and pushes to `main`. The rest
// of the repository (the home page) is left as it is. Pages there serves
// `main` from the root folder. Nothing secret is in app/web: the site has no
// key of its own.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const target = process.argv[2];
const folder = process.argv[3] ?? "sarv";
if (!target || !/^[\w.-]+\/[\w.-]+$/.test(target))
  throw new Error("Usage: node scripts/deploy-web.mjs OWNER/REPO [FOLDER]");
if (!/^[\w.-]+$/.test(folder) || folder === ".git" || folder === "..")
  throw new Error(`Not a usable folder name: ${folder}`);
const site = path.resolve("app/web");
if (!existsSync(path.join(site, "write.html")))
  throw new Error("app/web is missing. Run `npm run build:web` first.");

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
const commit = run("git", ["rev-parse", "--short", "HEAD"]);
const dirty = run("git", ["status", "--porcelain", "--untracked-files=no"]);
const url = `https://github.com/${target}.git`;

const dir = mkdtempSync(path.join(tmpdir(), "sarv-deploy-"));
try {
  run("git", ["clone", "-q", "--depth", "1", "--branch", "main", url, dir]);
  const out = path.join(dir, folder);
  rmSync(out, { recursive: true, force: true });
  cpSync(site, out, { recursive: true });
  run("git", ["add", "-A", "--", folder], dir);
  if (!run("git", ["status", "--porcelain", "--", folder], dir)) {
    console.log(`${target}/${folder} already has this build; nothing to push.`);
  } else {
    run(
      "git",
      [
        "commit",
        "-q",
        "-m",
        `Sarv built from ${commit}${dirty ? " (with uncommitted changes)" : ""}`,
      ],
      dir,
    );
    run("git", ["push", "-q", "origin", "main"], dir);
    console.log(`Pushed Sarv to ${target}, folder ${folder}/ (main).`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
