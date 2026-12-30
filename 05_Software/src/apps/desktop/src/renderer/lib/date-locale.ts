let system = "";

export function setSystemLocale(locale: string): void {
  system = locale;
}

/** The locale for dates: the words follow the interface language, the order and the clock the system's region. */
export function dateLocale(language = "en"): string {
  let regional: Intl.Locale;
  try {
    regional = new Intl.Locale(system);
  } catch {
    return language;
  }
  if (regional.language === language) return system;
  // "en" alone means the US format.
  return language === "en" && regional.region !== "US" ? "en-GB" : language;
}
