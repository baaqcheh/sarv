/**
 * The global daily count, and a smaller count per visitor so one client
 * cannot use up the day for everyone. Only today's rows are kept.
 *
 * Visitors are never stored by address: each is a keyed hash (HMAC-SHA-256)
 * of the address under a random salt made for the day. The salt is deleted
 * with the day's rows (at the first request of a new day, and by the Durable
 * Object's alarm at UTC midnight), so yesterday's hashes cannot be linked to
 * an address or to today's. IPv6 addresses count by their /64 prefix, which one
 * connection usually owns whole.
 *
 * The functions take a minimal SQL interface so they can be tested with any
 * SQLite; in the Worker it is the Durable Object's `ctx.storage.sql`. A
 * Durable Object runs one call at a time and these functions never await, so
 * each check-and-increment is atomic.
 */
import { createHmac } from "node:crypto";

export interface Sql {
  exec(query: string, ...bindings: (string | number)[]): {
    toArray(): Record<string, unknown>[];
  };
}

export interface Count {
  /** The UTC day, YYYY-MM-DD. */
  day: string;
  used: number;
}

export function utcDay(now: number) {
  return new Date(now).toISOString().slice(0, 10);
}

/** The next UTC midnight, when the count starts again. */
export function resetAt(now: number) {
  const date = new Date(now);
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1),
  ).toISOString();
}

export function setup(sql: Sql) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS days (day TEXT PRIMARY KEY, used INTEGER NOT NULL)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS clients (day TEXT NOT NULL, client TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (day, client))",
  );
}

/** Today's rows only: yesterday's counts, hashes and salt are deleted. */
export function forgetOtherDays(sql: Sql, day: string) {
  sql.exec("DELETE FROM days WHERE day <> ?", day);
  sql.exec("DELETE FROM salts WHERE day <> ?", day);
  sql.exec("DELETE FROM clients WHERE day <> ?", day);
}

/** The part of an address that names one visitor: an IPv4 address whole,
 * an IPv6 address by its first 64 bits. */
export function clientPrefix(ip: string) {
  const address = ip.trim().toLowerCase();
  if (!address.includes(":")) return address;
  const [head, tail] = address.split("::");
  const groups = (part: string | undefined) =>
    part ? part.split(":").filter(Boolean) : [];
  const front = groups(head);
  const back = tail === undefined ? [] : groups(tail);
  const missing = Math.max(8 - front.length - back.length, 0);
  const full = [...front, ...Array(missing).fill("0"), ...back];
  return full
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":") + "::/64";
}

function salt(sql: Sql, day: string) {
  const row = sql.exec("SELECT salt FROM salts WHERE day = ?", day).toArray()[0];
  if (typeof row?.salt === "string") return row.salt;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const fresh = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  sql.exec("INSERT INTO salts (day, salt) VALUES (?, ?)", day, fresh);
  return fresh;
}

/** The visitor's key for the day; the address itself is not kept. */
function clientKey(sql: Sql, day: string, ip: string) {
  return createHmac("sha256", salt(sql, day))
    .update(clientPrefix(ip))
    .digest("hex");
}

function clientUsed(sql: Sql, day: string, key: string) {
  const row = sql
    .exec("SELECT used FROM clients WHERE day = ? AND client = ?", day, key)
    .toArray()[0];
  return Number(row?.used ?? 0);
}

/** Who is asking, and how many uses a day one visitor may take
 * (0: no per-visitor cap). */
export interface Client {
  ip: string;
  limit: number;
}

function used(sql: Sql, day: string) {
  const row = sql.exec("SELECT used FROM days WHERE day = ?", day).toArray()[0];
  return Number(row?.used ?? 0);
}

/** Takes one use if today's count, and the visitor's, are both under their
 * limits. Checking and counting happen in one synchronous step. */
export function take(
  sql: Sql,
  limit: number,
  now: number,
  client?: Client,
): Count & {
  ok: boolean;
  reason?: "daily_limit" | "client_limit";
  clientUsed?: number;
} {
  const day = utcDay(now);
  forgetOtherDays(sql, day);
  const current = used(sql, day);
  const key = client && client.limit > 0 ? clientKey(sql, day, client.ip) : null;
  const mine = key ? clientUsed(sql, day, key) : undefined;
  if (current >= limit)
    return { ok: false, reason: "daily_limit", day, used: current, clientUsed: mine };
  if (key && mine !== undefined && mine >= client!.limit)
    return { ok: false, reason: "client_limit", day, used: current, clientUsed: mine };
  sql.exec(
    "INSERT INTO days (day, used) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET used = used + 1",
    day,
  );
  if (key)
    sql.exec(
      "INSERT INTO clients (day, client, used) VALUES (?, ?, 1) ON CONFLICT(day, client) DO UPDATE SET used = used + 1",
      day,
      key,
    );
  return {
    ok: true,
    day,
    used: current + 1,
    clientUsed: mine === undefined ? undefined : mine + 1,
  };
}

/** Gives back a use taken earlier the same day (Anthropic answered with an
 * error, so nothing was generated). A use from a day that has passed is not
 * returned. */
export function release(sql: Sql, day: string, ip?: string) {
  sql.exec(
    "UPDATE days SET used = MAX(used - 1, 0) WHERE day = ?",
    day,
  );
  if (ip === undefined) return;
  const row = sql.exec("SELECT salt FROM salts WHERE day = ?", day).toArray()[0];
  if (typeof row?.salt !== "string") return;
  const key = clientKey(sql, day, ip);
  sql.exec(
    "UPDATE clients SET used = MAX(used - 1, 0) WHERE day = ? AND client = ?",
    day,
    key,
  );
}

/** Today's count, and the visitor's when an address is given. Reading does
 * not create a salt or a row. */
export function peek(sql: Sql, now: number, ip?: string): Count & { clientUsed?: number } {
  const day = utcDay(now);
  const result: Count & { clientUsed?: number } = { day, used: used(sql, day) };
  if (ip !== undefined) {
    const row = sql.exec("SELECT salt FROM salts WHERE day = ?", day).toArray()[0];
    result.clientUsed =
      typeof row?.salt === "string" ? clientUsed(sql, day, clientKey(sql, day, ip)) : 0;
  }
  return result;
}
