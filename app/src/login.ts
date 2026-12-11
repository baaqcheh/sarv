/** The website's sign-in page, shown until the tester signs in. */
import { getSettings } from "../../src/shared";
import { themeStyles, resolvedTheme } from "../../src/theme";
import { fontStack } from "../../src/fonts";
import { loginView } from "./login-view";
import { el } from "./dom";
import { migrateLegacyStorage } from "../../src/legacy-storage";

// Settings and sign-in saved while Dast was called Vira.
migrateLegacyStorage();
document.head.append(el("style", {}, themeStyles));
void getSettings().then((settings) => {
  document.documentElement.dataset.theme = resolvedTheme(settings.theme);
  document.documentElement.style.setProperty(
    "--font",
    fontStack(settings.font),
  );
});
document.body.append(loginView(() => location.replace("./")));
