import { DurableObject } from "cloudflare:workers";
import {
  forgetOtherDays,
  peek,
  release,
  resetAt,
  setup,
  take,
  utcDay,
  type Client,
} from "./counter";
import { handle, type Counter, type Env as HandlerEnv } from "./handler";

interface Env extends HandlerEnv {
  COUNTER: DurableObjectNamespace<DailyCounter>;
}

/** The one global count (a single instance, named "global"). */
export class DailyCounter extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    setup(ctx.storage.sql);
  }
  take(limit: number, client?: Client) {
    const now = Date.now();
    const result = take(this.ctx.storage.sql, limit, now, client);
    // Wake at the next UTC midnight to delete the day's counts, hashes and
    // salt, even if no request comes the next day.
    void this.ctx.storage.setAlarm(Date.parse(resetAt(now)));
    return result;
  }
  alarm() {
    forgetOtherDays(this.ctx.storage.sql, utcDay(Date.now()));
  }
  release(day: string, ip?: string) {
    release(this.ctx.storage.sql, day, ip);
  }
  peek(ip?: string) {
    return peek(this.ctx.storage.sql, Date.now(), ip);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const stub = env.COUNTER.get(env.COUNTER.idFromName("global"));
    const counter: Counter = {
      take: async (limit, client) => stub.take(limit, client),
      release: async (day, ip) => stub.release(day, ip),
      peek: async (ip) => stub.peek(ip),
    };
    const country = (request as { cf?: { country?: unknown } }).cf?.country;
    return handle(request, env, {
      counter,
      country: typeof country === "string" ? country : undefined,
      // The visitor's address, as Cloudflare's edge sets it.
      ip: request.headers.get("CF-Connecting-IP") ?? undefined,
    });
  },
} satisfies ExportedHandler<Env>;
