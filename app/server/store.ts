/**
 * Accounts, invites, sessions and daily AI use, kept as small JSON files in
 * the data folder. Holds no document text and no IP addresses.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export type Region = "iran" | "outside";

export interface Account {
  username: string;
  password: string;
  region: Region;
  disabled?: boolean;
  created: string;
}
export interface Invite {
  code: string;
  region: Region;
  created: string;
  used?: string;
}
interface Session {
  username: string;
  expires: number;
}
export interface Config {
  /** Kill switch for every AI route. */
  aiEnabled: boolean;
  /** Regions refused entirely (sign-in and API), e.g. if the rules change. */
  blockedRegions: Region[];
  dailyAi: number;
}
interface Data {
  accounts: Record<string, Account>;
  invites: Invite[];
  sessions: Record<string, Session>;
  usage: Record<string, { day: string; ai: number }>;
  config: Config;
}

const SESSION_DAYS = 30;
export const DEFAULT_CONFIG: Config = {
  aiEnabled: true,
  blockedRegions: [],
  dailyAi: 40,
};

export class Store {
  private data: Data;
  private file: string;
  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.file = join(directory, "barg.json");
    // vira.json: saved before Barg was renamed from Vira (December 2026).
    const legacy = join(directory, "vira.json");
    if (!existsSync(this.file) && existsSync(legacy))
      try {
        renameSync(legacy, this.file);
      } catch (error) {
        // Another process (the server or the owner's tool) moved it first.
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    else if (existsSync(legacy))
      console.warn(
        `Both ${this.file} and ${legacy} exist: using the first. Stop any server still running the old version.`,
      );
    try {
      this.data = JSON.parse(readFileSync(this.file, "utf8"));
    } catch {
      this.data = {
        accounts: {},
        invites: [],
        sessions: {},
        usage: {},
        config: DEFAULT_CONFIG,
      };
    }
    this.data.config = { ...DEFAULT_CONFIG, ...this.data.config };
  }
  /** Re-reads the file, so the owner's tool takes effect without a restart. */
  reload() {
    try {
      this.data = JSON.parse(readFileSync(this.file, "utf8"));
      this.data.config = { ...DEFAULT_CONFIG, ...this.data.config };
    } catch {}
  }
  save() {
    const temporary = `${this.file}.tmp`;
    writeFileSync(temporary, JSON.stringify(this.data, null, 2), {
      mode: 0o600,
    });
    renameSync(temporary, this.file);
  }
  get config() {
    return this.data.config;
  }
  /**
   * Every write re-reads the file, changes it and writes it back without
   * waiting in between, so neither the server nor the owner's tool undoes
   * the other's changes. Slow work (password hashing) happens before.
   */
  private mutate<T>(change: (data: Data) => T): T {
    this.reload();
    const result = change(this.data);
    this.save();
    return result;
  }
  setConfig(patch: Partial<Config>) {
    this.mutate((data) => {
      data.config = { ...data.config, ...patch };
    });
  }
  accounts() {
    return Object.values(this.data.accounts);
  }
  account(username: string): Account | undefined {
    return this.data.accounts[normalizeUsername(username)];
  }
  invites() {
    return this.data.invites;
  }
  createInvite(region: Region): string {
    // Twelve letters and digits without look-alikes, grouped for reading.
    const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
    const bytes = randomBytes(12);
    const raw = [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
    const code = raw.match(/.{4}/g)!.join("-");
    this.mutate((data) =>
      data.invites.push({ code, region, created: new Date().toISOString() }),
    );
    return code;
  }
  async register(code: string, username: string, password: string) {
    const name = normalizeUsername(username);
    if (!validUsername(name)) throw new StoreError("USERNAME");
    checkPassword(password);
    const wanted = String(code).trim().toLowerCase();
    const findInvite = (data: Data) =>
      data.invites.find((item) => item.code === wanted && !item.used);
    if (!findInvite(this.data)) throw new StoreError("INVITE");
    if (this.data.accounts[name]) throw new StoreError("TAKEN");
    const hash = await hashPassword(password);
    return this.mutate((data) => {
      // Checked again: another request may have used the invite meanwhile.
      const invite = findInvite(data);
      if (!invite) throw new StoreError("INVITE");
      if (data.accounts[name]) throw new StoreError("TAKEN");
      invite.used = name;
      return (data.accounts[name] = {
        username: name,
        password: hash,
        region: invite.region,
        created: new Date().toISOString().slice(0, 10),
      });
    });
  }
  async verify(username: string, password: string) {
    const name = normalizeUsername(username);
    const stored = this.data.accounts[name]?.password ?? DUMMY_HASH;
    // Hash anyway, so a missing account takes as long as a wrong password.
    const ok = await verifyPassword(password, stored);
    this.reload();
    const account = this.data.accounts[name];
    return ok && account && !account.disabled ? account : undefined;
  }
  async setPassword(username: string, password: string) {
    if (!this.account(username)) throw new StoreError("UNKNOWN");
    checkPassword(password);
    const hash = await hashPassword(password);
    this.mutate((data) => {
      const account = data.accounts[normalizeUsername(username)];
      if (!account) throw new StoreError("UNKNOWN");
      account.password = hash;
      endSessions(data, account.username);
    });
  }
  update(
    username: string,
    patch: Partial<Pick<Account, "region" | "disabled">>,
  ) {
    this.mutate((data) => {
      const account = data.accounts[normalizeUsername(username)];
      if (!account) throw new StoreError("UNKNOWN");
      Object.assign(account, patch);
      if (patch.disabled) endSessions(data, account.username);
    });
  }
  startSession(username: string) {
    const token = randomBytes(32).toString("base64url");
    this.mutate((data) => {
      const now = Date.now();
      for (const [key, session] of Object.entries(data.sessions))
        if (session.expires < now) delete data.sessions[key];
      data.sessions[digest(token)] = {
        username,
        expires: now + SESSION_DAYS * 86400000,
      };
    });
    return token;
  }
  session(token: string | undefined): Account | undefined {
    if (!token) return undefined;
    const session = this.data.sessions[digest(token)];
    if (!session || session.expires < Date.now()) return undefined;
    const account = this.account(session.username);
    if (!account || account.disabled) return undefined;
    if (this.config.blockedRegions.includes(account.region)) return undefined;
    return account;
  }
  endSession(token: string) {
    this.mutate((data) => {
      delete data.sessions[digest(token)];
    });
  }
  /** Counts one AI request; false once today's allowance is used. */
  useAi(username: string): { ok: boolean; left: number } {
    return this.mutate((data) => {
      const day = new Date().toISOString().slice(0, 10);
      const usage =
        data.usage[username]?.day === day
          ? data.usage[username]
          : { day, ai: 0 };
      if (usage.ai >= data.config.dailyAi) return { ok: false, left: 0 };
      usage.ai += 1;
      data.usage[username] = usage;
      return { ok: true, left: data.config.dailyAi - usage.ai };
    });
  }
  aiLeft(username: string) {
    const day = new Date().toISOString().slice(0, 10);
    const used =
      this.data.usage[username]?.day === day ? this.data.usage[username].ai : 0;
    return Math.max(0, this.config.dailyAi - used);
  }
}

export class StoreError extends Error {
  constructor(
    readonly code: "INVITE" | "USERNAME" | "TAKEN" | "PASSWORD" | "UNKNOWN",
  ) {
    super(code);
  }
}

export function normalizeUsername(username: string) {
  return String(username).trim().toLowerCase();
}

export function validUsername(name: string) {
  return /^[a-z0-9_.-]{3,32}$/.test(name);
}

function endSessions(data: Data, username: string) {
  for (const [key, session] of Object.entries(data.sessions))
    if (session.username === username) delete data.sessions[key];
}

function checkPassword(password: string) {
  if (
    typeof password !== "string" ||
    password.length < 10 ||
    password.length > 200
  )
    throw new StoreError("PASSWORD");
}

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

// scrypt from Node's standard library (no native add-on to build on the
// server); about 64 MB and a tenth of a second per attempt.
const N = 1 << 16;
const R = 8;
const P = 1;
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password.normalize("NFKC"),
      salt,
      32,
      { N, r: R, p: P, maxmem: 256 * N * R },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [kind, , , , salt, key] = stored.split("$");
  if (kind !== "scrypt" || !salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const actual = await derive(String(password), Buffer.from(salt, "base64"));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const DUMMY_HASH =
  "scrypt$65536$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
