/**
 * The owner's tool for the test server. Run on the server:
 *
 *   npx tsx app/server/owner.ts invite outside 3   three invite codes
 *   npx tsx app/server/owner.ts invites            codes and who used them
 *   npx tsx app/server/owner.ts users              accounts
 *   npx tsx app/server/owner.ts region NAME iran   change an account's region
 *   npx tsx app/server/owner.ts disable NAME       (enable NAME)
 *   npx tsx app/server/owner.ts reset NAME         prints a new password
 *   npx tsx app/server/owner.ts ai off             kill switch (ai on)
 *   npx tsx app/server/owner.ts block iran         refuse a region (unblock)
 *   npx tsx app/server/owner.ts quota 40           AI requests per day
 *
 * The running server reads the changes on its next request.
 */
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Store, type Region } from "./store";
import { setting } from "./env";

const here = fileURLToPath(new URL(".", import.meta.url));
const store = new Store(resolve(setting("DATA") ?? join(here, "data")));
const [command, first, second] = process.argv.slice(2);

function region(value: string | undefined): Region {
  if (value !== "iran" && value !== "outside")
    throw new Error('Region is "iran" or "outside".');
  return value;
}

switch (command) {
  case "invite": {
    const count = Math.min(50, Math.max(1, Number(second ?? 1)));
    const where = region(first);
    for (let i = 0; i < count; i++) console.log(store.createInvite(where));
    break;
  }
  case "invites":
    for (const invite of store.invites())
      console.log(
        `${invite.code}  ${invite.region.padEnd(7)}  ${invite.used ? `used by ${invite.used}` : "unused"}`,
      );
    break;
  case "users":
    for (const account of store.accounts())
      console.log(
        `${account.username.padEnd(20)} ${account.region.padEnd(7)} ${account.disabled ? "disabled" : "active"}  since ${account.created}`,
      );
    break;
  case "region":
    store.update(first, { region: region(second) });
    console.log(`${first}: ${second}`);
    break;
  case "disable":
  case "enable":
    store.update(first, { disabled: command === "disable" });
    console.log(`${first}: ${command}d`);
    break;
  case "reset": {
    const password = randomBytes(12).toString("base64url");
    await store.setPassword(first, password);
    console.log(`New password for ${first}: ${password}`);
    break;
  }
  case "ai":
    store.setConfig({ aiEnabled: first === "on" });
    console.log(`AI ${first === "on" ? "on" : "off"}`);
    break;
  case "block":
  case "unblock": {
    const where = region(first);
    const blocked = new Set(store.config.blockedRegions);
    if (command === "block") blocked.add(where);
    else blocked.delete(where);
    store.setConfig({ blockedRegions: [...blocked] });
    console.log(`Blocked regions: ${[...blocked].join(", ") || "none"}`);
    break;
  }
  case "quota":
    store.setConfig({ dailyAi: Math.max(0, Number(first)) });
    console.log(`AI requests per day: ${store.config.dailyAi}`);
    break;
  default:
    console.log(
      "Commands: invite REGION [COUNT], invites, users, region NAME REGION, disable NAME, enable NAME, reset NAME, ai on|off, block REGION, unblock REGION, quota N",
    );
}
