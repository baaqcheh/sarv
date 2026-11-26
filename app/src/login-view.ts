/** Sign in, or create an account with an invite code. */
import {
  api,
  errorMessage,
  isNative,
  serverUrl,
  setServerUrl,
  type User,
} from "./api";
import { el } from "./dom";

export function loginView(done: (user: User) => void): HTMLElement {
  let mode: "login" | "register" = "login";
  const error = el("p", { className: "form-error", role: "alert" });
  const invite = el("input", {
    name: "invite",
    autocomplete: "off",
    dir: "ltr",
    placeholder: "xxxx-xxxx-xxxx",
    spellcheck: false,
  });
  const username = el("input", {
    name: "username",
    autocomplete: "username",
    dir: "ltr",
    required: true,
    spellcheck: false,
    autocapitalize: "none",
  });
  const password = el("input", {
    name: "password",
    type: "password",
    autocomplete: "current-password",
    dir: "ltr",
    required: true,
  });
  const server = el("input", {
    name: "server",
    dir: "ltr",
    type: "url",
    value: serverUrl(),
    placeholder: "https://…",
  });
  const submit = el("button", { type: "submit", className: "primary" });
  const toggle = el("button", { type: "button", className: "link" });
  const inviteField = field("کد دعوت", invite);
  const form = el(
    "form",
    { className: "login-form" },
    el("img", { src: "brand/logo.svg", alt: "", className: "login-logo" }),
    el("h1", {}, "ویرا"),
    el(
      "p",
      { className: "muted" },
      "نسخهٔ آزمایشی، فقط برای آزمایش‌کنندگان دعوت‌شده",
    ),
    inviteField,
    field("نام کاربری", username),
    field("گذرواژه", password),
    ...(isNative ? [field("نشانی سرور", server)] : []),
    error,
    submit,
    toggle,
  );
  const render = () => {
    inviteField.hidden = mode === "login";
    invite.required = mode === "register";
    password.autocomplete =
      mode === "login" ? "current-password" : "new-password";
    submit.textContent = mode === "login" ? "ورود" : "ساختن حساب";
    toggle.textContent = mode === "login" ? "کد دعوت دارم" : "حساب دارم، ورود";
    error.textContent = "";
  };
  toggle.onclick = () => {
    mode = mode === "login" ? "register" : "login";
    render();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (isNative && server.value) setServerUrl(server.value);
    submit.disabled = true;
    error.textContent = "";
    try {
      const user =
        mode === "login"
          ? await api.login(username.value, password.value)
          : await api.register(invite.value, username.value, password.value);
      password.value = "";
      done(user);
    } catch (failure) {
      error.textContent = errorMessage(failure);
    } finally {
      submit.disabled = false;
    }
  };
  render();
  return el("main", { className: "login" }, form);
}

function field(label: string, input: HTMLElement) {
  return el("label", { className: "field" }, el("span", {}, label), input);
}
