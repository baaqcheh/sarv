import { PROVIDERS, ProviderError, type ApiProviderId } from "./ai-providers";
import { t } from "./i18n";

/** A provider failure explained in the interface language. */
export function providerErrorMessage(
  error: unknown,
  provider: ApiProviderId,
): string {
  const code = error instanceof ProviderError ? error.code : "FAILED";
  const message =
    code === "UNREACHABLE" && provider === "ollama"
      ? t("provider.error.UNREACHABLE_OLLAMA")
      : t(`provider.error.${code}`, { provider: PROVIDERS[provider].label });
  const detail = error instanceof ProviderError ? error.detail : "";
  return detail && code !== "CANCELLED"
    ? t("provider.error.detail", { message, detail })
    : message;
}
