import { largestOutputTokens, SMALLEST_CONTEXT_WINDOW } from "@vera/shared";
import { useTranslation } from "react-i18next";

/** Says why the token limits of a model cannot be saved, with the value that would be accepted. */
export function LimitsError({
  id,
  contextWindow,
  maxOutputTokens,
}: {
  id?: string;
  contextWindow: number;
  maxOutputTokens: number;
}) {
  const { t, i18n } = useTranslation();
  const number = (value: number) => value.toLocaleString(i18n.resolvedLanguage);
  const largest = largestOutputTokens(contextWindow);
  return (
    <p id={id} role="alert">
      {contextWindow < SMALLEST_CONTEXT_WINDOW
        ? t("providers.contextTooSmall", { minimum: number(SMALLEST_CONTEXT_WINDOW) })
        : maxOutputTokens > largest
          ? t("providers.outputTooLarge", { context: number(contextWindow), output: number(largest) })
          : t("discovery.invalidLimits")}
    </p>
  );
}
