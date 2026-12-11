/**
 * The test server: sign-in and AI. On the website it is the page's own
 * origin; in the iOS and Android apps it is the address set at build time
 * (SARV_SERVER) or in settings.
 */
declare const SARV_SERVER: string;

export interface User {
  username: string;
  region: "iran" | "outside";
  ai: boolean;
  aiLeft: number;
}

const TOKEN = "sarv.token";
const SERVER = "sarv.server";

/** True inside the iOS or Android app. */
export const isNative = !!(globalThis as any).Capacitor?.isNativePlatform?.();

export function serverUrl() {
  if (!isNative) return "";
  try {
    return localStorage.getItem(SERVER) || SARV_SERVER;
  } catch {
    return SARV_SERVER;
  }
}

export function setServerUrl(url: string) {
  localStorage.setItem(SERVER, url.replace(/\/+$/, ""));
}

function token() {
  try {
    return localStorage.getItem(TOKEN) ?? "";
  } catch {
    return "";
  }
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

let signedOut: () => void = () => {};
export function onSignedOut(callback: () => void) {
  signedOut = callback;
}

async function call<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${serverUrl()}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        // The website signs in with a cookie; the apps with this token.
        ...(isNative && token() ? { Authorization: `Bearer ${token()}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: isNative ? "omit" : "same-origin",
      signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError("OFFLINE", 0);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== "/api/login") signedOut();
    throw new ApiError(data.error ?? "FAILED", response.status);
  }
  return data as T;
}

async function signIn(path: string, body: object) {
  const data = await call<{ token: string; user: User }>(path, body);
  if (isNative) localStorage.setItem(TOKEN, data.token);
  return data.user;
}

export const api = {
  login: (username: string, password: string) =>
    signIn("/api/login", { username, password }),
  register: (invite: string, username: string, password: string) =>
    signIn("/api/register", { invite, username, password }),
  me: () => call<{ user: User }>("/api/me").then((data) => data.user),
  async logout() {
    try {
      await call("/api/logout", {});
    } finally {
      localStorage.removeItem(TOKEN);
    }
  },
  password: (current: string, password: string) =>
    call("/api/password", { current, password }),
  ai: (
    request: {
      operation: "rewrite" | "translate";
      text: string;
      style?: string;
      register?: string;
      targetLanguage?: "en" | "fa";
    },
    signal?: AbortSignal,
  ) => call<{ text: string; aiLeft: number }>("/api/ai", request, signal),
};

/** Persian messages for the server's error codes. */
export function errorMessage(error: unknown) {
  const code = error instanceof ApiError ? error.code : "FAILED";
  return (
    {
      OFFLINE: "به سرور «سرو» وصل نشد. اتصال اینترنت را بررسی کنید.",
      CREDENTIALS: "نام کاربری یا گذرواژه درست نیست.",
      LIMITED: "تلاش‌های زیادی شد. پانزده دقیقه دیگر دوباره امتحان کنید.",
      INVITE: "این کد دعوت درست نیست یا قبلاً استفاده شده است.",
      USERNAME:
        "نام کاربری ۳ تا ۳۲ نویسهٔ لاتین باشد: حرف، رقم، نقطه، خط تیره یا زیرخط.",
      TAKEN: "این نام کاربری گرفته شده است.",
      PASSWORD: "گذرواژه دست‌کم ۱۰ نویسه باشد.",
      QUOTA:
        "سهم امروز بازنویسی با هوش مصنوعی تمام شد. فردا دوباره امتحان کنید.",
      AI_UNAVAILABLE: "بازنویسی با هوش مصنوعی برای این حساب در دسترس نیست.",
      LENGTH: "متن انتخاب‌شده خیلی بلند است. بخش کوتاه‌تری را انتخاب کنید.",
      RATE_LIMITED: "سرویس هوش مصنوعی شلوغ است. کمی بعد دوباره امتحان کنید.",
      TIMEOUT: "پاسخ هوش مصنوعی دیر شد. دوباره امتحان کنید.",
      REFUSED: "هوش مصنوعی این متن را بازنویسی نکرد.",
    }[code] ?? "کار انجام نشد. دوباره امتحان کنید."
  );
}
